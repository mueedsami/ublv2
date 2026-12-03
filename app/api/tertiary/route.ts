import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {qubPrivateDeploymentConfirmed} from '@/lib/qub-sales-access';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store, max-age=0'};
const fail=(error:string,status=400)=>NextResponse.json({error},{status,headers});
type Raw=Record<string,unknown>;
const txt=(v:unknown)=>String(v??'').trim();
const num=(v:unknown):number|null=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
async function paged(factory:(from:number,to:number)=>PromiseLike<{data:unknown;error:unknown}>):Promise<Raw[]>{
 const out:Raw[]=[];
 for(let offset=0;offset<50000;offset+=750){const {data,error}=await factory(offset,offset+749);if(error)throw error;
  if(!Array.isArray(data))throw Error('Unexpected database response');
  for(const r of data){if(!r||typeof r!=='object'||Array.isArray(r))throw Error('Invalid row');out.push(r as Raw);}
  if(data.length<750)return out;
 }throw Error('Report is too large; narrow the year.');
}
export async function GET(req:NextRequest){
 if(!qubPrivateDeploymentConfirmed())return fail('Enable access protection for this private UBL deployment before using sales reports.',503);
 try{
  const account=req.nextUrl.searchParams.get('account')||'';const year=Number(req.nextUrl.searchParams.get('year')||'2026');
  if(!['othoba','shajgoj'].includes(account)||!Number.isInteger(year)||year<2024||year>2099)return fail('Invalid account or year');
  const db=getSupabaseAdmin();const ar=await db.from('accounts').select('id').eq('code',account).maybeSingle();if(ar.error)throw ar.error;if(!ar.data?.id)throw Error('Account not found');
  const [raw,mappings,masters]=await Promise.all([
   paged((from,to)=>db.from('account_tertiary_monthly').select('*').eq('account',account).gte('month_start',`${year-1}-01-01`).lt('month_start',`${year+1}-01-01`).order('month_start').order('account_sku').range(from,to)),
   paged((from,to)=>db.from('product_account_ids').select('account_sku,product_id').eq('account_id',ar.data!.id).order('account_sku').order('product_id').range(from,to)),
   paged((from,to)=>db.from('products').select('id,ubl_code,name,brand,category,business_group').order('id').range(from,to))
  ]);
  const master=new Map(masters.map(p=>[txt(p.id),p]));const mapped=new Map<string,Set<string>>();const codes=new Map<string,Raw[]>();
  for(const m of mappings){const k=txt(m.account_sku);if(!mapped.has(k))mapped.set(k,new Set());mapped.get(k)!.add(txt(m.product_id));}
  for(const p of masters){const k=txt(p.ubl_code);if(k)codes.set(k,[...(codes.get(k)||[]),p]);}
  // Reuse the latest nonempty reported classifications for an account SKU across both years.
  const sourceLabels=new Map<string,{brand:string;category:string}>();
  for(const r of raw){const sku=txt(r.account_sku),prior=sourceLabels.get(sku);sourceLabels.set(sku,{brand:txt(r.source_brand)||prior?.brand||'',category:txt(r.source_category)||prior?.category||''});}
  const rows=raw.map(r=>{
   const sku=txt(r.account_sku),ids=mapped.get(sku),code=txt(r.source_ubl_code),found=codes.get(code);const p=ids?.size===1?master.get([...ids][0]):!ids?.size&&found?.length===1?found[0]:undefined;
   const labels=sourceLabels.get(sku);const brand=txt(p?.brand)||labels?.brand||'Unmapped';
   return {month:txt(r.month_start).slice(0,7),end:txt(r.period_end),sku,name:txt(r.product_name),ubl:txt(p?.ubl_code),bu:txt(p?.business_group)||'Unmapped',category:txt(p?.category)||labels?.category||'Unmapped',brand:/^surf(?: excel)?$/i.test(brand)?'Surf Excel':brand,
    mapping:p?'Master mapped':ids&&ids.size>1?'Ambiguous account mapping':labels?.brand||labels?.category?'Account labels only':'Unmapped',
    units:num(r.sold_qty),sales:num(r.sales_value),cost:num(r.product_cost),stock:num(r.stock_qty),stockValue:num(r.stock_value),tp:num(r.tp),mrp:num(r.mrp),stockEnd:txt(r.stock_period_end),stockNote:txt(r.stock_note),source:txt(r.source_sheet),quality:txt(r.quality_note),basis:txt(r.sales_basis)};
  });
  return NextResponse.json({account,year,rows},{headers});
 }catch(e){console.error('Tertiary report',e);return fail(e instanceof Error?e.message:'Could not load tertiary report. Confirm schema and import are installed.',503);}
}

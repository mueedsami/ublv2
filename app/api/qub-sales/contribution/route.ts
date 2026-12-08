import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {qubPrivateDeploymentConfirmed,sameOriginQubMutation} from '@/lib/qub-sales-access';
import {analyzeContribution,classifyProducts,isContributionMapped,csvFile,type SaleProduct,type MasterProduct,type ManualMap} from '@/lib/qub-sales-contribution';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const noStore={'Cache-Control':'private, no-store, max-age=0'};
const fail=(message:string,status=400)=>NextResponse.json({error:message},{status,headers:noStore});
const isMonth=(s:string)=>/^20\d\d-(0[1-9]|1[0-2])$/.test(s);
const isDay=(s:string)=>/^20\d\d-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(s)&&!Number.isNaN(Date.parse(`${s}T12:00:00Z`))&&new Date(`${s}T12:00:00Z`).toISOString().slice(0,10)===s;
const clean=(v:unknown,n=160)=>typeof v==='string'?v.trim().slice(0,n):'';
const dimensions=['business_unit','category','brand','format'] as const;
const groupNames={business_unit:'Business Unit',category:'Category',brand:'Brand',format:'Format'} as const;

async function fetchAll(table:'v_qub_actual_monthly_sku'|'v_qub_actual_daily_sku'|'qub_sales_product_classification',month:string,day:string){
 const db=getSupabaseAdmin(),rows:Record<string,unknown>[]=[];
 for(let offset=0;offset<50000;offset+=750){
  let q=db.from(table).select('*');
  if(table!=='qub_sales_product_classification'){
   if(day)q=q.eq('sale_date',day);
   else if(month!=='all')q=q.eq('month',`${month}-01`);
   q=q.order('product_key',{ascending:true});
  }else{q=q.order('product_key',{ascending:true});}
  const {data,error}=await q.range(offset,offset+749);
  if(error)throw error;
  rows.push(...(data||[]) as Record<string,unknown>[]);
  if((data||[]).length<750)return rows;
 }
 throw new Error('More than 50,000 product records; narrow the month or use a daily selection.');
}
async function report(month:string,day:string){
 const db=getSupabaseAdmin();
 const [sales,maps,products]=await Promise.all([
  fetchAll(day?'v_qub_actual_daily_sku':'v_qub_actual_monthly_sku',month,day),
  fetchAll('qub_sales_product_classification',month,day),
  db.from('products').select('id,ubl_code,name,brand,category,business_group,sub_category,product_type,retail_type').range(0,2000),
 ]);
 if(products.error)throw products.error;
 const classified=classifyProducts(sales as unknown as SaleProduct[],(products.data||[]) as MasterProduct[],maps as unknown as ManualMap[]);
 return {report:analyzeContribution(classified),master:(products.data||[]) as MasterProduct[]};
}
function textCsv(content:string,name:string){return new NextResponse(content,{headers:{...noStore,
 'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${name}"`}});}
export async function GET(req:NextRequest){
 if(!qubPrivateDeploymentConfirmed())return fail('Sales reporting is available only on a private, access-protected UBL deployment.',503);
 try{
  const qp=req.nextUrl.searchParams;
  const db=getSupabaseAdmin();
  const {data:monthRows,error:monthError}=await db.from('v_qub_actual_monthly').select('month').order('month',{ascending:false}).limit(120);
  if(monthError)throw monthError;
  const months=(monthRows||[]).map(x=>String(x.month).slice(0,7));
  const month=qp.get('month')||months[0]||'';
  if(month&&!isMonth(month)&&month!=='all')return fail('Invalid month');
  const day=qp.get('day')||'';
  if(day&&(!isDay(day)||month==='all'||!day.startsWith(month)))return fail('Selected date must be within the selected month');
  const format=qp.get('format')||'json';
  const view=qp.get('view')||'detail';
  if(!['json','csv'].includes(format))return fail('Unsupported format');
  if(!['detail','mapping','summary'].includes(view))return fail('Unsupported report view');
  if(!month||month!=='all'&&!months.includes(month)){
   if(format==='csv')return fail('No imported sales history yet',404);
   return NextResponse.json({months,month:'',day:'',totals:null,groups:{business_unit:[],category:[],brand:[],format:[]},
    coverage:null,detail:[],totalRows:0,master:[],notice:'Complete the first sales Excel import to activate contribution reports.'},{headers:noStore});
  }
  const {report:result,master}=await report(month,day);
  const scope=day||month;
  if(format==='csv'){
   if(view==='summary'){
    const rows=Object.entries(result.groups).flatMap(([dim,groups])=>groups.map(g=>[scope,groupNames[dim as keyof typeof groupNames],g.name,
     g.netSales,g.netSharePct,g.units,g.unitSharePct,g.grossSales,g.discounts,g.productKeys,'']));
    return textCsv(csvFile(['Period','Dimension','Segment','Actual Sale Amount BDT','Net Sales Contribution %','Units Sold','Unit Contribution %','Gross Merchandise BDT','Line Discounts BDT','Distinct Product Keys','Product-order count unavailable'],rows),`UBL_Sales_Contribution_${scope}.csv`);
   }
   if(view==='mapping')return textCsv(csvFile(['product_key','product_name','source_sku','vendor','matched_ubl_code','current_BU','current_category','current_brand','current_format','mapping_status','matching_method',
     'manual_ubl_code','manual_BU','manual_category','manual_brand','manual_format'],
    [...result.all].sort((a,b)=>Number(b.net_sales||0)-Number(a.net_sales||0)).map(r=>[r.product_key,r.product_name,r.source_sku||'',r.vendor||'',r.matched_ubl_code,r.business_unit,r.category,r.brand,r.format,r.mapping_status,r.mapping_method,
     r.manual_ubl_code,r.manual_business_unit,r.manual_category,r.manual_brand,r.manual_format])),`UBL_Sales_Product_Mapping_Review_${scope}.csv`);
   return textCsv(csvFile(['Period','Date','Product Key','Source SKU','Product Name','Vendor','Business Unit','Category','Brand','Format','Mapping Status','Mapping Method','UBL Code','Units Sold','Actual Sale Amount BDT','Gross Merchandise BDT','Line Discounts BDT','Product-Order Touches'],
    result.all.filter(isContributionMapped).map(r=>[r.sale_date?String(r.sale_date):String(r.month||scope),r.sale_date||'',r.product_key,r.source_sku||'',r.product_name,r.vendor||'',r.business_unit,r.category,r.brand,r.format,
     r.mapping_status,r.mapping_method,r.matched_ubl_code,r.units||0,r.net_sales||0,r.gross_sales||0,r.discounts||0,''])),`UBL_Sales_Mapped_Pivot_${scope}.csv`);
  }
  const search=clean(qp.get('search'),80).toLowerCase();
  const missingOnly=qp.get('unmapped')==='true';
  const dimension=qp.get('dimension')||'';
  const segment=clean(qp.get('segment'));
  if(dimension&&!(dimensions as readonly string[]).includes(dimension))return fail('Invalid dimension');
  const page=Math.max(1,Math.min(10000,Math.floor(Number(qp.get('page'))||1)));
  const filterRows=result.all.filter(r=>(!search||`${r.product_name} ${r.source_sku||''} ${r.product_key}`.toLowerCase().includes(search))
     &&(missingOnly?!isContributionMapped(r):isContributionMapped(r))&&(!dimension||!segment||String(r[dimension as keyof typeof r])===segment));
  filterRows.sort((a,b)=>Number(b.net_sales||0)-Number(a.net_sales||0));
  const pageSize=50;
  return NextResponse.json({months,month,day,totals:result.totals,coverage:result.coverage,groups:result.groups,
   detail:filterRows.slice((page-1)*pageSize,page*pageSize),totalRows:filterRows.length,page,pageSize,
   master:master.map(p=>({id:p.id,ubl_code:p.ubl_code,name:p.name,brand:p.brand,category:p.category,business_unit:p.business_group})),
   methodology:'Sales and units use Profit sheets: Actual Sale Amount and Lineitem quantity grouped by Created at. No second quantity multiplication or discount deduction. Raw qualified-order and customer metrics are a separate population, not an allocation of Profit sales. Product-name proxies are not confirmed SKUs. Only mapped products are displayed in contribution reports; mapping gaps and bundles under review remain accessible in mapping review. Overall shares include all Profit products. Missing formats are not shown as segments. Product order counts are unavailable because Profit sheets do not include order IDs.'},
   {headers:noStore});
 }catch(error){console.error('Contribution query failed',error);return fail(error instanceof Error?error.message:'Unable to read contribution report',503);}
}

export async function POST(req:NextRequest){
 if(!qubPrivateDeploymentConfirmed())return fail('Private deployment not confirmed.',503);
 if(!sameOriginQubMutation(req))return fail('Invalid request origin',403);
 const length=Number(req.headers.get('content-length')||'0');
 if(length>1_500_000)return fail('Mapping upload too large (1.5 MB limit)',413);
 try{
  const body=await req.json() as {mappings?:unknown[];mode?:string};
  if(!Array.isArray(body.mappings)||!body.mappings.length||body.mappings.length>3000)return fail('Provide 1 to 3,000 product mappings.');
  const entries=body.mappings.map(x=>{
   if(!x||typeof x!=='object'||Array.isArray(x))throw new Error('Invalid mapping row');
   const v=x as Record<string,unknown>;
   if(typeof v.product_key!=='string'||v.product_key.length>220)throw new Error('Invalid product key length');
   const product_key=clean(v.product_key,220);
   if(!/^(NAME:|SKU:)/.test(product_key)||product_key.length>220)throw new Error('Invalid sales product key');
   const ubl_code=clean(v.ubl_code,60);
   const business_unit=clean(v.business_unit),category=clean(v.category),brand=clean(v.brand),format=clean(v.format);
   if(body.mode!=='clear' && !ubl_code && !business_unit && !category && !brand && !format)throw new Error(`No classification provided for ${product_key}`);
   return {product_key,ubl_code,business_unit,category,brand,format};
  });
  if(new Set(entries.map(x=>x.product_key)).size!==entries.length)return fail('Duplicate product keys in mapping upload');
  const db=getSupabaseAdmin();
  if(body.mode==='clear'){
   for(const item of entries){const {error}=await db.from('qub_sales_product_classification').delete().eq('product_key',item.product_key);if(error)throw error;}
   return NextResponse.json({ok:true,cleared:entries.length},{headers:noStore});
  }
  const {data:master,error:masterErr}=await db.from('products').select('id,ubl_code').range(0,2000);
  if(masterErr)throw masterErr;
  const byCode=new Map((master||[]).filter(p=>p.ubl_code).map(p=>[String(p.ubl_code).trim().toLowerCase(),String(p.id)]));
  const updates=entries.map(row=>{
   const product_id=row.ubl_code?byCode.get(row.ubl_code.toLowerCase())||null:null;
   if(row.ubl_code&&!product_id)throw new Error(`UBL code ${row.ubl_code} not found in master data`);
   return {product_key:row.product_key,product_id,business_unit:row.business_unit||null,category:row.category||null,
    brand:row.brand||null,format:row.format||null,review_status:'approved',
    source_reference:'Manual mapping in Sales Contribution',mapping_notes:null,updated_at:new Date().toISOString()};
  });
  for(let i=0;i<updates.length;i+=150){
   const {error}=await db.from('qub_sales_product_classification').upsert(updates.slice(i,i+150),{onConflict:'product_key'});
   if(error)throw error;
  }
  return NextResponse.json({ok:true,saved:updates.length},{headers:noStore});
 }catch(e){return fail(e instanceof Error?e.message:'Unable to save mappings',400);}
}
// QUB_PROFIT_REPORTING_V1

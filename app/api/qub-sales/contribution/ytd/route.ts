import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {qubPrivateDeploymentConfirmed} from '@/lib/qub-sales-access';
import {buildYtd,dhakaMonth,validMonth,type Summary} from '@/lib/qub-sales-ytd';
import type {SaleProduct,MasterProduct,ManualMap} from '@/lib/qub-sales-contribution';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=60;
const headers={'Cache-Control':'private, no-store, max-age=0'};
const fail=(error:string,status=503)=>NextResponse.json({error},{status,headers});
type Table='v_qub_actual_monthly_sku'|'v_qub_actual_monthly'|'products'|'qub_sales_product_classification';
function isRecord(value:unknown):value is Record<string,unknown>{
 return typeof value==='object'&&value!==null&&!Array.isArray(value);
}
async function readAll(table:Table,through:string){
 const db=getSupabaseAdmin(),rows:Record<string,unknown>[]=[];
 const size=500;
 for(let offset=0;offset<100000;offset+=size){
  // Keep select expressions literal so PostgREST can infer each projection independently.
  const q=table==='v_qub_actual_monthly_sku'
   ?db.from('v_qub_actual_monthly_sku').select('*').gte('month',`${through.slice(0,4)}-01-01`).lte('month',`${through}-01`).order('month').order('product_key')
   :table==='v_qub_actual_monthly'
    ?db.from('v_qub_actual_monthly').select('month,period_end,net_line_value,units').order('month')
    :table==='products'
     ?db.from('products').select('id,ubl_code,name,brand,category,business_group,sub_category,product_type,retail_type').order('id')
     :db.from('qub_sales_product_classification').select('*').order('product_key');
  const {data,error}=await q.range(offset,offset+size-1);
  if(error)throw error;
  // Treat the database response as untrusted at the boundary; avoid TS2352
  // from casting PostgREST's compile-time parser result to a row array.
  const page:unknown=data;
  if(!Array.isArray(page)||!page.every(isRecord))throw Error('Unexpected database response');
  rows.push(...page);
  if(page.length<size)return rows;
 }
 throw Error('Reporting limit exceeded; no partial report returned.');
}
export async function GET(req:NextRequest){if(!qubPrivateDeploymentConfirmed())return fail('Sales reporting requires a private, access-protected UBL deployment.');const current=dhakaMonth();const through=req.nextUrl.searchParams.get('through')||current;if(!validMonth(through)||through>current)return fail('Invalid or future reporting month',400);try{const [raw,summary,masters,maps]=await Promise.all([readAll('v_qub_actual_monthly_sku',through),readAll('v_qub_actual_monthly',through),readAll('products',through),readAll('qub_sales_product_classification',through)]);const years=[...new Set([Number(current.slice(0,4)),...summary.map(r=>Number(String(r.month).slice(0,4))).filter(y=>Number.isInteger(y)&&y>=2000&&y<=Number(current.slice(0,4)))])].sort((a,b)=>b-a);return NextResponse.json(buildYtd(through,raw as unknown as SaleProduct[],summary as unknown as Summary[],masters as unknown as MasterProduct[],maps as unknown as ManualMap[],years),{headers});}catch(e){console.error('Qub YTD contribution query failed',e);return fail('Unable to load YTD contribution. Check source completeness and try again.');}}

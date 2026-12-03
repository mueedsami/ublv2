import {NextResponse} from 'next/server';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {qubPrivateDeploymentConfirmed} from '@/lib/qub-sales-access';
import {classifyProducts,type SaleProduct,type MasterProduct,type ManualMap} from '@/lib/qub-sales-contribution';
import {add,zero,numberValue,type Product,type Report} from '@/lib/qub-sales-deep-dive';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store, max-age=0'};
const fail=(error:string,status=503)=>NextResponse.json({error},{status,headers});
type Table='v_qub_actual_monthly_sku'|'qub_sales_product_classification'|'products'|'v_qub_actual_monthly';
async function readAll(table:Table){
 const db=getSupabaseAdmin();const rows:Record<string,unknown>[]=[];const size=500;
 for(let offset=0;offset<100000;offset+=size){
  let q=db.from(table).select('*');
  if(table==='v_qub_actual_monthly_sku')q=q.gte('month','2024-12-01').lt('month','2027-01-01').order('month').order('product_key');
  else if(table==='v_qub_actual_monthly')q=q.gte('month','2024-12-01').lt('month','2027-01-01').order('month');
  else q=q.order(table==='products'?'id':'product_key');
  const {data,error}=await q.range(offset,offset+size-1);
  if(error)throw error;
  const batch:unknown=data??[];
  if(!Array.isArray(batch)||batch.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Unexpected database response');
  for(const row of batch)rows.push(row as Record<string,unknown>);
  if(batch.length<size)return rows;
 }
 throw Error('Report exceeds safe pagination limit; no partial data returned.');
}
const monthKey=(v:unknown)=>String(v??'').slice(0,7);
export async function GET(){
 if(!qubPrivateDeploymentConfirmed())return fail('Use an access-protected UBL deployment.');
 try{
  const [raw,maps,masters,summary]=await Promise.all([readAll('v_qub_actual_monthly_sku'),readAll('qub_sales_product_classification'),readAll('products'),readAll('v_qub_actual_monthly')]);
  const sales=raw as unknown as SaleProduct[];
  const latest=new Map<string,SaleProduct>();
  for(const r of sales){if(!r.product_key)throw Error('Missing product key in imported monthly SKU data');const old=latest.get(r.product_key);if(!old||String(r.month)>=String(old.month))latest.set(r.product_key,r);}
  const classified=classifyProducts([...latest.values()],masters as unknown as MasterProduct[],maps as unknown as ManualMap[]);
  const bundles=new Set(maps.filter(m=>m.review_status==='bundle_review').map(m=>String(m.product_key)));
  const products=new Map<string,Product>();
  for(const p of classified){const bundle=bundles.has(p.product_key);products.set(p.product_key,{key:p.product_key,name:p.product_name||p.product_key,sku:p.source_sku||'',ublCode:p.matched_ubl_code,bu:bundle?'Bundles / Review':p.business_unit,category:bundle?'Bundles / Review':p.category,brand:bundle?'Bundles / Review':p.brand,status:bundle?'Bundle under review':p.mapping_status,method:p.mapping_method,months:{}});}
  const months=new Set<string>();
  for(const r of sales){const m=monthKey(r.month);if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(m))throw Error('Invalid imported sales month');months.add(m);const p=products.get(r.product_key)!;p.months[m]=add(p.months[m]||zero(),{sales:numberValue(r.net_sales),units:numberValue(r.units),gross:numberValue(r.gross_sales),discounts:numberValue(r.discounts)});}
  const summaryOnlyMonths=[...new Set(summary.map(r=>monthKey(r.month)))].filter(m=>!months.has(m)).sort();
  const report:Report={products:[...products.values()].filter(p=>Object.keys(p.months).some(m=>m.startsWith('2025-')||m.startsWith('2026-'))),months:[...months].sort(),summaryOnlyMonths,periodEnds:Object.fromEntries(summary.map(r=>[monthKey(r.month),String(r.period_end??'')]))};
  return NextResponse.json(report,{headers});
 }catch(e){console.error('Ushop sales deep dive',e);return fail(e instanceof Error?e.message:typeof e==='object'&&e!==null&&'message' in e?String(e.message):'Unable to load Ushop monthly sales.');}
}
// QUB_PROFIT_REPORTING_V1

import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { buildSalesSharePeriod, createSalesShareResolver, type SalesShareInputRow } from '@/lib/sales-share';
import { qubPrivateDeploymentConfirmed } from '@/lib/qub-sales-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const noStore = {'Cache-Control':'private, no-store, max-age=0'};
function errorText(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return 'Failed to load Othoba intelligence.';
}
async function fetchPaged<T>(factory: (from: number, to: number) => PromiseLike<{data: T[] | null; error: unknown}>) {
  const rows: T[] = []; const pageSize = 750;
  for (let from = 0; from < 100000; from += pageSize) {
    const response = await factory(from, from + pageSize - 1);
    if (response.error) throw response.error;
    const page = response.data ?? []; rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new Error('Report exceeds safe pagination limit.');
}
function monthLabel(value: string) {
  return new Intl.DateTimeFormat('en-GB', {month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${value}T00:00:00Z`));
}
function isPartialMonth(monthStart:string, periodEnd:string) {
  const [y,m] = monthStart.split('-').map(Number);
  return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10) !== periodEnd;
}
export async function GET() {
  if (!qubPrivateDeploymentConfirmed()) return NextResponse.json({error:'Private UBL deployment must be confirmed before accessing tertiary reports.'},{status:503,headers:noStore});
  try {
    const supabase = getSupabaseAdmin();
    const account = await supabase.from('accounts').select('id').eq('code','othoba').maybeSingle();
    if(account.error) throw account.error;
    if(!account.data?.id) throw new Error('Othoba is missing from master accounts.');
    const [current,daily,monthly,snapshots,monthlySales,flags,coverage,mappings,products] = await Promise.all([
      supabase.from('v_othoba_current_basepacks').select('*').order('packsize').range(0,999),
      supabase.from('v_othoba_daily_ola').select('*').order('stock_date',{ascending:false}).limit(62),
      supabase.from('v_othoba_monthly_ola').select('*').order('month_start',{ascending:false}).limit(60),
      supabase.from('v_othoba_sales_snapshot_summary').select('*').order('period_end',{ascending:false}).limit(120),
      supabase.from('v_othoba_monthly_sales_summary').select('*').order('month_start',{ascending:false}).limit(60),
      fetchPaged((from,to)=>supabase.from('v_othoba_flags').select('*').order('priority').order('basepack_id').order('flag_type').range(from,to)),
      supabase.from('v_account_tertiary_current_coverage').select('*').eq('account','othoba').maybeSingle(),
      fetchPaged((from,to)=>supabase.from('product_account_ids').select('account_sku,product_id').eq('account_id',account.data!.id).order('account_sku').order('product_id').range(from,to)),
      fetchPaged((from,to)=>supabase.from('products').select('id,name,brand,product_type').eq('status','active').order('id').range(from,to)),
    ]);
    for(const result of [current,daily,monthly,snapshots,monthlySales,coverage]) if(result.error) throw result.error;
    const summaryRows=monthlySales.data??[];
    const oldestMonth=summaryRows.length?String(summaryRows[summaryRows.length-1].month_start):'1900-01-01';
    const rawMonthly=await fetchPaged((from,to)=>supabase.from('v_account_tertiary_monthly_effective')
      .select('month_start,period_end,account_sku,item_name,sold_qty,sales_value').eq('account','othoba')
      .gte('month_start',oldestMonth).or('sold_qty.not.is.null,sales_value.not.is.null')
      .order('month_start',{ascending:false}).order('account_sku').range(from,to));
    // Do not arbitrarily assign one product to a SKU mapped to multiple products.
    const productIds=new Map<string,Set<string>>();
    for(const m of mappings){const sku=String(m.account_sku);const ids=productIds.get(sku)??new Set<string>();ids.add(String(m.product_id));productIds.set(sku,ids);}
    const resolveProduct=createSalesShareResolver(mappings.filter(m=>productIds.get(String(m.account_sku))?.size===1).map(m=>({account_sku:String(m.account_sku),product_id:String(m.product_id)})),products.map(p=>({id:String(p.id),name:p.name,brand:p.brand,product_type:p.product_type})));
    const monthlyMix=summaryRows.map(summary=>{
      const key=String(summary.month_start),end=String(summary.month_end);
      const rows:SalesShareInputRow[]=rawMonthly.filter(r=>String(r.month_start)===key&&String(r.period_end)===end).map(r=>({account_sku:String(r.account_sku),item_name:r.item_name,sold_qty:r.sold_qty,sales_value:r.sales_value}));
      return buildSalesSharePeriod(rows,resolveProduct,{key,label:monthLabel(key),period_start:key,period_end:end,is_partial:isPartialMonth(key,end)});
    });
    const stockDate=daily.data?.[0]?.stock_date??null;
    const flagSummary=stockDate?{stock_date:stockDate,total_flags:flags.length,critical_flags:flags.filter(f=>f.severity==='critical').length,warning_flags:flags.filter(f=>f.severity==='warning').length,watch_flags:flags.filter(f=>f.severity==='watch').length,positive_flags:flags.filter(f=>f.severity==='positive').length,flagged_basepacks:new Set(flags.map(f=>String(f.basepack_id))).size}:null;
    return NextResponse.json({current:current.data??[],daily:daily.data??[],monthly:monthly.data??[],salesSnapshots:snapshots.data??[],monthlySales:summaryRows,salesMix:{monthly:monthlyMix,formatDefinition:'UBL master Product Type'},flags,flagSummary,coverage:coverage.data??null},{headers:noStore});
  } catch(error){return NextResponse.json({error:errorText(error)},{status:500,headers:noStore});}
}

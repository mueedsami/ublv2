import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { qubPrivateDeploymentConfirmed } from '@/lib/qub-sales-access';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const noStore={'Cache-Control':'private, no-store, max-age=0'};
function errorText(error:unknown){if(error instanceof Error)return error.message;if(error&&typeof error==='object'&&'message'in error)return String(error.message);return 'Failed to load Shajgoj intelligence.';}
export async function GET(){
 if(!qubPrivateDeploymentConfirmed())return NextResponse.json({error:'Private UBL deployment must be confirmed before accessing tertiary reports.'},{status:503,headers:noStore});
 try{
  const s=getSupabaseAdmin();
  const [current,daily,monthly,salesSnapshots,monthlySales,flagResponse,coverage,salesCompleteness]=await Promise.all([
   s.from('v_shajgoj_current_basepacks').select('*').order('packsize').range(0,999),
   s.from('v_shajgoj_daily_ola').select('*').order('stock_date',{ascending:false}).limit(62),
   s.from('v_shajgoj_monthly_ola').select('*').order('month_start',{ascending:false}).limit(60),
   s.from('v_shajgoj_sales_snapshot_summary').select('*').order('period_end',{ascending:false}).limit(120),
   s.from('v_shajgoj_monthly_sales').select('*').order('month_start',{ascending:false}).limit(60),
   s.from('v_shajgoj_flags').select('*').order('priority').order('basepack_id').order('flag_type').range(0,999),
   s.from('v_account_tertiary_current_coverage').select('*').eq('account','shajgoj').maybeSingle(),
   s.from('v_account_tertiary_sales_value_coverage').select('*').eq('account','shajgoj').order('month_start',{ascending:false}).limit(60),
  ]);
  for(const r of [current,daily,monthly,salesSnapshots,monthlySales,flagResponse,coverage,salesCompleteness])if(r.error)throw r.error;
  let flags=flagResponse.data??[];
  if(flags.length===1000){for(let offset=1000;offset<100000;offset+=1000){const r=await s.from('v_shajgoj_flags').select('*').order('priority').order('basepack_id').order('flag_type').range(offset,offset+999);if(r.error)throw r.error;flags=flags.concat(r.data??[]);if((r.data??[]).length<1000)break;}}
  const stockDate=daily.data?.[0]?.stock_date??null;
  const flagSummary=stockDate?{stock_date:stockDate,total_flags:flags.length,critical_flags:flags.filter(f=>f.severity==='critical').length,warning_flags:flags.filter(f=>f.severity==='warning').length,watch_flags:flags.filter(f=>f.severity==='watch').length,positive_flags:flags.filter(f=>f.severity==='positive').length,flagged_basepacks:new Set(flags.map(f=>String(f.basepack_id))).size}:null;
  return NextResponse.json({current:current.data??[],latestSummary:daily.data?.[0]??null,daily:daily.data??[],monthly:monthly.data??[],salesSnapshots:salesSnapshots.data??[],monthlySales:monthlySales.data??[],flags,flagSummary,coverage:coverage.data??null,salesCompleteness:salesCompleteness.data??[]},{headers:noStore});
 }catch(error){return NextResponse.json({error:errorText(error)},{status:500,headers:noStore});}
}

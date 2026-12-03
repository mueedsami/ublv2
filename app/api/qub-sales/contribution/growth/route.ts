import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {qubPrivateDeploymentConfirmed} from '@/lib/qub-sales-access';
import {classifyProducts,csvFile,type SaleProduct,type MasterProduct,type ManualMap} from '@/lib/qub-sales-contribution';
import {calculateMonthlyGrowth,trendDimensions,type TrendDimension} from '@/lib/qub-sales-trends';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const noStore={'Cache-Control':'private, no-store, max-age=0'};
const fail=(message:string,status=400)=>NextResponse.json({error:message},{status,headers:noStore});

async function allRows(table:'v_qub_actual_monthly_sku'|'qub_sales_product_classification'){
 const rows:Record<string,unknown>[]=[];
 for(let offset=0;offset<40000;offset+=750){
  const db=getSupabaseAdmin();
  let query=db.from(table).select('*');
  if(table==='v_qub_actual_monthly_sku')query=query.order('month',{ascending:true}).order('product_key',{ascending:true});
  else query=query.order('product_key',{ascending:true});
  const {data,error}=await query.range(offset,offset+749);
  if(error)throw error;
  rows.push(...(data||[]));
  if((data||[]).length<750)return rows;
 }
 throw Error('Sales history exceeds the current safe pagination limit.');
}
const namesForDimension=(dim:TrendDimension)=>dim==='business_unit'?'Business Unit':dim==='category'?'Category':'Brand';
const csvHeaders=['Month','Dimension','Segment','Actual Sale Amount BDT','Units Sold','Sales Contribution %','Unit Contribution %',
 'Previous Month Sales BDT','MoM Sales Growth %','Previous Year Same Month Sales BDT','YoY Sales Growth %',
 'MoM Sales Change BDT','YoY Sales Change BDT','MoM Unit Growth %','YoY Unit Growth %','Distinct SKU Keys'];

export async function GET(req:NextRequest){
 if(!qubPrivateDeploymentConfirmed())return fail('Use a private, access-protected UBL deployment.',503);
 try{
  const qp=req.nextUrl.searchParams;
  const requestedDim=qp.get('dimension')||'business_unit';
  const format=qp.get('format')||'json';
  const year=qp.get('year')||'2026';
  if(![...trendDimensions,'all'].includes(requestedDim))return fail('Invalid dimension');
  if(!['csv','json','matrix'].includes(format))return fail('Invalid export format');
  if(!/^(20\d\d|all)$/.test(year))return fail('Invalid year');
  if(format!=='csv'&&requestedDim==='all')return fail('Select one dimension for the dashboard');
  if(format!=='csv'&&year==='all')return fail('Select a single year for the dashboard');
  const db=getSupabaseAdmin();
  const [sales,maps,masters,periods]=await Promise.all([
   allRows('v_qub_actual_monthly_sku'),allRows('qub_sales_product_classification'),
   db.from('products').select('id,ubl_code,name,brand,category,business_group,sub_category,product_type,retail_type').range(0,2000),
   db.from('qub_profit_months').select('month,period_end').order('month').limit(1000)
  ]);
  if(masters.error)throw masters.error;
  if(periods.error)throw periods.error;
  const cutoffs=new Map((periods.data||[]).map(r=>[String(r.month).slice(0,7),String(r.period_end)]));
  const full=(month:string)=>{const [y,m]=month.split('-').map(Number);return cutoffs.get(month)===new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);};
  const previous=(month:string)=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7);};
  const lastYearMonth=(month:string)=>String(Number(month.slice(0,4))-1)+month.slice(4);
  const safeGrowth=<T extends {month:string;momSalesPct:number|null;yoySalesPct:number|null;momUnitsPct:number|null;yoyUnitsPct:number|null;momChangeBDT:number|null;yoyChangeBDT:number|null}>(r:T):T=>({...r,
    ...(!full(r.month)||!full(previous(r.month))?{momSalesPct:null,momUnitsPct:null,momChangeBDT:null}:{}),
    ...(!full(r.month)||!full(lastYearMonth(r.month))?{yoySalesPct:null,yoyUnitsPct:null,yoyChangeBDT:null}:{})});
  const bundleKeys=new Set(maps.filter(m=>m.review_status==='bundle_review').map(m=>m.product_key));
  // Mixed-brand bundles have provisional suggested brands, not approved attribution.
  // Hold them in an explicit review group until a human approves their allocation.
  const classified=classifyProducts(sales as unknown as SaleProduct[],(masters.data||[]) as MasterProduct[],maps as unknown as ManualMap[])
   .map(p=>bundleKeys.has(p.product_key)?{...p,business_unit:'Bundles / Review',category:'Bundles / Review',brand:'Bundles / Review'}:p);
  const dimensions=requestedDim==='all'?trendDimensions:[requestedDim as TrendDimension];
  const results=dimensions.map(d=>{const r=calculateMonthlyGrowth(classified,d);return {...r,rows:r.rows.map(safeGrowth)};});
  const all=results.flatMap(x=>x.rows).filter(x=>year==='all'||x.month.startsWith(year+'-'));
  if(format==='matrix'){
   const report=results[0];
   const currentMonths=report.months.filter(m=>m.startsWith(year+'-'));
   if(!currentMonths.length)return fail('No imported sales available for '+year,404);
   const currentYear=Number(year),lastYear=String(currentYear-1);
   const monthKeys=Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
   const monthLabels=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
   const cov=new Map(report.coverage.map(r=>[r.month,r]));
   const byKey=new Map(report.rows.map(r=>[r.month+'|'+r.segment,r]));
   const monthsForYtd=currentMonths.map(m=>m.slice(5));
   const baselineComplete=monthsForYtd.every(mm=>cov.has(lastYear+'-'+mm)&&full(year+'-'+mm)&&full(lastYear+'-'+mm));
   const sumFor=(segment:string,yr:string,key:'netSales'|'units')=>
    monthsForYtd.reduce((total,mm)=>{
     const month=yr+'-'+mm;
     const row=segment==='TOTAL ALL SALES'?cov.get(month):byKey.get(month+'|'+segment);
     return total+(row?.[key]||0);
    },0);
   const totalNow=sumFor('TOTAL ALL SALES',year,'netSales');
   const totalPrior=baselineComplete?sumFor('TOTAL ALL SALES',lastYear,'netSales'):0;
   const round=(v:number)=>Number(v.toFixed(2));
   const percent=(v:number|null)=>v===null?'':`${v.toFixed(1)}%`;
   const change=(now:number,prior:number|null)=>prior===null||prior===0?null:(now/prior-1)*100;
   const priorMonth=(month:string)=>{const [yy,mm]=month.split('-').map(Number);
    return new Date(Date.UTC(yy,mm-2,1)).toISOString().slice(0,7);};
   const rows:unknown[][]=[];
   const segments=['TOTAL ALL SALES',...report.segments.filter(s=>
    sumFor(s,year,'netSales')!==0||sumFor(s,lastYear,'netSales')!==0)
    .sort((a,b)=>sumFor(b,year,'netSales')-sumFor(a,year,'netSales')||a.localeCompare(b))];
   for(const segment of segments){
    const monthRows=monthKeys.map(month=>{
     if(!cov.has(month))return null;
     if(segment!=='TOTAL ALL SALES')return byKey.get(month+'|'+segment)||null;
     const current=cov.get(month)!;const prior=cov.get(priorMonth(month));
     const sameLastYear=cov.get(lastYear+month.slice(4));
     return {netSales:current.netSales,units:current.units,contributionPct:100,
       momSalesPct:full(month)&&full(priorMonth(month))?change(current.netSales,prior?.netSales??null):null,
       yoySalesPct:full(month)&&full(lastYear+month.slice(4))?change(current.netSales,sameLastYear?.netSales??null):null};
    });
    const nowSales=sumFor(segment,year,'netSales');
    const priorSales=baselineComplete?sumFor(segment,lastYear,'netSales'):null;
    const nowUnits=sumFor(segment,year,'units');
    const priorUnits=baselineComplete?sumFor(segment,lastYear,'units'):null;
    const nowShare=totalNow===0?null:nowSales/totalNow*100;
    const priorShare=baselineComplete&&totalPrior!==0&&priorSales!==null?priorSales/totalPrior*100:null;
    rows.push([segment,'Actual sales (BDT)',...monthRows.map(r=>r===null?'':round(r.netSales)),round(nowSales),priorSales===null?'':round(priorSales),percent(change(nowSales,priorSales))]);
    rows.push([segment,'Sales contribution %',...monthRows.map(r=>r===null?'':percent(r.contributionPct)),percent(nowShare),percent(priorShare),nowShare===null||priorShare===null?'':`${(nowShare-priorShare).toFixed(1)} pp`]);
    rows.push([segment,'MoM sales growth %',...monthRows.map(r=>r===null?'':percent(r.momSalesPct)), '', '', '']);
    rows.push([segment,'YoY sales growth %',...monthRows.map(r=>r===null?'':percent(r.yoySalesPct)), '', '', '']);
    rows.push([segment,'Units sold',...monthRows.map(r=>r===null?'':round(r.units)),round(nowUnits),priorUnits===null?'':round(priorUnits),percent(change(nowUnits,priorUnits))]);
    rows.push(['','','','','','','','','','','','','','','','','']);
   }
   const csv=csvFile([namesForDimension(requestedDim as TrendDimension),'Measure',...monthLabels,`${year} YTD`,`${lastYear} comparable YTD`,'YoY / Share Δ'],rows);
   return new NextResponse(csv,{headers:{...noStore,'Content-Type':'text/csv; charset=utf-8',
     'Content-Disposition':`attachment; filename="UBL_${requestedDim}_${year}_Sales_MoM_YoY_Matrix.csv"`}});
  }
  if(format==='csv'){
   const table=all.map(r=>[r.month,r.dimension,r.segment,r.netSales,r.units,r.contributionPct,r.unitContributionPct,
    r.priorMonthSales??'',r.momSalesPct??'',r.priorYearSales??'',r.yoySalesPct??'',r.momChangeBDT??'',r.yoyChangeBDT??'',
    r.momUnitsPct??'',r.yoyUnitsPct??'',r.products]);
   return new NextResponse(csvFile(csvHeaders,table),{headers:{...noStore,'Content-Type':'text/csv; charset=utf-8',
     'Content-Disposition':`attachment; filename="UBL_Sales_MoM_YoY_${year}_${requestedDim}.csv"`}});
  }
  const result=results[0];
  const overall=calculateMonthlyGrowth(classified.map(p=>({...p,business_unit:'All Products'})),'business_unit').rows
   .filter(r=>r.month.startsWith(year+'-')).map(safeGrowth);
  const years=[...new Set(result.months.map(m=>m.slice(0,4)))].sort().reverse();
  const current=result.rows.filter(x=>x.month.startsWith(year+'-'));
  const displayed=all.filter(x=>x.netSales!==0||x.units!==0).sort((a,b)=>b.month.localeCompare(a.month)||b.netSales-a.netSales);
  const summary=result.coverage.filter(x=>x.month.startsWith(year+'-'));
  const statusCounts=Object.fromEntries(['provisional','bundle_review','partial','approved','manual'].map(k=>[k,maps.filter(m=>m.review_status===k).length]));
  return NextResponse.json({dimension:requestedDim,year,years,months:result.months,
   segments:result.segments,rows:current,displayed,overall,coverage:summary,mappingCounts:statusCounts,periodEnds:Object.fromEntries(cutoffs),
   methodology:'Sales and units use Profit sheets: Actual Sale Amount and Lineitem quantity grouped by Created at. No second quantity multiplication or discount deduction. Raw qualified-order and customer metrics are a separate population, not an allocation of Profit sales. Product-name proxies are not confirmed SKUs. MoM and YoY compare calendar periods, with incomplete or missing months excluded from percentage comparisons. Unmapped sales remain in the denominators.'},{headers:noStore});
 }catch(error){console.error('Monthly sales growth query failed',error);
  const detail=error instanceof Error?error.message:typeof error==='object'&&error!==null&&'message' in error?String(error.message):'Unknown reporting error';
  return fail('Could not calculate monthly growth: '+detail,503);}
}
// QUB_PROFIT_REPORTING_V1

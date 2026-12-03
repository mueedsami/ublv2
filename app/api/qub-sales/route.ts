import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {qubPrivateDeploymentConfirmed} from '@/lib/qub-sales-access';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;

type Row=Record<string,unknown>;
const monthValid=(s:string)=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(s);
const dateValid=(s:string)=>/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)&&new Date(`${s}T12:00:00Z`).toISOString().slice(0,10)===s;
const key=(v:unknown)=>String(v??'');
const err=(message:string,status:number)=>NextResponse.json({error:message},{status,headers:{'Cache-Control':'private, no-store'}});
const allowedOrderCols=['order_id','sale_date','month','customer_key','customer_lifecycle','customer_type','customer_type_basis','pricing_type','coupon_applied','discount_recorded','company_indicator','order_discount','line_discounts','units','net_line_value','order_total','source'];
const allowedSkuCols=['month','sale_date','product_key','source_sku','product_name','vendor','order_lines','orders','units','gross_sales','discounts','net_sales'];
function csvEscape(v:unknown){
 let s=key(v);if(/^[\s]*[=+@\-\t\r]/.test(s))s=`'${s}`;
 return `"${s.replace(/"/g,'""')}"`;
}
async function allRows(table:string,dateColumn:string,date:string,search:string){
 const db=getSupabaseAdmin();const rows:Row[]=[];const pageSize=700;
 for(let offset=0;offset<20000;offset+=pageSize){
  let q=db.from(table).select('*').eq(dateColumn,date).order('product_name',{ascending:true}).order('product_key',{ascending:true});
  if(search)q=q.ilike('product_name',`%${search}%`);
  const {data,error}=await q.range(offset,offset+pageSize-1);
  if(error)throw error;
  const batch:unknown=data??[];
  if(!Array.isArray(batch))throw new Error('Unexpected Qub report data response');
  for(const row of batch)if(row&&typeof row==='object'&&!Array.isArray(row))rows.push(row as Row);
  if(batch.length<pageSize)return rows;
 }
 throw new Error('Export exceeds 20,000 rows for selected period; use daily scope or narrow search.');
}
async function queryOrders(date:string,day:string,customerType:string,pricingType:string,lifecycle:string,start:number,size:number){
 const db=getSupabaseAdmin();let q=db.from('qub_sales_order_facts').select('*',{count:'exact'}).eq('month',`${date}-01`);
 if(day)q=q.eq('sale_date',day);
 if(customerType)q=q.eq('customer_type',customerType);
 if(pricingType)q=q.eq('pricing_type',pricingType);
 if(lifecycle)q=q.eq('customer_lifecycle',lifecycle);
 return q.order('sale_date',{ascending:false}).order('order_id',{ascending:true}).range(start,start+size-1);
}


async function exportOrders(
  month: string,
  day: string,
  customerType: string,
  pricingType: string,
  lifecycle: string
) {
  const db = getSupabaseAdmin();
  const rows: Row[] = [];

  for (let offset = 0; offset < 120000; offset += 800) {
    let q = db
      .from('qub_sales_order_facts')
      .select(allowedOrderCols.join(','))
      .eq('month', `${month}-01`);

    if (day) q = q.eq('sale_date', day);
    if (customerType) q = q.eq('customer_type', customerType);
    if (pricingType) q = q.eq('pricing_type', pricingType);
    if (lifecycle) q = q.eq('customer_lifecycle', lifecycle);

    const { data, error } = await q
      .order('sale_date', { ascending: true })
      .order('order_id', { ascending: true })
      .range(offset, offset + 799);

    if (error) throw error;

    const batch: unknown = data ?? [];

    if (!Array.isArray(batch)) {
      throw new Error('Unexpected Qub order data response');
    }

    for (const r of batch) {
      if (r && typeof r === 'object' && !Array.isArray(r)) {
        rows.push(r as Row);
      }
    }

    if (batch.length < 800) return rows;
  }

  throw new Error(
    'Order export too large. Select a date to narrow it.'
  );
}



// async function exportOrders(month:string,day:string,customerType:string,pricingType:string,lifecycle:string){
//  const db=getSupabaseAdmin();const rows:Row[]=[];
//  for(let offset=0;offset<120000;offset+=800){
//   let q=db.from('qub_sales_order_facts').select(allowedOrderCols.join(',')).eq('month',`${month}-01`);
//   if(day)q=q.eq('sale_date',day);
//   if(customerType)q=q.eq('customer_type',customerType);
//   if(pricingType)q=q.eq('pricing_type',pricingType);
//   if(lifecycle)q=q.eq('customer_lifecycle',lifecycle);
//   const {data,error}=await q.order('sale_date',{ascending:true}).order('order_id',{ascending:true}).range(offset,offset+799);
//   if(error)throw error;
//   for(const r of data||[])rows.push(r as Row);
//   if((data||[]).length<800)return rows;
//  }
//  throw new Error('Order export too large. Select a date to narrow it.');
// }
export async function GET(req:NextRequest){
 if(!qubPrivateDeploymentConfirmed())return err('Sales Intelligence requires access protection for this deployment. Enable your site access policy, then set QUB_PRIVATE_DEPLOYMENT_CONFIRMED=true on the server.',503);
 try {
  const url=req.nextUrl;
  const monthParam=url.searchParams.get('month')||'';
  if(monthParam&&!monthValid(monthParam))return err('Invalid month format (YYYY-MM)',400);
  const day=url.searchParams.get('day')||'';
  if(day&&!dateValid(day))return err('Invalid day format (YYYY-MM-DD)',400);
  const search=(url.searchParams.get('search')||'').trim().slice(0,80).replace(/[%_,]/g,' ');
  const page=Math.floor(Math.max(1,Math.min(10000,Number(url.searchParams.get('page'))||1)));
  const orderPage=Math.floor(Math.max(1,Math.min(10000,Number(url.searchParams.get('orderPage'))||1)));
  const type=url.searchParams.get('customerType')||'';
  const promo=url.searchParams.get('pricingType')||'';
  const life=url.searchParams.get('lifecycle')||'';
  if(type&&!['Regular','UBL','Corporate','Review'].includes(type))return err('Unknown customer type',400);
  if(promo&&!['Couponed','Discounted','No recorded discount'].includes(promo))return err('Unknown promotion type',400);
  if(life&&!['New','Returning','Identity unresolved'].includes(life))return err('Unknown customer lifecycle',400);
  const db=getSupabaseAdmin();
  const {data:months,error:monthError}=await db.from('v_qub_actual_monthly').select('*').order('month',{ascending:false}).limit(48);
  if(monthError)throw monthError;
  const month=monthParam||(months?.[0]?.month?String(months[0].month).slice(0,7):'');
  if(monthParam&&(!months||!months.some(m=>String(m.month).slice(0,7)===month)))return err(`No imported data for ${month}`,404);
  const selectedMonth=(months??[]).find(m=>String(m.month).slice(0,7)===month)||null;
  const monthDate=month?`${month}-01`:'';
  const mode=url.searchParams.get('format')||'json';
  const scope=url.searchParams.get('scope')==='day'?'day':'month';
  if(mode==='csv'&&url.searchParams.get('scope')==='orders'){
   if(!month)return err('No imported month',404);
   if(day&&!day.startsWith(month))return err('Selected date must fall in the selected month',400);
   const rows=await exportOrders(month,day,type,promo,life);
   const result='\uFEFF'+[allowedOrderCols.join(','),...rows.map(r=>allowedOrderCols.map(k=>csvEscape(r[k])).join(','))].join('\r\n');
   return new NextResponse(result,{headers:{'Content-Type':'text/csv; charset=utf-8',
    'Content-Disposition':`attachment; filename="Qub_${day||month}_Customer_Order_Pivot.csv"`,
    'Cache-Control':'private, no-store'}});
  }
  if(mode==='csv'){
   if(!month)return err('No imported month',404);
   if(scope==='day'&&(!day||!day.startsWith(month)))return err('Choose a valid date within the selected month',400);
   const table=scope==='day'?'v_qub_actual_daily_sku':'v_qub_actual_monthly_sku';
   const column=scope==='day'?'sale_date':'month';
   const rows=await allRows(table,column,scope==='day'?day:monthDate,search);
   const headings=scope==='day'?allowedSkuCols:allowedSkuCols.filter(h=>h!=='sale_date');
   const result='\uFEFF'+[headings.join(','),...rows.map(r=>headings.map(h=>csvEscape(r[h])).join(','))].join('\r\n');
   return new NextResponse(result,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="Qub_${scope==='day'?day:month}_SKU_Sales.csv"`,'Cache-Control':'private, no-store'}});
  }
  if(mode!=='json')return err('Unsupported output format',400);
  const [dailyResult, skuResult,dayResult,orderResult]=await Promise.all([
   month?db.from('v_qub_actual_daily').select('*').gte('sale_date',`${month}-01`).lt('sale_date',new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,10)).order('sale_date',{ascending:true}):Promise.resolve({data:[],error:null}),
   month?(()=>{let q=db.from('v_qub_actual_monthly_sku').select('*',{count:'exact'}).eq('month',monthDate).order('units',{ascending:false});if(search)q=q.ilike('product_name',`%${search}%`);return q.range((page-1)*50,page*50-1)})():Promise.resolve({data:[],error:null,count:0}),
   day&&day.startsWith(month)?(()=>{let q=db.from('v_qub_actual_daily_sku').select('*',{count:'exact'}).eq('sale_date',day).order('units',{ascending:false});if(search)q=q.ilike('product_name',`%${search}%`);return q.range((page-1)*50,page*50-1)})():Promise.resolve({data:[],error:null,count:0}),
   month?queryOrders(month,day&&day.startsWith(month)?day:'',type,promo,life,(orderPage-1)*50,50):Promise.resolve({data:[],error:null,count:0}),
  ]);
  if(dailyResult.error)throw dailyResult.error;
  if(skuResult.error)throw skuResult.error;
  if(dayResult.error)throw dayResult.error;
  if(orderResult.error)throw orderResult.error;
  return NextResponse.json({months:(months??[]).map(x=>String(x.month).slice(0,7)),month,day,
   selected:selectedMonth,daily:dailyResult.data||[],sku:skuResult.data||[],skuTotal:skuResult.count||0,
   daySku:dayResult.data||[],daySkuTotal:dayResult.count||0,orderFacts:orderResult.data||[],orderTotal:orderResult.count||0,orderPage,page,pageSize:50,
   methodology:'Sales and units use Profit sheets: Actual Sale Amount and Lineitem quantity grouped by Created at. No second quantity multiplication or discount deduction. Raw qualified-order and customer metrics are a separate population, not an allocation of Profit sales. Product-name proxies are not confirmed SKUs. Qualifying orders are paid or fulfilled and not cancelled, voided, or refunded. Customer lifecycle, type and promotion classifications still come from Raw sheets. Order-level sales values in the order table remain qualified-order values.'},
   {headers:{'Cache-Control':'private, no-store, max-age=0'}});
 }catch(e){
  console.error('Qub Sales report error:',e);
  return err(e instanceof Error?e.message:'Unable to read Qub Sales data',503);
 }
}
// QUB_PROFIT_REPORTING_V1

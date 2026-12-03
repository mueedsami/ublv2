import {getSupabaseAdmin} from '@/lib/supabase-admin';

type Target={accountSku:string;tp:number|null};
type KnownRow={account_sku:string; stock_qty?:unknown; sold_qty?:unknown};
function aggregate(rows:KnownRow[],field:'stock_qty'|'sold_qty',targets:Target[]){
 const prices=new Map(targets.map(t=>[t.accountSku,t.tp]));
 let qty=0,value=0,valued=true;const seen=new Set<string>();
 for(const row of rows){const sku=String(row.account_sku);if(seen.has(sku))throw new Error(`Duplicate ${field} report row for ${sku}`);const raw=row[field];if(raw===null||raw===undefined||raw==='')continue;const q=Number(raw);if(!Number.isFinite(q))continue;seen.add(sku);qty+=q;const price=prices.get(sku);if(q!==0&&(price==null||!Number.isFinite(price)))valued=false;else value+=q*(price??0);}
 const known=seen.size;
 return {qty:known?qty:null,value:known&&valued?value:null,known,total:prices.size,complete:known===prices.size&&valued};
}
async function allRows<T>(factory:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:unknown}>){const result:T[]=[];for(let offset=0;offset<100000;offset+=750){const r=await factory(offset,offset+749);if(r.error)throw r.error;const rows=r.data??[];result.push(...rows);if(rows.length<750)return result;}throw new Error('Tertiary report exceeds safe pagination limit.');}
export async function accountTertiaryMetrics(account:'othoba'|'shajgoj',targets:Target[],monthStart:string,asOf:string){
 const s=getSupabaseAdmin(),skus=[...new Set(targets.map(t=>t.accountSku))];
 const basis='Reported cumulative sold quantity × UBL master TP (standardized valuation; not source consumer sales)';
 if(!skus.length)return {salesBasis:basis,salesComparable:true};
 // Choose ONE account-level cutoff, not a different older observation for each SKU.
 const [stockDateResp,salesDateResp]=await Promise.all([
  s.from('v_account_tertiary_stock_observed').select('stock_date').eq('account',account).gte('stock_date',monthStart).lte('stock_date',asOf).order('stock_date',{ascending:false}).limit(1),
  s.from('v_account_tertiary_sales_observed').select('period_end').eq('account',account).eq('month_start',monthStart).lte('period_end',asOf).order('period_end',{ascending:false}).limit(1),
 ]);
 if(stockDateResp.error)throw stockDateResp.error;if(salesDateResp.error)throw salesDateResp.error;
 const stockDate=stockDateResp.data?.[0]?.stock_date?String(stockDateResp.data[0].stock_date):null;
 const salesDate=salesDateResp.data?.[0]?.period_end?String(salesDateResp.data[0].period_end):null;
 // Partition account SKU filters to avoid a long request URL.
 const chunks=Array.from({length:Math.ceil(skus.length/75)},(_,i)=>skus.slice(i*75,(i+1)*75));
 const [stockRows,salesRows]=await Promise.all([
  stockDate?Promise.all(chunks.map(part=>allRows((from,to)=>s.from('v_account_tertiary_stock_observed').select('account_sku,stock_qty').eq('account',account).eq('stock_date',stockDate).in('account_sku',part).order('account_sku').range(from,to)))).then(p=>p.flat()):Promise.resolve([]),
  salesDate?Promise.all(chunks.map(part=>allRows((from,to)=>s.from('v_account_tertiary_sales_observed').select('account_sku,sold_qty').eq('account',account).eq('month_start',monthStart).eq('period_end',salesDate).in('account_sku',part).order('account_sku').range(from,to)))).then(p=>p.flat()):Promise.resolve([]),
 ]);
 const stock=aggregate(stockRows,'stock_qty',targets),sales=aggregate(salesRows,'sold_qty',targets);
 const notices:string[]=[];
 if(!stockDate)notices.push('No stock observation within selected dates.');else if(stock.known<stock.total)notices.push(`Stock known for ${stock.known}/${stock.total} mapped SKUs; missing stock is unknown.`);
 if(!salesDate)notices.push('No cumulative sales report within selected dates.');else if(sales.known<sales.total)notices.push(`Sales known for ${sales.known}/${sales.total} mapped SKUs; missing sales are unknown.`);
 if(stock.known&&stock.value===null||sales.known&&sales.value===null)notices.push('One or more nonzero quantities lack a UBL master TP.');
 return {stockQty:stock.qty,stockValue:stock.value,stockDate,salesQty:sales.qty,salesValue:sales.value,salesPeriodStart:salesDate?monthStart:null,salesPeriodEnd:salesDate,salesBasis:basis,salesComparable:true,valuationComplete:stock.complete&&sales.complete,note:notices.length?notices.join(' '):null};
}

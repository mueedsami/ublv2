export type AccountCoverage = {
 stock_date:string; reported_skus:number; mapped_skus:number;
 reported_stock:number|null; mapped_stock:number|null; mapped_basepacks:number;
 unknown_basepacks:number; assessed_basepacks:number;
};
export type SalesValueCoverage={month_start:string;period_end:string;missing_value_skus:number;missing_value_units:number};
const fmt=(n:number|null|undefined)=>n==null?'—':Number(n).toLocaleString('en-BD',{maximumFractionDigits:2});
export default function AccountStockCoverage({coverage,missingValues}:{coverage:AccountCoverage|null;missingValues?:SalesValueCoverage[]}){
 if(!coverage&&!missingValues?.length)return null;
 const incomplete=(missingValues??[]).filter(r=>Number(r.missing_value_skus)>0);
 const newest=incomplete[0];
 return <section className="account-definition-note" style={{marginBottom:14}}>
  <strong>Reporting scope & data quality</strong>
  {coverage&&<span>Latest stock report: <b>{coverage.stock_date}</b> · Reported stock <b>{fmt(coverage.reported_stock)}</b> units across {fmt(coverage.reported_skus)} account SKUs · Mapped stock <b>{fmt(coverage.mapped_stock)}</b> units across {fmt(coverage.mapped_skus)} account SKUs. {fmt(coverage.assessed_basepacks)} of {fmt(coverage.mapped_basepacks)} mapped basepacks assessed; <b>{fmt(coverage.unknown_basepacks)} unknown</b> excluded from the latest stock-report OLA. Unknown is not out of stock. Stock-report OLA is separate from scraped digital-shelf OLA.</span>}
  {newest&&<span><b>Sales value coverage:</b> {incomplete.length} reported months contain sold units without a source sales value. Latest affected period {newest.month_start.slice(0,7)}: {fmt(newest.missing_value_skus)} SKU rows, {fmt(newest.missing_value_units)} units without reported value. Monetary totals are reported-value subtotals, not an imputed full total. Average value per sold unit is withheld for affected months.</span>}
 </section>;
}

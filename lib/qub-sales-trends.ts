/** Pure monthly growth math; import into the server API or a local TS test. */
import type {ClassifiedProduct} from './qub-sales-contribution';
export type TrendDimension='business_unit'|'category'|'brand';
export const trendDimensions:TrendDimension[]=['business_unit','category','brand'];
export type MonthGrowth={
 month:string;dimension:TrendDimension;segment:string;netSales:number;grossSales:number;discounts:number;units:number;
 products:number;monthNetSales:number;monthUnits:number;contributionPct:number;unitContributionPct:number;
 priorMonthSales:number|null;priorYearSales:number|null;priorMonthUnits:number|null;priorYearUnits:number|null;
 momSalesPct:number|null;yoySalesPct:number|null;momUnitsPct:number|null;yoyUnitsPct:number|null;
 momChangeBDT:number|null;yoyChangeBDT:number|null;
};
export type MonthlyCoverage={month:string;netSales:number;units:number;businessUnitMappedSalesPct:number;categoryMappedSalesPct:number;brandMappedSalesPct:number;};
const n=(v:unknown)=>{const x=Number(v||0);return Number.isFinite(x)?x:0;};
const round=(v:number,p=2)=>Number(v.toFixed(p));
const pct=(a:number,b:number)=>b!==0?round(a/b*100):0;
const growth=(now:number,then:number|null)=>then===null||then===0?null:round((now-then)/Math.abs(then)*100);
const previous=(ym:string,delta:number)=>{const [y,m]=ym.split('-').map(Number);const d=new Date(Date.UTC(y,m-1-delta,1));return d.toISOString().slice(0,7);};

type Working={month:string;segment:string;netSales:number;grossSales:number;discounts:number;units:number;products:Set<string>};
export function calculateMonthlyGrowth(products:ClassifiedProduct[],dim:TrendDimension){
 const monthly=new Map<string,{netSales:number;units:number;buUnmapped:number;categoryUnmapped:number;brandUnmapped:number}>();
 const groups=new Map<string,Working>();
 for(const p of products){
  if(!p.month)continue;
  const month=String(p.month).slice(0,7);const sale=n(p.net_sales),units=n(p.units);
  let summary=monthly.get(month);
  if(!summary){summary={netSales:0,units:0,buUnmapped:0,categoryUnmapped:0,brandUnmapped:0};monthly.set(month,summary);}
  summary.netSales+=sale;summary.units+=units;
  if(p.business_unit==='Unmapped')summary.buUnmapped+=sale;
  if(p.category==='Unmapped')summary.categoryUnmapped+=sale;
  if(p.brand==='Unmapped')summary.brandUnmapped+=sale;
  const segment=String(p[dim]||'Unmapped');const key=JSON.stringify([month,segment]);
  let item=groups.get(key);
  if(!item){item={month,segment,netSales:0,grossSales:0,discounts:0,units:0,products:new Set()};groups.set(key,item);}
  item.netSales+=sale;item.grossSales+=n(p.gross_sales);item.discounts+=n(p.discounts);item.units+=units;item.products.add(p.product_key);
 }
 const months=[...monthly.keys()].sort();
 const segments=[...new Set([...groups.values()].map(x=>x.segment))].sort((a,b)=>a==='Unmapped'?1:b==='Unmapped'?-1:a.localeCompare(b));
 const rows:MonthGrowth[]=[];
 for(const month of months){
  const total=monthly.get(month)!;
  for(const segment of segments){
   const current=groups.get(JSON.stringify([month,segment]));const value=current?.netSales||0,units=current?.units||0;
   const priorMonth=previous(month,1),priorYear=previous(month,12);
   const monthBaseline=monthly.has(priorMonth)?groups.get(JSON.stringify([priorMonth,segment])):undefined;
   const yearBaseline=monthly.has(priorYear)?groups.get(JSON.stringify([priorYear,segment])):undefined;
   // Missing segment within an observed month means zero; months absent from the imported history are N/A.
   const pms=monthly.has(priorMonth)?monthBaseline?.netSales||0:null;
   const pys=monthly.has(priorYear)?yearBaseline?.netSales||0:null;
   const pmu=monthly.has(priorMonth)?monthBaseline?.units||0:null;
   const pyu=monthly.has(priorYear)?yearBaseline?.units||0:null;
   rows.push({month,dimension:dim,segment,netSales:round(value),grossSales:round(current?.grossSales||0),
    discounts:round(current?.discounts||0),units:round(units,3),products:current?.products.size||0,
    monthNetSales:round(total.netSales),monthUnits:round(total.units,3),
    contributionPct:pct(value,total.netSales),unitContributionPct:pct(units,total.units),
    priorMonthSales:pms===null?null:round(pms),priorYearSales:pys===null?null:round(pys),
    priorMonthUnits:pmu===null?null:round(pmu,3),priorYearUnits:pyu===null?null:round(pyu,3),
    momSalesPct:growth(value,pms),yoySalesPct:growth(value,pys),momUnitsPct:growth(units,pmu),yoyUnitsPct:growth(units,pyu),
    momChangeBDT:pms===null?null:round(value-pms),yoyChangeBDT:pys===null?null:round(value-pys)});
  }
 }
 const coverage:MonthlyCoverage[]=months.map(month=>{
  const r=monthly.get(month)!;
  return {month,netSales:round(r.netSales),units:round(r.units,3),
   businessUnitMappedSalesPct:pct(r.netSales-r.buUnmapped,r.netSales),
   categoryMappedSalesPct:pct(r.netSales-r.categoryUnmapped,r.netSales),
   brandMappedSalesPct:pct(r.netSales-r.brandUnmapped,r.netSales)};
 });
 return {months,segments,rows,coverage};
}

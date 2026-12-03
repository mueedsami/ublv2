export type Metric = { sales: number; units: number; gross: number; discounts: number };
export type Product = { key: string; name: string; sku: string; ublCode: string; bu: string; category: string; brand: string; status: string; method: string; months: Record<string, Metric> };
export type Report = { products: Product[]; months: string[]; summaryOnlyMonths: string[]; periodEnds?: Record<string,string> };
export type Level = 'bu' | 'category' | 'brand' | 'key';
export type Scope = Partial<Record<Level, string>>;
export const levels: Level[] = ['bu', 'category', 'brand', 'key'];
export const labels: Record<Level,string> = {bu:'Business Unit', category:'Category', brand:'Brand', key:'SKU / Product'};
export const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const monthsFor = (year:number) => monthNames.map((_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
export const zero = ():Metric => ({sales:0,units:0,gross:0,discounts:0});
export function add(a:Metric,b:Metric):Metric {return {sales:a.sales+b.sales,units:a.units+b.units,gross:a.gross+b.gross,discounts:a.discounts+b.discounts};}
export function numberValue(v:unknown):number {const n=Number(v??0);return Number.isFinite(n)?n:0;}
export function filterProducts(products:Product[],scope:Scope):Product[]{return products.filter(p=>levels.every(k=>!scope[k]||scope[k]===p[k]));}
export function aggregate(products:Product[]):Record<string,Metric>{const out:Record<string,Metric>={};for(const p of products)for(const [m,v] of Object.entries(p.months))out[m]=add(out[m]||zero(),v);return out;}
export function valueAt(series:Record<string,Metric>,available:Set<string>,month:string):Metric|null{return available.has(month)?series[month]||zero():null;}
export function change(current:number|null,prior:number|null):number|null{return current===null||prior===null||prior===0?null:(current-prior)/prior*100;}
export function previousMonth(month:string):string {const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7);}
export function comparableMonths(available:Set<string>):string[]{return monthsFor(2026).filter(m=>available.has(m)&&available.has('2025'+m.slice(4)));}
export function sumMonths(series:Record<string,Metric>,months:string[]):Metric|null{return months.length?months.reduce((a,m)=>add(a,series[m]||zero()),zero()):null;}
export function share(value:number|null,total:number|null):number|null{return value===null||total===null||total===0?null:value/total*100;}
export function groupProducts(products:Product[],level:Level){const groups=new Map<string,Product[]>();for(const p of products){const key=p[level];const g=groups.get(key);if(g)g.push(p);else groups.set(key,[p]);}return [...groups].map(([id,items])=>({id,items,name:level==='key'?items[0].name:id,series:aggregate(items)}));}
// QUB_PROFIT_REPORTING_V1

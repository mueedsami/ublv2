import {classifyProducts,isUnmappedLabel,type SaleProduct,type MasterProduct,type ManualMap,csvFile} from './qub-sales-contribution';
export const dims=['business_unit','category','brand','format'] as const;
export type Dim=typeof dims[number];
export type Metric={sales:number;units:number};
export type MonthInfo={month:string;end:string|null;status:'Complete'|'MTD'|'Missing'|'Unreconciled'|'Cutoff unknown';metric:Metric|null};
export type Summary={month:string;period_end?:string|null;net_line_value:unknown;units:unknown};
export type Product={key:string;name:string;sku:string;ublCode:string;business_unit:string;category:string;brand:string;format:string;status:string;method:string;months:Record<string,Metric>};
export type Report={through:string;months:MonthInfo[];products:Product[];years:number[];totals:Metric|null;excluded:Metric;excludedProducts:number};
export const labels:Record<Dim,string>={business_unit:'Business Unit',category:'Category',brand:'Brand',format:'Format'};
export const zero=():Metric=>({sales:0,units:0});
export const add=(a:Metric,b:Metric):Metric=>({sales:a.sales+b.sales,units:a.units+b.units});
export const share=(v:number|null,t:number|null)=>v===null||t===null||t===0?null:v/t*100;
export function validMonth(s:string){return /^20\d\d-(0[1-9]|1[0-2])$/.test(s);}
export function dhakaMonth(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit'}).formatToParts(now).filter(p=>p.type==='year'||p.type==='month').map(p=>p.value).join('-');}
export function monthKeys(through:string){if(!validMonth(through))throw Error('Invalid period');return Array.from({length:Number(through.slice(5))},(_,i)=>`${through.slice(0,4)}-${String(i+1).padStart(2,'0')}`);}
function numeric(v:unknown){if((typeof v!=='number'&&typeof v!=='string')||String(v).trim()===''||!Number.isFinite(Number(v)))throw Error('Missing or invalid sales quantity/value');return Number(v);}
function monthEnd(m:string){return new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5)),0)).toISOString().slice(0,10);}
function validDay(s:string){return /^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
export function buildYtd(through:string,sales:SaleProduct[],summaries:Summary[],masters:MasterProduct[],maps:ManualMap[],years:number[]):Report{
 const keys=monthKeys(through),allowed=new Set(keys),summary=new Map<string,Summary>(),seen=new Set<string>(),totals=new Map<string,Metric>();
 for(const s of summaries){const m=String(s.month).slice(0,7);if(!allowed.has(m))continue;if(summary.has(m))throw Error('Duplicate month summary');summary.set(m,s);}
 for(const r of sales){const m=String(r.month).slice(0,7);if(!allowed.has(m)||!r.product_key)throw Error('Unexpected SKU-period record');const k=JSON.stringify([m,r.product_key]);if(seen.has(k))throw Error('Duplicate SKU-period record');seen.add(k);const v={sales:numeric(r.net_sales),units:numeric(r.units)};totals.set(m,add(totals.get(m)||zero(),v));}
 const months:MonthInfo[]=keys.map(m=>{const s=summary.get(m),v=totals.get(m),end=s?.period_end||null;if(!s&&!v)return {month:m,end,status:'Missing',metric:null};if(!s||!v||s.net_line_value==null||s.units==null||Math.abs(v.sales-numeric(s.net_line_value))>0.011||Math.abs(v.units-numeric(s.units))>0.000001)return {month:m,end,status:'Unreconciled',metric:null};const status=!end||!validDay(end)||!end.startsWith(m)?'Cutoff unknown':end===monthEnd(m)?'Complete':'MTD';return {month:m,end,status,metric:v};});
 // One current classification per exact source product key across the selected period; do not merge bundles or name proxies.
 const usable=new Set(months.filter(m=>m.metric!==null).map(m=>m.month));
 const usableLatest=new Map<string,SaleProduct>();for(const r of sales){if(!usable.has(String(r.month).slice(0,7)))continue;const old=usableLatest.get(r.product_key);if(!old||String(old.month)<String(r.month))usableLatest.set(r.product_key,r);}
 const products=new Map<string,Product>();for(const p of classifyProducts([...usableLatest.values()],masters,maps))products.set(p.product_key,{key:p.product_key,name:p.product_name||p.product_key,sku:p.source_sku||'',ublCode:p.matched_ubl_code,business_unit:p.business_unit,category:p.category,brand:p.brand,format:p.format,status:p.mapping_status,method:p.mapping_method,months:{}});
 for(const r of sales){const m=String(r.month).slice(0,7);if(usable.has(m))products.get(r.product_key)!.months[m]={sales:numeric(r.net_sales),units:numeric(r.units)};}
 const all=[...products.values()];const included=all.filter(p=>p.status==='Mapped'&&p.method!=='Bundle under review');const omitted=all.filter(p=>p.status!=='Mapped'||p.method==='Bundle under review');
 return {through,months,products:included,excluded:sumProducts(omitted),excludedProducts:omitted.length,years,totals:usable.size?months.reduce((a,m)=>add(a,m.metric||zero()),zero()):null};
}
export type Scope=Partial<Record<Dim,string>>;
export function filterProducts(products:Product[],scope:Scope,search=''){const q=search.trim().toLowerCase();return products.filter(p=>dims.every(d=>!scope[d]||scope[d]===p[d])&&(!q||`${p.name} ${p.sku} ${p.key} ${p.ublCode}`.toLowerCase().includes(q)));}
export function sumProducts(products:Product[],month?:string):Metric {return products.reduce((a,p)=>add(a,month?p.months[month]||zero():Object.values(p.months).reduce(add,zero())),zero());}
export type Group={id:string;name:string;items:Product[];metric:Metric};
export function groups(products:Product[],dim:Dim|'sku'):Group[]{const map=new Map<string,Product[]>();for(const p of products){if(dim!=='sku'&&isUnmappedLabel(p[dim]))continue;const id=dim==='sku'?p.key:p[dim];const items=map.get(id)||[];items.push(p);map.set(id,items);}return [...map].map(([id,items])=>({id,name:dim==='sku'?items[0].name:id,items,metric:sumProducts(items)})).sort((a,b)=>b.metric.sales-a.metric.sales||a.id.localeCompare(b.id));}
export function matrixCsv(report:Report,rows:Group[],scopeTotal:Metric,dim:Dim|'sku'){
 const fields=['Period through','Level','Key','Name','Source SKU','UBL code','BU','Category','Brand','Format','Mapping status','Mapping method','YTD sales BDT','YTD sales share of all imported %','YTD sales share of filtered scope %','YTD units','YTD unit share of all imported %','YTD unit share of scope %','Excluded mapping/review sales BDT','Excluded mapping/review units',...report.months.flatMap(m=>[`${m.month} status`,`${m.month} through`,`${m.month} sales BDT`,`${m.month} sales share of all %`,`${m.month} units`,`${m.month} unit share of all %`])];
 return csvFile(fields,rows.map(g=>{const p=dim==='sku'?g.items[0]:null;return [report.through,dim,g.id,g.name,p?.sku,p?.ublCode,p?.business_unit,p?.category,p?.brand,p&& !isUnmappedLabel(p.format)?p.format:'',p?.status,p?.method,g.metric.sales,share(g.metric.sales,report.totals?.sales??null),share(g.metric.sales,scopeTotal.sales),g.metric.units,share(g.metric.units,report.totals?.units??null),share(g.metric.units,scopeTotal.units),report.excluded.sales,report.excluded.units,...report.months.flatMap(m=>{const v=m.metric?sumProducts(g.items,m.month):null;return [m.status,m.end,v?.sales,share(v?.sales??null,m.metric?.sales??null),v?.units,share(v?.units??null,m.metric?.units??null)];})];}));
}

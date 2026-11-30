/** Excel PivotTable-ready OLA exports. No database writes or guessed stock statuses. */
import type {OlaSkuEvidence, EvidenceStatus, DaySummary} from '@/lib/ola-deep-dive';
import type {XlsxCell} from '@/lib/xlsx-writer';

export type PivotRow = {
  account:string;branch:string;sku:string;product:string;bu:string;category:string;brand:string;
  format:string;subCategory:string;ublCode:string;basepack:string;basepackId:string;
  productType:string;retailType:string;variant:string;mapping:string;
  byDate:Map<string,EvidenceStatus>;
};
const accountLabels:Record<string,string>={arogga:'Arogga',beauty_booth:'BeautyBooth',cartup:'Cartup',daraz:'Daraz',othoba:'Othoba',pandamart:'PandaMart',shajgoj:'Shajgoj',shwapno:'Shwapno',ushop:'Ushop',foodi:'Foodi',chaldal:'Chaldal',meenabazar:'Meena Bazar',rokomari:'Rokomari'};
const cell=(s:string)=>s||'Unclassified';
const key=(r:OlaSkuEvidence)=>JSON.stringify([r.account,r.branch,r.sku]);
export const availabilityNumber=(status:EvidenceStatus):number|null=>status==='Available'?1:status==='OOS'?0:null;

export class SkuPivotCollector {
  private rows=new Map<string,PivotRow>();
  addDay(rows:OlaSkuEvidence[]):void{
    for(const r of rows){
      const k=key(r);
      let v=this.rows.get(k);
      if(!v){v={account:accountLabels[r.account]||r.account,branch:r.branch,sku:r.sku,product:r.product,
        bu:r.businessUnit,category:r.category,brand:r.brand,format:r.format,subCategory:r.subCategory,
        ublCode:r.ublCode,basepack:r.basepack,basepackId:r.basepackId,productType:r.productType,retailType:r.retailType,
        variant:r.variant,mapping:r.mapping,byDate:new Map()};this.rows.set(k,v);}
      // A date is a single selected run snapshot. Never merge multiple runs into one date.
      if(v.byDate.has(r.date))throw new Error(`Duplicate evidence ${r.date}/${r.account}/${r.branch}/${r.sku}`);
      v.byDate.set(r.date,r.status);
    }
  }
  finish(dates:string[]){
    // Match the sample's third tab: A–G classification, then one date column per day, then Average.
    // Put all additional audit fields AFTER Average to keep the core SKU matrix clean and pivot-friendly.
    const headers=['Account Name','SKU ID','Product Name','BU','Category','Brand','Format',
      ...dates,'Average','Branch / Store','UBL Code','Basepack','Basepack ID','Sub-category',
      'Product Type','Retail Type','Variant','Master Mapping',
      'Available Days','OOS Days','Unknown Days','Not Observed Days','No Run Days'];
    const reportRows:XlsxCell[][]=[];
    const sorted=[...this.rows.values()].sort((a,b)=>a.account.localeCompare(b.account)||a.branch.localeCompare(b.branch)||a.brand.localeCompare(b.brand)||a.product.localeCompare(b.product)||a.sku.localeCompare(b.sku));
    for(const r of sorted){
      const values=dates.map(d=>availabilityNumber(r.byDate.get(d)??'No run'));
      const valid=values.filter((v):v is number=>v!==null);
      const count=(v:EvidenceStatus)=>dates.filter(d=>r.byDate.get(d)===v).length;
      reportRows.push([
        r.account,r.sku,r.product,cell(r.bu),cell(r.category),cell(r.brand),cell(r.format),
        ...values,valid.length?valid.reduce((n,v)=>n+v,0)/valid.length:null,
        r.branch,r.ublCode,r.basepack,r.basepackId,r.subCategory,r.productType,r.retailType,r.variant,r.mapping,
        count('Available'),count('OOS'),count('Unknown'),count('Not observed'),count('No run'),
      ]);
    }
    return {headers,rows:reportRows,percentColumns:[headers.indexOf('Average')],freezeColumns:3,distinct:sorted.length};
  }
}

export const longHeaders=['Date (BD)','Account Name','Branch / Store','SKU ID','Product Name','BU','Category',
  'Brand','Format','Sub-category','UBL Code','Basepack','Basepack ID','Product Type','Retail Type','Variant',
  'Available (1/0)','Stock Status','Basepack Status','Stock Qty','Price (BDT)','Observed At UTC','Run Status','Master Mapping','Product URL'];
export const pivotLongValues=(r:OlaSkuEvidence):Array<string|number|null>=>[
  r.date,accountLabels[r.account]||r.account,r.branch,r.sku,r.product,r.businessUnit,r.category,
  r.brand,r.format,r.subCategory,r.ublCode,r.basepack,r.basepackId,r.productType,r.retailType,r.variant,
  availabilityNumber(r.status),r.status,r.basepackStatus,r.stockQty,r.price,r.observedAt,r.runStatus,r.mapping,r.productUrl,
];
const escapeCsv=(v:unknown)=>{let s=String(v??'');if(/^[\s]*[=+@\-\t\r]/.test(s))s="'"+s;return `"${s.replace(/"/g,'""')}"`;};
export const pivotLongHeader=()=>longHeaders.map(escapeCsv).join(',');
export const pivotLongCsvRow=(r:OlaSkuEvidence)=>pivotLongValues(r).map(escapeCsv).join(',');

export function coverageSheet(days:DaySummary[]){
  const headers=['Date','Accounts with Scrape','Available (observations)','OOS (observations)','Unknown (observations)','OLA %'];
  const rows:XlsxCell[][]=days.map(d=>[d.date,d.accountRuns,d.available,d.oos,d.unknown,d.ola===null?null:d.ola/100]);
  return {name:'Daily Coverage',headers,rows,percentColumns:[5]};
}
export function instructionsSheet(month:string,dates:string[],pairs:number){
  const headers=['Topic','Instructions / Definitions'];
  const rows:XlsxCell[][]=[
    ['Report','Monthly SKU × Day Availability Matrix'],['Month',month],['Dates included',dates.length],['Distinct account × branch × SKU',pairs],
    ['Source','Live Supabase daily OLA scraper observations; current active SKU mappings'],
    ['Matrix cell 1','Confirmed available on the specified date and marketplace / branch'],
    ['Matrix cell 0','Confirmed out of stock on the specified date and marketplace / branch'],
    ['Blank date cell','Unknown, not observed, or no scrape — NEVER assume OOS'],
    ['Average','Available days / (available days + OOS days); blank if no confirmed status'],
    ['PandaMart','Each branch is a separate row for the same retailer SKU'],
    ['Master classification','BU, Category and Brand from CURRENT master mappings. Format is best-available sub-category (fallback product type), not a dedicated Format field.'],
    ['Excel pivot: Account / BU / Brand','Use Available Days and OOS Days; calculate SUM(Available Days)/SUM(Available Days+OOS Days) for an accurate weighted rollup.'],
    ['Accurate aggregate OLA','For weighted percentage use SUM(Available Days) / SUM(Available Days + OOS Days), excluding missing'],
    ['Daily PivotTable','Use separate Pivot Raw Data CSV: Rows = Date/BU/Brand; Values = Average of Available (1/0)'],
    ['No database changes','This export runs with SELECT statements only.'],
  ];
  return {name:'Read Me',headers,rows};
}

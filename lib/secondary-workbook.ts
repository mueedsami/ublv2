import ExcelJS from 'exceljs';
import {createHash} from 'node:crypto';

export const MAX_SECONDARY_BYTES=2*1024*1024;
export const SECONDARY_CODES:Record<string,string>={'D43-03639':'shajgoj','D43-1975782':'othoba'};
const headers=['Month','Customer Code','Customer Name','Date','SKU Code','SKU Name','Basepack','Category','Brand','Pack Size','Ctn','Pcs','Delivered Qnty','LP','TP','MRP','Total Value LP','Total Value TP'];
const norm=(x:string)=>x.trim().replace(/\s+/g,' ').toLowerCase();
export type SourceRow={source_row:number;customer_code:string;customer_name:string;report_date:string;sku_code:string;sku_name:string;source_basepack:string;source_category:string;source_brand:string;pack_size:number;cartons:number;pieces:number;delivered_qty:number;lp:number;tp:number;mrp:number;lp_value:number;tp_value:number};
export type MonthPreview={account:string;month:string;period_end:string;rows:number;duplicates:number;units:number;lp:number;tp:number};
function value(v:ExcelJS.CellValue):unknown{
 if(v&&typeof v==='object'&&!(v instanceof Date)){
  if('result' in v){if(v.result===undefined||v.result===null)throw new Error('Formula has no cached result; recalculate and save in Excel');return value(v.result as ExcelJS.CellValue);}
  if('richText' in v)return v.richText.map(x=>x.text).join('');
  if('text' in v)return v.text;
  throw new Error('Unsupported or error cell value');
 }
 return v;
}
function str(x:unknown){return x==null?'':String(x).trim();}
function num(x:unknown){if(typeof x!=='number'&&(!str(x)||!/^[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(str(x))))throw Error('Missing or invalid numeric value');const n=Number(x);if(!Number.isFinite(n)||n<0||n>1e12)throw Error('Numeric value outside accepted range');return n;}
const monthNames=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function reportDate(v:unknown,monthLabel:unknown,date1904:boolean){
 let d:Date;
 if(v instanceof Date)d=v;
 else if(typeof v==='number'&&Number.isInteger(v))d=new Date(Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:30)+v*86400000);
 else if(/^\d{4}-\d{2}-\d{2}$/.test(str(v)))d=new Date(str(v)+'T00:00:00Z');
 else throw Error('Date must be an Excel date or ISO date');
 if(!Number.isFinite(d.getTime()))throw Error('Invalid report date');
 const y=d.getUTCFullYear(),m=d.getUTCMonth(),day=d.getUTCDate();
 if(y<2024||y>2100||day<1)throw Error('Invalid reporting date');
 if(typeof v==='string'&&d.toISOString().slice(0,10)!==v.trim())throw Error('Invalid date');
 const label=str(monthLabel).match(/^([A-Za-z]+)\s*['’\- ]?\s*(\d{2}|\d{4})$/);
 if(!label||monthNames[m]!==label[1].slice(0,3).toLowerCase()||Number(label[2])!==(label[2].length===2?y%100:y))throw Error('Month label does not match report date');
 return d.toISOString().slice(0,10);
}
export async function parseSecondaryWorkbook(bytes:Buffer,cutoffOverride=""){
 if(bytes.length<100||bytes.length>MAX_SECONDARY_BYTES)throw Error('Secondary XLSX must be 100 bytes–2 MB');
 const workbook=new ExcelJS.Workbook();
 // ExcelJS accepts an ArrayBuffer in its typings; copy to an ordinary Uint8Array-backed buffer.
 await workbook.xlsx.load(Uint8Array.from(bytes).buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
 const matches=workbook.worksheets.filter(s=>headers.every((h,i)=>norm(str(value(s.getRow(1).getCell(i+1).value)))===norm(h)));
 if(matches.length!==1)throw Error('Expected exactly one worksheet with the original 18 secondary sales columns in row 1');
 const ws=matches[0];if(ws.rowCount>20001||ws.columnCount>100)throw Error('Workbook exceeds the 20,000-row / 100-column safety limit');
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 if(cutoffOverride&&(!/^20\d{2}-\d{2}-\d{2}$/.test(cutoffOverride)||!Number.isFinite(Date.parse(cutoffOverride+'T00:00:00Z'))||new Date(cutoffOverride+'T00:00:00Z').toISOString().slice(0,10)!==cutoffOverride||cutoffOverride>today))throw Error('Enter a valid actual reporting cutoff, not a future date');
 const rows:SourceRow[]=[];const groups=new Map<string,MonthPreview>();const seen=new Set<string>();
 for(let i=2;i<=ws.rowCount;i++){
  try{
   const a=headers.map((_,j)=>value(ws.getRow(i).getCell(j+1).value));
   if(a.every(v=>v==null||v===''))continue;
   const code=str(a[1]);const account=SECONDARY_CODES[code];if(!account)throw Error(`Unknown Customer Code: ${code}`);
   const r:SourceRow={source_row:i,customer_code:code,customer_name:str(a[2]),report_date:reportDate(a[3],a[0],!!workbook.properties.date1904),sku_code:str(a[4]),sku_name:str(a[5]),source_basepack:str(a[6]),source_category:str(a[7]),source_brand:str(a[8]),pack_size:num(a[9]),cartons:num(a[10]),pieces:num(a[11]),delivered_qty:num(a[12]),lp:num(a[13]),tp:num(a[14]),mrp:num(a[15]),lp_value:num(a[16]),tp_value:num(a[17])};
   if(!/^\d+$/.test(r.sku_code)||!r.sku_name||!r.source_basepack||!r.customer_name)throw Error('Missing or invalid customer/SKU/basepack');
   if([r.sku_name,r.source_basepack,r.customer_name,r.source_category,r.source_brand].some(t=>t.length>500))throw Error('Text exceeds 500 characters');
   if(![r.pack_size,r.cartons,r.pieces,r.delivered_qty].every(Number.isSafeInteger)||r.pack_size<=0||r.delivered_qty!==r.cartons*r.pack_size+r.pieces)throw Error('Delivered Qnty does not reconcile with carton and piece quantities');
   if(Math.abs(r.lp_value-r.lp*r.delivered_qty)>.02||Math.abs(r.tp_value-r.tp*r.delivered_qty)>.02)throw Error('LP or TP extended value does not reconcile');
   const month=r.report_date.slice(0,7)+'-01',key=account+'|'+month;
   if(cutoffOverride&&month.slice(0,7)===cutoffOverride.slice(0,7)){
    const [y,m]=month.split('-').map(Number),end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
    if(r.report_date!==end&&r.report_date!==cutoffOverride)throw Error('Source date conflicts with the explicit cutoff');
    r.report_date=cutoffOverride;
   }
   if(r.report_date>today)throw Error('Future reporting date; enter the actual cutoff for the latest month');
   const {source_row:_,...fields}=r;const fp=JSON.stringify(fields);const repeated=seen.has(fp);seen.add(fp);
   const g=groups.get(key)||{account,month,period_end:r.report_date,rows:0,duplicates:0,units:0,lp:0,tp:0};if(g.period_end!==r.report_date)throw Error("Mixed cutoffs within one account-month");g.rows++;g.duplicates+=Number(repeated);g.units+=r.delivered_qty;g.lp+=r.lp_value;g.tp+=r.tp_value;groups.set(key,g);rows.push(r);
  }catch(e){throw Error(`Worksheet ${ws.name}, row ${i}: ${e instanceof Error?e.message:String(e)}`);}
 }
 if(!rows.length)throw Error('No valid secondary sales rows');
 if(cutoffOverride&&rows.map(r=>r.report_date.slice(0,7)).sort().at(-1)!==cutoffOverride.slice(0,7))throw Error('Explicit cutoff must refer to the latest month in the workbook');
 return {sha256:createHash('sha256').update(bytes).update(cutoffOverride?'|cutoff:'+cutoffOverride:'').digest('hex'),rows,months:[...groups.values()].sort((a,b)=>a.account.localeCompare(b.account)||a.month.localeCompare(b.month))};
}

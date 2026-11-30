/** Read-only OLA month/day SKU evidence. Dates use Asia/Dhaka; no invented OOS. */
import {getSupabaseAdmin} from '@/lib/supabase-admin';

export const OLA_DEEP_ACCOUNTS=[
  {code:'arogga',name:'Arogga'}, {code:'beauty_booth',name:'BeautyBooth'},
  {code:'cartup',name:'Cartup'}, {code:'daraz',name:'Daraz'},
  {code:'othoba',name:'Othoba'}, {code:'pandamart',name:'PandaMart'},
  {code:'shajgoj',name:'Shajgoj'}, {code:'shwapno',name:'Shwapno'},
  {code:'ushop',name:'Ushop'}, {code:'foodi',name:'Foodi'},
  {code:'chaldal',name:'Chaldal'}, {code:'meenabazar',name:'Meena Bazar'}, {code:'rokomari',name:'Rokomari'},
] as const;
export type EvidenceStatus='Available'|'OOS'|'Unknown'|'Not observed'|'No run';
export type EvidenceMapping='Mapped'|'Ambiguous master mapping'|'Not mapped in master';
export type Raw=Record<string,unknown>;
export type OlaSkuEvidence={
  date:string; account:string; branch:string; sku:string; product:string; ublCode:string;
  basepack:string; basepackId:string; businessUnit:string; category:string; subCategory:string;
  brand:string; format:string; productType:string; retailType:string; variant:string; status:EvidenceStatus;
  basepackStatus:EvidenceStatus|null; stockQty:number|null; price:number|null; productUrl:string;
  observedAt:string; runStatus:string; mapping:EvidenceMapping;
};
export type RunMetric={run_id:string;account_code:string;run_status:string;observation_date:string;
  started_at:string|null;finished_at:string|null;checked_rows:number;available_rows:number;
  unavailable_rows:number;unknown_rows:number;branches_observed:number};
export type AccountDay={account:string;hasRun:boolean;runStatus:string|null;available:number;oos:number;unknown:number;
  observed:number;ola:number|null;branches:number};
export type DaySummary={date:string;available:number;oos:number;unknown:number;observed:number;
  accountRuns:number;ola:number|null;accounts:AccountDay[]};
export type MonthContext={month:string;dates:string[];today:string;accounts:{code:string;name:string}[];selected:Map<string,RunMetric>;
  mappings:Map<string,Raw>;ambiguous:Set<string>;byAccount:Map<string,Raw[]>;branches:string[];
  monthRuns:number;warnings:string[]};
export type DayResult={date:string;rows:OlaSkuEvidence[];stats:{available:number;oos:number;unknown:number;
  notObserved:number;noRun:number;unmapped:number;ambiguous:number;total:number;ola:number|null};warnings:string[]};

const s=(v:unknown)=>String(v??'').trim();
const norm=(v:unknown)=>s(v).toLocaleLowerCase('en');
const mappedKey=(account:unknown,sku:unknown)=>`${norm(account)}|${norm(sku)}`;
const itemKey=(account:unknown,branch:unknown,sku:unknown)=>`${norm(account)}|${norm(branch)}|${norm(sku)}`;
const number=(v:unknown):number|null=>v===null||v===undefined||s(v)===''||!Number.isFinite(Number(v))?null:Number(v);
const nonnegative=(v:unknown):number|null=>{const n=number(v);return n===null||n<0?null:n;};
const dhakaParts=(d:Date)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
export const todayDhaka=()=>{const p=dhakaParts(new Date());const part=(type:string)=>p.find(x=>x.type===type)?.value??'';return `${part('year')}-${part('month')}-${part('day')}`;};
export const dhakaDay=(raw:unknown)=>{
  if(!raw)return '';const d=new Date(s(raw));if(!Number.isFinite(d.getTime()))return '';
  const parts=dhakaParts(d);const part=(type:string)=>parts.find(x=>x.type===type)?.value??'';
  return `${part('year')}-${part('month')}-${part('day')}`;
};
export const validMonth=(v:string)=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
export const monthDates=(month:string,today=todayDhaka())=>{
  const [year,mm]=month.split('-').map(Number);const max=new Date(Date.UTC(year,mm,0)).getUTCDate();
  const count=month===today.slice(0,7)?Math.min(max,Number(today.slice(-2))):month>today.slice(0,7)?0:max;
  return Array.from({length:count},(_,i)=>`${month}-${String(i+1).padStart(2,'0')}`);
};
const ratio=(a:number,b:number)=>b?Math.round(10000*a/b)/100:null;

// Strict bounds prevent PostgREST's default 1,000-row cap from silently truncating reports.
async function paginate<T>(make:(offset:number,end:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>,max:number,label:string):Promise<T[]>{
  const output:T[]=[];const pageSize=500;
  for(let offset=0;offset<max;offset+=pageSize){
    const {data,error}=await make(offset,offset+pageSize-1);
    if(error)throw new Error(`${label}: ${error.message}`);
    const page=data??[];output.push(...page);
    if(page.length<pageSize)return output;
  }
  throw new Error(`${label}: report exceeds the ${max}-row safety bound. Nothing has been saved.`);
}

/** Success wins over partial on the same local date; newest within that class wins. */
export function chooseRuns(runs:RunMetric[],dates:string[]):Map<string,RunMetric>{
  const allowed=new Set(dates);const best=new Map<string,RunMetric>();
  for(const run of runs){
    const date=s(run.observation_date),account=norm(run.account_code);
    if(!allowed.has(date)||!['success','partial'].includes(run.run_status))continue;
    const key=`${date}|${account}`,old=best.get(key);
    const time=(r:RunMetric)=>s(r.finished_at)||s(r.started_at);
    if(!old||(old.run_status!=='success'&&run.run_status==='success')||
      (old.run_status===run.run_status && time(run)>time(old)))best.set(key,run);
  }
  return best;
}
const mappingSignature=(m:Raw)=>[m.product_id,m.basepack_id,m.product_name,m.packsize].map(s).join('|');
export function indexMappings(rows:Raw[]){
  const mappings=new Map<string,Raw>(),ambiguous=new Set<string>(),byAccount=new Map<string,Raw[]>();
  for(const m of rows){const sku=norm(m.account_sku),account=norm(m.account_code);if(!sku||!account)continue;
    const k=mappedKey(account,sku),old=mappings.get(k);
    if(!old)mappings.set(k,m);
    else if(mappingSignature(old)!==mappingSignature(m))ambiguous.add(k);
  }
  for(const [k,m] of mappings){const account=k.split('|')[0];const a=byAccount.get(account)??[];a.push(m);byAccount.set(account,a);}
  for(const rows of byAccount.values())rows.sort((a,b)=>s(a.product_name).localeCompare(s(b.product_name)));
  return {mappings,ambiguous,byAccount};
}

export function summarizeMonth(ctx:MonthContext):DaySummary[]{
  return ctx.dates.map(date=>{
    const accounts:AccountDay[]=ctx.accounts.map(a=>{
      const r=ctx.selected.get(`${date}|${a.code}`),available=Number(r?.available_rows??0),oos=Number(r?.unavailable_rows??0);
      const unknown=Number(r?.unknown_rows??0);return {account:a.code,hasRun:Boolean(r),runStatus:r?.run_status??null,
        available,oos,unknown,observed:available+oos+unknown,ola:ratio(available,available+oos),branches:Number(r?.branches_observed??0)};
    });
    const available=accounts.reduce((n,r)=>n+r.available,0),oos=accounts.reduce((n,r)=>n+r.oos,0),unknown=accounts.reduce((n,r)=>n+r.unknown,0);
    return {date,available,oos,unknown,observed:available+oos+unknown,
      accountRuns:accounts.filter(a=>a.hasRun).length,ola:ratio(available,available+oos),accounts};
  });
}

export async function getMonthContext(month:string):Promise<MonthContext>{
  if(!validMonth(month))throw new Error('Choose a valid YYYY-MM month.');
  const today=todayDhaka();if(month>today.slice(0,7))throw new Error('Future months have no observations.');
  const db=getSupabaseAdmin(),dates=monthDates(month,today);
  const next=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,10);
  const [metrics,mappingRows,accounts]=await Promise.all([
    paginate<RunMetric>((at,end)=>db.from('v_ola_scraped_run_metrics')
      .select('run_id,account_code,run_status,observation_date,started_at,finished_at,checked_rows,available_rows,unavailable_rows,unknown_rows,branches_observed')
      .gte('observation_date',`${month}-01`).lt('observation_date',next)
      .order('observation_date',{ascending:false}).order('finished_at',{ascending:false}).range(at,end),20000,'Daily run metrics'),
    paginate<Raw>((at,end)=>db.from('v_account_mappings')
      .select('account_code,account_sku,product_id,ubl_code,product_name,basepack_id,packsize,brand,business_group,category,sub_category,product_type,retail_type,variant,status')
      .eq('status','active').order('account_code').order('account_sku').range(at,end),20000,'Master SKU mappings'),
    paginate<{code:string;name:string}>((at,end)=>db.from('accounts').select('code,name').order('code').range(at,end),1000,'Account directory'),
  ]);
  const selected=chooseRuns(metrics,dates),{mappings,ambiguous,byAccount}=indexMappings(mappingRows);
  // All mapped or scraped marketplace accounts are included, even if no scraper ran this month.
  // This prevents the reference sample list or a hardcoded short list from silently narrowing exports.
  const wanted=new Set<string>([...mappingRows.map(r=>norm(r.account_code)),...metrics.map(r=>norm(r.account_code)),
    ...OLA_DEEP_ACCOUNTS.map(a=>a.code)].filter(Boolean));
  const nameByCode=new Map<string,string>([...accounts.map(a=>[norm(a.code),s(a.name)] as const),
    ...OLA_DEEP_ACCOUNTS.map(a=>[a.code,a.name] as const)]);
  const reportAccounts=[...wanted].sort().map(code=>({code,name:nameByCode.get(code)||code}));
  const warnings:string[]=[];
  if(ambiguous.size)warnings.push(`${ambiguous.size} account/SKU pairs have conflicting current master mappings; classifications are marked ambiguous.`);
  const panda=[...selected.values()].filter(r=>r.account_code==='pandamart'&&Number(r.branches_observed)>0)
    .sort((a,b)=>Number(b.branches_observed)-Number(a.branches_observed) || s(b.finished_at).localeCompare(s(a.finished_at)))[0];
  let branches:string[]=[];
  if(panda){const o=await paginate<{branch:string|null}>((at,end)=>db.from('ola_scrape_observations')
    .select('branch').eq('run_id',panda.run_id).order('id').range(at,end),10000,'Reference PandaMart branches');
    branches=[...new Set(o.map(x=>s(x.branch)).filter(Boolean))].sort();
  }
  if(!metrics.length)warnings.push('No successful/partial scraper runs exist in the selected month. All mapped products will appear as not scraped.');
  return {month,dates,today,accounts:reportAccounts,selected,mappings,ambiguous,byAccount,branches,monthRuns:metrics.length,warnings};
}

async function observationsForRunIds(ids:string[]):Promise<Raw[]>{
  if(!ids.length)return [];
  const db=getSupabaseAdmin(),result:Raw[]=[];
  for(let i=0;i<ids.length;i+=20){const batch=ids.slice(i,i+20);
    const rows=await paginate<Raw>((at,end)=>db.from('ola_scrape_observations')
      .select('id,run_id,account_code,account_sku,branch,status,availability,stock_qty,price,product_url,source_product,observed_at')
      .in('run_id',batch).order('id',{ascending:true}).range(at,end),20000,'Daily SKU observations');
    result.push(...rows);
  }
  return result;
}
const statusOf=(r:Raw):EvidenceStatus=>{
  const status=norm(r.status);if(status==='available')return 'Available';if(status==='unavailable')return 'OOS';
  if(status==='unknown')return 'Unknown';
  return r.availability===true?'Available':r.availability===false?'OOS':'Unknown';
};
const evidence=(date:string,account:string,branch:string,sku:string,master:Raw|undefined,ambiguous:boolean,
  raw:Raw|undefined,run:RunMetric|undefined):OlaSkuEvidence=>{
  const mapping:EvidenceMapping=ambiguous?'Ambiguous master mapping':master?'Mapped':'Not mapped in master';
  return {date,account,branch,sku,product:ambiguous?s(raw?.source_product)||sku:s(master?.product_name)||s(raw?.source_product)||sku,
    ublCode:ambiguous?'':s(master?.ubl_code),basepack:ambiguous?'':s(master?.packsize),basepackId:ambiguous?'':s(master?.basepack_id),
    businessUnit:ambiguous?'':s(master?.business_group),category:ambiguous?'':s(master?.category),subCategory:ambiguous?'':s(master?.sub_category),
    brand:ambiguous?'':s(master?.brand),
    // The database has no official Format field: sub-category is the most descriptive available proxy.
    format:ambiguous?'':s(master?.sub_category)||s(master?.product_type),
    productType:ambiguous?'':s(master?.product_type),retailType:ambiguous?'':s(master?.retail_type),
    variant:ambiguous?'':s(master?.variant),status:raw?statusOf(raw):run?'Not observed':'No run',
    basepackStatus:null,stockQty:raw?number(raw.stock_qty):null,price:raw?number(raw.price):null,
    productUrl:s(raw?.product_url),observedAt:s(raw?.observed_at),runStatus:run?.run_status??'',mapping};
};
export function buildDayRows(date:string,ctx:MonthContext,obs:Raw[]):DayResult{
  const latest=new Map<string,Raw>();let wrongDate=0;
  for(const o of obs){const account=norm(o.account_code),sku=s(o.account_sku),branch=account==='pandamart'?s(o.branch)||'Unspecified branch':'All';
    if(!sku)continue;
    // Timestamps are retained for audit; selected runs are grouped by completed Dhaka day.
    if(dhakaDay(o.observed_at)!==date){wrongDate++;continue;}
    const key=itemKey(account,branch,sku),prior=latest.get(key);
    if(!prior||s(o.observed_at)>s(prior.observed_at)||(s(o.observed_at)===s(prior.observed_at)&&Number(o.id)>Number(prior.id)))latest.set(key,o);
  }
  const rows:OlaSkuEvidence[]=[],seen=new Set<string>();
  for(const o of latest.values()){
    const account=norm(o.account_code),sku=s(o.account_sku),branch=account==='pandamart'?s(o.branch)||'Unspecified branch':'All';
    const key=itemKey(account,branch,sku),mkey=mappedKey(account,sku),run=ctx.selected.get(`${date}|${account}`);
    rows.push(evidence(date,account,branch,sku,ctx.mappings.get(mkey),ctx.ambiguous.has(mkey),o,run));seen.add(key);
  }
  for(const a of ctx.accounts){const run=ctx.selected.get(`${date}|${a.code}`);
    const accountBranches=a.code==='pandamart'?(ctx.branches.length?ctx.branches:['Unspecified branch']):['All'];
    for(const branch of accountBranches){for(const m of ctx.byAccount.get(a.code)??[]){const sku=s(m.account_sku),key=itemKey(a.code,branch,sku);
      if(seen.has(key))continue;
      rows.push(evidence(date,a.code,branch,sku,m,ctx.ambiguous.has(mappedKey(a.code,sku)),undefined,run));seen.add(key);
    }}
  }
  // Same account + branch + basepack: one IS variant makes the basepack available.
  const bp=new Map<string,Set<EvidenceStatus>>();
  for(const r of rows){if(!r.basepackId||r.mapping!=='Mapped')continue;
    const key=`${r.account}|${r.branch}|${r.basepackId}`;const statuses=bp.get(key)??new Set<EvidenceStatus>();
    statuses.add(r.status);bp.set(key,statuses);
  }
  for(const r of rows){if(!r.basepackId||r.mapping!=='Mapped')continue;
    const v=bp.get(`${r.account}|${r.branch}|${r.basepackId}`)!;
    r.basepackStatus=v.has('Available')?'Available':v.has('OOS')?'OOS':v.has('Unknown')?'Unknown':v.has('Not observed')?'Not observed':'No run';
  }
  rows.sort((a,b)=>a.account.localeCompare(b.account)||a.branch.localeCompare(b.branch)||a.brand.localeCompare(b.brand)||a.product.localeCompare(b.product)||a.sku.localeCompare(b.sku));
  const count=(status:EvidenceStatus)=>rows.filter(r=>r.status===status).length;
  const available=count('Available'),oos=count('OOS');
  return {date,rows,stats:{available,oos,unknown:count('Unknown'),notObserved:count('Not observed'),noRun:count('No run'),
    unmapped:rows.filter(r=>r.mapping==='Not mapped in master').length,ambiguous:rows.filter(r=>r.mapping==='Ambiguous master mapping').length,
    total:rows.length,ola:ratio(available,available+oos)},warnings:wrongDate?[`${wrongDate} observations had timestamps outside the run's Dhaka completion day and were excluded from ${date}.`]:[]};
}
export async function getDay(ctx:MonthContext,date:string):Promise<DayResult>{
  if(!ctx.dates.includes(date))throw new Error('Choose a calendar date inside the selected month, up to today.');
  const runs=ctx.accounts.map(a=>ctx.selected.get(`${date}|${a.code}`)).filter((r):r is RunMetric=>Boolean(r));
  const obs=await observationsForRunIds(runs.map(r=>r.run_id));
  return buildDayRows(date,ctx,obs);
}

export const csvHeaders=['Date (BD)','Account','Branch / Store','Retailer SKU ID','Product name','UBL product code','Basepack description','Basepack ID',
  'Business unit','Category','Sub-category','Brand','Format (sub-category proxy)','Product type','Retail type','Variant','SKU status','Basepack status',
  'Stock quantity','Scraped price (BDT)','Observed at (UTC)','Run status','Master mapping','Product URL'];
const csvClean=(value:unknown)=>{let t=String(value??'');if(/^[\s]*[=+@\-\t\r]/.test(t))t=`'${t}`;return `"${t.replace(/"/g,'""')}"`;};
export const csvRow=(r:OlaSkuEvidence)=>[
  r.date,r.account,r.branch,r.sku,r.product,r.ublCode,r.basepack,r.basepackId,r.businessUnit,r.category,r.subCategory,
  r.brand,r.format,r.productType,r.retailType,r.variant,r.status,r.basepackStatus,r.stockQty,r.price,r.observedAt,r.runStatus,r.mapping,r.productUrl,
].map(csvClean).join(',');
export const csvHeader=()=>csvHeaders.map(csvClean).join(',');
export type EvidenceFilters={account:string;status:string;businessUnit:string;category:string;brand:string;format:string;search:string;onlyMapped:boolean};
export const filterEvidence=(r:OlaSkuEvidence,f:EvidenceFilters)=>{
  if(f.onlyMapped && r.mapping!=='Mapped')return false;
  if(f.account!=='all'&&r.account!==f.account)return false;
  if(f.status!=='all'&&r.status!==f.status)return false;
  if(f.businessUnit!=='all'&&r.businessUnit!==f.businessUnit)return false;
  if(f.category!=='all'&&r.category!==f.category)return false;
  if(f.brand!=='all'&&r.brand!==f.brand)return false;
  if(f.format!=='all'&&r.format!==f.format)return false;
  if(f.search&&!`${r.sku} ${r.product} ${r.ublCode} ${r.basepack} ${r.branch} ${r.variant}`.toLowerCase().includes(f.search.toLowerCase()))return false;
  return true;
};

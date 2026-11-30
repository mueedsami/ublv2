'use client';

import {useCallback,useEffect,useMemo,useState} from 'react';
import {CalendarDays,Download,Search,RefreshCw,ChevronLeft,ChevronRight,ExternalLink,Database,FilterX} from 'lucide-react';
import type {OlaSkuEvidence,EvidenceStatus,AccountDay,DaySummary} from '@/lib/ola-deep-dive';
import './deep-dive.css';

type MonthReport={month:string;today:string;dates:string[];accounts:{code:string;name:string}[];days:DaySummary[];
  monthRuns:number;mappedSkuPairs:number;ambiguousSkuPairs:number;pandaBranches:string[];warnings:string[];methodology:string};
type DayReport={month:string;date:string;rows:OlaSkuEvidence[];stats:{available:number;oos:number;unknown:number;notObserved:number;noRun:number;unmapped:number;ambiguous:number;total:number;ola:number|null};
  accounts:AccountDay[];warnings:string[]};
const today=()=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const f=(t:string)=>p.find(x=>x.type===t)?.value??'';return `${f('year')}-${f('month')}-${f('day')}`;};
const shifted=(month:string,delta:number)=>{const[y,m]=month.split('-').map(Number);const x=new Date(Date.UTC(y,m-1+delta,1));return `${x.getUTCFullYear()}-${String(x.getUTCMonth()+1).padStart(2,'0')}`;};
const pct=(v:number|null|undefined)=>v===null||v===undefined?'—':`${v.toFixed(1)}%`;
const num=(v:number|null|undefined)=>v===null||v===undefined?'—':v.toLocaleString('en-US');
const safeUrl=(v:string)=>{try{const url=new URL(v);return ['http:','https:'].includes(url.protocol)?url.href:null;}catch{return null;}};
const tone=(v:number|null)=>v===null?'missing':v>=80?'good':v>=60?'medium':'bad';
const allStates:EvidenceStatus[]=['OOS','Available','Unknown','Not observed','No run'];
const dayLabel=(v:string)=>new Date(`${v}T12:00:00Z`).toLocaleDateString('en-US',{weekday:'short',day:'2-digit',month:'short',timeZone:'UTC'});
const downloadCsv=(name:string,rows:(string|number|null|undefined)[][])=>{
  const quote=(v:unknown)=>{let t=String(v??'');if(/^[\s]*[=+@\-\t\r]/.test(t))t=`'${t}`;return `"${t.replace(/"/g,'""')}"`;};
  const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv; charset=utf-8'});
  const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);
};

export default function OlaMonthlyDeepDive(){
  const[month,setMonth]=useState(()=>today().slice(0,7)),[date,setDate]=useState('');
  const[report,setReport]=useState<MonthReport|null>(null),[day,setDay]=useState<DayReport|null>(null);
  const[monthBusy,setMonthBusy]=useState(false),[dayBusy,setDayBusy]=useState(false),[exportBusy,setExportBusy]=useState(false);
  const[error,setError]=useState(''),[dayError,setDayError]=useState(''),[exportError,setExportError]=useState('');
  const[account,setAccount]=useState('all'),[status,setStatus]=useState('all'),[unit,setUnit]=useState('all');
  const[category,setCategory]=useState('all'),[brand,setBrand]=useState('all'),[format,setFormat]=useState('all');
  const[search,setSearch]=useState(''),[page,setPage]=useState(1),[onlyMapped,setOnlyMapped]=useState(false);
  const[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const control=new AbortController();setMonthBusy(true);setError('');setReport(null);setDay(null);setDate('');
    fetch(`/api/ola/deep-dive?mode=summary&month=${month}`,{cache:'no-store',signal:control.signal})
      .then(async response=>{const body=await response.json();if(!response.ok)throw new Error(body.error??'Cannot fetch monthly OLA');return body as MonthReport;})
      .then(body=>{setReport(body);const latest=[...body.days].reverse().find(d=>d.accountRuns>0)?.date;
        setDate(latest??body.dates[body.dates.length-1]??'');})
      .catch(e=>{if(!control.signal.aborted)setError(e instanceof Error?e.message:'Monthly data unavailable');})
      .finally(()=>{if(!control.signal.aborted)setMonthBusy(false);});
    return ()=>control.abort();
  },[month,refresh]);
  useEffect(()=>{
    if(!date||!date.startsWith(month))return;
    const control=new AbortController();setDayBusy(true);setDayError('');setDay(null);
    fetch(`/api/ola/deep-dive?mode=day&month=${month}&date=${date}`,{cache:'no-store',signal:control.signal})
      .then(async response=>{const body=await response.json();if(!response.ok)throw new Error(body.error??'Cannot fetch daily SKU observations');return body as DayReport;})
      .then(setDay)
      .catch(e=>{if(!control.signal.aborted)setDayError(e instanceof Error?e.message:'Cannot load daily SKU details');})
      .finally(()=>{if(!control.signal.aborted)setDayBusy(false);});
    return ()=>control.abort();
  },[month,date,refresh]);
  useEffect(()=>{setPage(1);},[date,account,status,unit,category,brand,format,search,onlyMapped]);
  const all=day?.rows??[];
  const options=useMemo(()=>{
    const distinct=(key:'businessUnit'|'category'|'brand'|'format')=>[...new Set(all.map(r=>r[key]).filter(Boolean))].sort();
    return {units:distinct('businessUnit'),categories:distinct('category'),brands:distinct('brand'),formats:distinct('format')};
  },[all]);
  const filtered=useMemo(()=>all.filter(r=>
    (account==='all'||r.account===account) && (status==='all'||r.status===status) &&
    (unit==='all'||r.businessUnit===unit) && (category==='all'||r.category===category) &&
    (brand==='all'||r.brand===brand) && (format==='all'||r.format===format) &&
    (!onlyMapped||r.mapping==='Mapped') &&
    (!search||`${r.sku} ${r.product} ${r.ublCode} ${r.basepack} ${r.branch} ${r.variant}`.toLowerCase().includes(search.toLowerCase()))
  ),[all,account,status,unit,category,brand,format,onlyMapped,search]);
  const metrics=useMemo(()=>{
    const available=filtered.filter(r=>r.status==='Available').length,oos=filtered.filter(r=>r.status==='OOS').length;
    return {available,oos,unknown:filtered.filter(r=>r.status==='Unknown').length,missing:filtered.filter(r=>r.status==='Not observed'||r.status==='No run').length,
      ola:available+oos?100*available/(available+oos):null};
  },[filtered]);
  const pages=Math.max(1,Math.ceil(filtered.length/50)),shown=filtered.slice((Math.min(page,pages)-1)*50,Math.min(page,pages)*50);
  const selected=report?.days.find(d=>d.date===date)??null;
  const exportParams=(scope:'day'|'month',fileType:'csv'|'xlsx',overrideStatus?:string)=>{
    const p=new URLSearchParams({mode:'export',month,scope,file:fileType,account,status:overrideStatus??status,
      businessUnit:unit,category,brand,format,search,onlyMapped:String(onlyMapped)});
    if(scope==='day')p.set('date',date);return p;
  };
  const exportReport=useCallback(async(scope:'day'|'month',fileType:'csv'|'xlsx',overrideStatus?:string)=>{
    setExportBusy(true);setExportError('');
    try{
      const response=await fetch(`/api/ola/deep-dive?${exportParams(scope,fileType,overrideStatus)}`,{cache:'no-store'});
      if(!response.ok){const b=await response.json().catch(()=>({}));throw new Error(b.error||'Export failed');}
      const blob=await response.blob();const link=URL.createObjectURL(blob);
      const a=document.createElement('a');a.href=link;
      const suffix=(overrideStatus??status)==='OOS'?'_OOS':'';
      a.download=`UBL_OLA_Deep_Dive_${scope==='month'?month:date}${suffix}.${fileType}`;
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(link),2000);
    }catch(e){setExportError(e instanceof Error?e.message:'Export failed');}finally{setExportBusy(false);}
  },[month,date,account,status,unit,category,brand,format,search,onlyMapped]);
  const exportPivot=useCallback(async(mode:'pivot-wide'|'pivot-long')=>{
    setExportBusy(true);setExportError('');
    try{
      const response=await fetch(`/api/ola/deep-dive?mode=${mode}&month=${month}`,{cache:'no-store'});
      if(!response.ok){const b=await response.json().catch(()=>({}));throw new Error(b.error||'Pivot report unavailable');}
      const blob=await response.blob(),u=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=u;a.download=`UBL_OLA_${mode==='pivot-wide'?'SKU_Date_Matrix':'Pivot_Raw_Data'}_${month}.${mode==='pivot-wide'?'xlsx':'csv'}`;
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);
    }catch(e){setExportError(e instanceof Error?e.message:'Pivot report export failed');}
    finally{setExportBusy(false)}
  },[month]);
  const exportSummary=()=>{if(!report)return;downloadCsv(`UBL_OLA_Monthly_Day_Coverage_${month}.csv`,
    [['Date','Accounts with scrapes','Available SKU/branch observations','OOS','Unknown','Confirmed OLA (%)',...report.accounts.map(a=>a.name+' OLA (%)')],
      ...report.days.map(d=>[d.date,d.accountRuns,d.available,d.oos,d.unknown,d.ola,...report.accounts.map(a=>d.accounts.find(x=>x.account===a.code)?.ola)]),]);};
  const resetFilters=()=>{setAccount('all');setStatus('all');setUnit('all');setCategory('all');setBrand('all');setFormat('all');setOnlyMapped(false);setSearch('');};
  return <div className="odd-root">
    <header className="odd-top"><div><div className="odd-eyebrow">ONLINE AVAILABILITY / HISTORICAL AUDIT</div><h1>Monthly OLA Deep Dive</h1>
      <p>Every mapped SKU, every day, with observed stock evidence, mapping attributes, and transparent gaps in scraping coverage.</p></div>
      <div className="odd-month-controls"><button className="odd-icon" title="Previous month" onClick={()=>setMonth(m=>shifted(m,-1))}><ChevronLeft size={18}/></button>
        <label><CalendarDays size={16}/><input type="month" value={month} max={today().slice(0,7)} onChange={e=>e.target.value&&setMonth(e.target.value)} /></label>
        <button className="odd-icon" title="Next month" disabled={month>=today().slice(0,7)} onClick={()=>setMonth(m=>shifted(m,1))}><ChevronRight size={18}/></button>
        <button className="odd-button" disabled={monthBusy||dayBusy} onClick={()=>setRefresh(v=>v+1)}><RefreshCw size={15}/> Refresh</button></div>
    </header>
    {error&&<div className="odd-alert">{error}</div>}
    {monthBusy&&<div className="odd-loading">Loading month history…</div>}
    {report&&<>
      <section className="odd-kpis">
        <div><span>Observed dates</span><strong>{report.days.filter(d=>d.accountRuns>0).length}<small> / {report.dates.length}</small></strong><small>Bangladesh calendar days</small></div>
        <div><span>Account scrape snapshots</span><strong>{report.days.reduce((n,d)=>n+d.accountRuns,0).toLocaleString()}</strong><small>Latest successful / partial per account-day</small></div>
        <div><span>Current mapped account/SKU pairs</span><strong>{report.mappedSkuPairs.toLocaleString()}</strong><small>{report.ambiguousSkuPairs} conflicting master mappings</small></div>
        <div><span>PandaMart branches</span><strong>{report.pandaBranches.length}</strong><small>Reference branches detected this month</small></div>
      </section>
      {report.warnings.length>0&&<div className="odd-notes">{report.warnings.map((w,i)=><p key={i}>{w}</p>)}</div>}
      <section className="odd-panel"><div className="odd-section-title"><div><h2>Monthly daily coverage</h2><p>Click any day to inspect its complete mapped SKU evidence. A missing day never becomes 0% OLA.</p></div>
        <button className="odd-button odd-subtle" onClick={exportSummary}><Download size={15}/> Coverage CSV</button></div>
        <div className="odd-day-scroll"><table className="odd-day-table"><thead><tr><th>Date</th><th>Accounts scraped</th><th>Available</th><th>OOS</th><th>Unknown</th><th>Observed SKU OLA</th><th>Review</th></tr></thead>
          <tbody>{report.days.map(d=><tr key={d.date} className={d.date===date?'odd-selected-day':''}>
            <td><button onClick={()=>setDate(d.date)} className="odd-link-day">{dayLabel(d.date)}</button></td>
            <td>{d.accountRuns}/{report.accounts.length}</td><td>{num(d.available)}</td><td>{num(d.oos)}</td><td>{num(d.unknown)}</td>
            <td><span className={`odd-ola-pill ${tone(d.ola)}`}>{pct(d.ola)}</span></td>
            <td><button className="odd-small-link" onClick={()=>setDate(d.date)}>Inspect SKUs</button></td>
          </tr>)}</tbody></table></div>
      </section>
      <section className="odd-panel"><div className="odd-section-title"><div><div className="odd-eyebrow">SKU-LEVEL EVIDENCE</div><h2>{date?dayLabel(date):'Select a day'}</h2>
        <p>Includes mapped SKUs not returned by the selected scrape. PandaMart keeps individual stores separate.</p></div>
        <div className="odd-actions"><label className="odd-date-picker">Review date <select value={date} onChange={e=>setDate(e.target.value)}>{report.dates.map(d=><option key={d} value={d}>{d}</option>)}</select></label>
          <button className="odd-button odd-primary" disabled={!date||dayBusy||exportBusy} onClick={()=>void exportReport('day','xlsx')}><Download size={15}/> Daily Excel</button>
          <button className="odd-button odd-primary" disabled={exportBusy} onClick={()=>void exportPivot('pivot-wide')}><Download size={15}/> SKU × Day Excel</button>
          <button className="odd-button" disabled={exportBusy} onClick={()=>void exportPivot('pivot-long')}><Download size={15}/> Pivot Raw Data CSV</button>
          <button className="odd-button" disabled={exportBusy} onClick={()=>void exportReport('month','csv')}><Download size={15}/> Full month CSV</button>
          <button className="odd-button odd-danger" disabled={exportBusy} onClick={()=>void exportReport('month','csv','OOS')}><Download size={15}/> Monthly OOS only</button></div>
      </div>
      {dayError&&<div className="odd-alert">{dayError}</div>}{exportError&&<div className="odd-alert">{exportError}</div>}
      {dayBusy&&<div className="odd-loading">Loading all SKU and store evidence for {date}…</div>}
      {day&&<>
        {day.warnings.length>0&&<div className="odd-notes">{day.warnings.map((w,i)=><p key={i}>{w}</p>)}</div>}
        <div className="odd-mini-kpis"><div><span>Filtered observed OLA</span><strong>{pct(metrics.ola)}</strong></div>
          <div><span>Available</span><strong className="odd-positive">{num(metrics.available)}</strong></div>
          <div><span>Out of stock</span><strong className="odd-negative">{num(metrics.oos)}</strong></div>
          <div><span>Unknown</span><strong>{num(metrics.unknown)}</strong></div>
          <div><span>Not observed / No run</span><strong>{num(metrics.missing)}</strong></div></div>
        <div className="odd-filter-panel"><div className="odd-filter-head"><strong>Explore every SKU</strong><button onClick={resetFilters}><FilterX size={14}/> Reset filters</button></div>
          <div className="odd-filter-grid"><label>Account<select value={account} onChange={e=>setAccount(e.target.value)}><option value="all">All accounts</option>{report.accounts.map(a=><option key={a.code} value={a.code}>{a.name}</option>)}</select></label>
            <label>Stock status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option>{allStates.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
            <label>Business unit<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="all">All BUs</option>{options.units.map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All categories</option>{options.categories.map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Brand<select value={brand} onChange={e=>setBrand(e.target.value)}><option value="all">All brands</option>{options.brands.map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Format / Product type<select value={format} onChange={e=>setFormat(e.target.value)}><option value="all">All types</option>{options.formats.map(x=><option key={x}>{x}</option>)}</select></label></div>
          <div className="odd-search-row"><label className="odd-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search SKU ID, product, UBL code, basepack, store…"/></label>
            <label className="odd-check"><input type="checkbox" checked={onlyMapped} onChange={e=>setOnlyMapped(e.target.checked)}/> Only clean master mappings</label>
            <span>{filtered.length.toLocaleString()} matching rows</span></div>
        </div>
        <div className="odd-table-scroll"><table className="odd-evidence-table"><thead><tr><th>Account / branch</th><th>SKU / product</th><th>Basepack</th><th>BU / category</th><th>Brand / format</th><th>SKU availability</th><th>Basepack</th><th>Price / stock</th><th>Mapping / evidence</th></tr></thead>
          <tbody>{shown.map((r,i)=><tr key={`${r.date}|${r.account}|${r.branch}|${r.sku}|${i}`}>
            <td><strong>{report.accounts.find(a=>a.code===r.account)?.name??r.account}</strong><small>{r.branch==='All'?'Network':r.branch}</small></td>
            <td><strong className="odd-product">{r.product}</strong><small>SKU: {r.sku}</small>{r.ublCode&&<small>UBL: {r.ublCode}</small>}</td>
            <td><span>{r.basepack||'—'}</span><small>{r.basepackId?`${r.basepackId.slice(0,8)}…`:''}</small></td>
            <td><span>{r.businessUnit||'—'}</span><small>{r.category||'—'}</small><small>{r.subCategory}</small></td>
            <td><span>{r.brand||'—'}</span><small>{r.format||'—'}{r.variant?` · ${r.variant}`:''}</small></td>
            <td><span className={`odd-status ${r.status==='Available'?'is':r.status==='OOS'?'oos':r.status==='Unknown'?'unknown':'missing'}`}>{r.status}</span></td>
            <td><span className={`odd-status ${r.basepackStatus==='Available'?'is':r.basepackStatus==='OOS'?'oos':r.basepackStatus==='Unknown'?'unknown':'missing'}`}>{r.basepackStatus??'—'}</span></td>
            <td><span>{r.price!==null?`৳${num(r.price)}`:'—'}</span><small>Qty: {num(r.stockQty)}</small></td>
            <td><span>{r.mapping}</span><small>{r.observedAt?new Date(r.observedAt).toLocaleString('en-GB',{timeZone:'Asia/Dhaka',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'No timestamp'}</small>
              {safeUrl(r.productUrl)&&<a href={safeUrl(r.productUrl)!} target="_blank" rel="noopener noreferrer"><ExternalLink size={12}/> View item</a>}</td>
          </tr>)}</tbody></table>
          {!shown.length&&<div className="odd-empty">No products match these filters for {date}. Try clearing filters or choosing another date.</div>}
        </div>
        <div className="odd-pager"><span>Page {Math.min(page,pages)} of {pages} · {num(filtered.length)} rows</span>
          <div><button disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Previous</button><button disabled={page>=pages} onClick={()=>setPage(p=>Math.min(pages,p+1))}>Next</button></div></div>
        <details className="odd-accounts"><summary><Database size={15}/> Account scrape coverage for {date}</summary>
          <div className="odd-day-scroll"><table className="odd-day-table"><thead><tr><th>Account</th><th>Run</th><th>Branch coverage</th><th>Available</th><th>OOS</th><th>Unknown</th><th>OLA</th></tr></thead><tbody>{selected?.accounts.map(a=><tr key={a.account}><td>{report.accounts.find(x=>x.code===a.account)?.name??a.account}</td><td>{a.runStatus??'No run'}</td><td>{num(a.branches)}</td><td>{num(a.available)}</td><td>{num(a.oos)}</td><td>{num(a.unknown)}</td><td>{pct(a.ola)}</td></tr>)}</tbody></table></div>
        </details>
      </>}
      </section>
      <footer className="odd-foot">The new SKU × Day Excel replicates the layout of the uploaded “Account SKU List” tab. Dates are columns; 1=available, 0=OOS, blank=unknown/missing. The Pivot Raw Data CSV has one row per SKU per date for fully flexible PivotTables. {report.methodology} <strong>Format</strong> follows the master <code>product_type</code> field; packaging details are in the basepack description. Exported rows are based on current mappings, which may differ from mappings at a historical date. Missing or never-scraped data is not OOS. Monthly CSV can be large and requires the API to complete all dates successfully.</footer>
    </>}
  </div>;
}

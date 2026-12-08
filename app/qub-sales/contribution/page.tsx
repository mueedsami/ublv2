'use client';
import Link from 'next/link';
import {useCallback,useEffect,useMemo,useState,type ChangeEvent} from 'react';
import {ArrowLeft,BarChart3,Download,RefreshCcw,Upload,CheckCircle2,AlertCircle,Search,Save,X} from 'lucide-react';
import '../qub-sales.css';
import './contribution.css';
import YtdContribution from './YtdContribution';
import './ytd.css';

type Dimension='business_unit'|'category'|'brand'|'format';
type Segment={name:string;netSales:number;grossSales:number;discounts:number;units:number;productKeys:number;productOrderTouches:number;netSharePct:number;unitSharePct:number};
type Product={product_key:string;source_sku?:string;product_name:string;vendor?:string;units:number;net_sales:number;gross_sales:number;business_unit:string;category:string;brand:string;format:string;matched_ubl_code:string;
 mapping_status:'Mapped'|'Partially mapped'|'Unmapped';mapping_method:string;manual_ubl_code:string;manual_business_unit:string;manual_category:string;manual_brand:string;manual_format:string};
type Data={months:string[];month:string;day:string;totals:{netSales:number;grossSales:number;discounts:number;units:number;products:number}|null;
 coverage:{fullyMappedProducts:number;fullyMappedNetPct:number;unmappedProducts:number;unmappedNet:number}|null;
 groups:Record<Dimension,Segment[]>;detail:Product[];totalRows:number;page:number;pageSize:number;
 master:{id:string;ubl_code:string;name:string;brand:string;category:string;business_unit:string}[];methodology:string;notice?:string};
type Mapping={product_key:string;ubl_code:string;business_unit:string;category:string;brand:string;format:string};
const emptyMap:Mapping={product_key:'',ubl_code:'',business_unit:'',category:'',brand:'',format:''};
const names:Record<Dimension,string>={business_unit:'Business Unit',category:'Category',brand:'Brand',format:'Format'};
const units=(v:number|undefined)=>Number(v||0).toLocaleString('en-BD',{maximumFractionDigits:1});
const money=(v:number|undefined)=>`৳${Number(v||0).toLocaleString('en-BD',{maximumFractionDigits:0})}`;
const pct=(v:number|undefined)=>`${Number(v||0).toFixed(1)}%`;
const monthName=(v:string)=>v==='all'?'All imported months':v?new Date(`${v}-01T12:00:00Z`).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'}):'—';
function parseCsv(text:string):string[][]{
 const rows:string[][]=[];let row:string[]=[],value='',quoted=false;
 const input=text.replace(/^\uFEFF/,'');
 for(let i=0;i<input.length;i++){
  const c=input[i];
  if(quoted){if(c==='"'&&input[i+1]==='"'){value+='"';i++;}else if(c==='"')quoted=false;else value+=c;}
  else if(c==='"')quoted=true;
  else if(c===','){row.push(value);value='';}
  else if(c==='\n'){row.push(value.replace(/\r$/,''));rows.push(row);row=[];value='';}
  else value+=c;
 }
 if(quoted)throw new Error('CSV ends with an unmatched quote');
 if(value!==''||row.length){row.push(value.replace(/\r$/,''));rows.push(row);}
 return rows;
}

function LegacyContribution(){
 const [data,setData]=useState<Data|null>(null),[month,setMonth]=useState(''),[day,setDay]=useState('');
 const [dimension,setDimension]=useState<Dimension>('business_unit'),[segment,setSegment]=useState('');
 const [page,setPage]=useState(1),[search,setSearch]=useState(''),[appliedSearch,setAppliedSearch]=useState('');
 const [unmapped,setUnmapped]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [editor,setEditor]=useState<Mapping|null>(null),[saving,setSaving]=useState(false);
 const params=useMemo(()=>new URLSearchParams({...month?{month}:{},...day?{day}:{},...appliedSearch?{search:appliedSearch}:{},
  ...unmapped?{unmapped:'true'}:{},...segment?{dimension,segment}:{},page:String(page)}),[month,day,appliedSearch,unmapped,dimension,segment,page]);
 const load=useCallback(async()=>{
  setBusy(true);setError('');
  try{
   const response=await fetch(`/api/qub-sales/contribution?${params}`,{cache:'no-store'});
   const json=await response.json();if(!response.ok)throw Error(json.error||'Unable to load sales contribution');
   setData(json);
   if(!month&&json.month)setMonth(json.month);
  }catch(e){setError(e instanceof Error?e.message:'Could not load contribution report');}
  finally{setBusy(false);}
 },[params,month]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{const listener=()=>void load();window.addEventListener('qub-import-complete',listener);return()=>window.removeEventListener('qub-import-complete',listener);},[load]);
 const title=segment?`${names[dimension]}: ${segment}`:names[dimension];
 const sortedGroups=data?.groups[dimension]||[];
 const paramsForExport=(view:'summary'|'detail'|'mapping')=>{
  const p=new URLSearchParams({month:month||data?.month||'',format:'csv',view});if(day)p.set('day',day);
  window.location.assign(`/api/qub-sales/contribution?${p}`);
 };
 function edit(row:Product){setMessage('');setError('');setEditor({product_key:row.product_key,ubl_code:row.manual_ubl_code,
  business_unit:row.manual_business_unit,category:row.manual_category,brand:row.manual_brand,format:row.manual_format});}
 const save=async(rows:Mapping[],mode='upsert')=>{
  setSaving(true);setError('');setMessage('');
  try{
   const r=await fetch('/api/qub-sales/contribution',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mappings:rows,mode})});
   const json=await r.json();if(!r.ok)throw Error(json.error||'Unable to update mapping');
   setMessage(mode==='clear'?'Mapping removed':`${json.saved} mapping${json.saved===1?'':'s'} saved. Contributions recalculated.`);
   setEditor(null);await load();
  }catch(e){setError(e instanceof Error?e.message:'Mapping update failed');}
  finally{setSaving(false);}
 };
 const importCsv=async(e:ChangeEvent<HTMLInputElement>)=>{
  const file=e.target.files?.[0];e.target.value='';if(!file)return;
  try{
   if(file.size>1_000_000)throw Error('Use a mapping CSV smaller than 1 MB');
   const rows=parseCsv(await file.text());
   if(rows.length<2)throw Error('No mapping rows found');
   const hdr=rows[0].map(x=>x.trim().toLowerCase());const idx=(s:string)=>hdr.indexOf(s.toLowerCase());
   const need=['product_key','manual_ubl_code','manual_bu','manual_category','manual_brand','manual_format'];
   for(const h of need)if(idx(h)<0)throw Error(`Missing column ${h}. Download the Mapping Review CSV first.`);
   const values=rows.slice(1).filter(r=>r.some(x=>x.trim())).map(r=>({product_key:r[idx('product_key')]?.trim()||'',
    ubl_code:r[idx('manual_ubl_code')]?.trim()||'',business_unit:r[idx('manual_bu')]?.trim()||'',
    category:r[idx('manual_category')]?.trim()||'',brand:r[idx('manual_brand')]?.trim()||'',format:r[idx('manual_format')]?.trim()||''}))
    .filter(r=>r.ubl_code||r.business_unit||r.category||r.brand||r.format);
   if(!values.length)throw Error('Fill manual_ubl_code or manual BU/category/brand/format in at least one row.');
   if(values.length>3000)throw Error('Maximum 3,000 mappings per CSV');
   await save(values);
  }catch(err){setError(err instanceof Error?err.message:'Unable to read mapping CSV');}
 };
 return <div className="qub-page contribution-page">
  <header className="qub-head"><div><span className="qub-eyebrow">UBL · SALES INTELLIGENCE</span><h1>Sales Contribution & Distribution</h1>
   <p>Business unit, category, brand and format contribution from actual SKU-level sales.</p></div>
   <div className="qub-head-actions"><Link href="/qub-sales/contribution/growth" className="qub-btn"><BarChart3 size={15}/> Monthly Growth (MoM / YoY)</Link><Link href="/qub-sales" className="qub-btn"><ArrowLeft size={15}/> Sales & Customers</Link><button className="qub-btn" onClick={()=>void load()} disabled={busy}><RefreshCcw size={15}/> Refresh</button></div></header>
  {error&&<div className="qub-alert" role="alert"><AlertCircle size={16}/> {error}</div>}
  {message&&<div className="contribution-success" role="status"><CheckCircle2 size={16}/> {message}</div>}
  <div className="qub-filterbar"><label>Reporting period<select value={month||data?.month||''} onChange={e=>{setMonth(e.target.value);setDay('');setSegment('');setPage(1)}}>
   {(data?.months||[]).length>0&&<option value="all">All imported months</option>}
   {(data?.months||[]).map(m=><option key={m} value={m}>{monthName(m)}</option>)}</select></label>
   <label>Specific date<input type="date" value={day} disabled={month==='all'||!month} min={month&&month!=='all'?`${month}-01`:undefined}
    max={month&&month!=='all'?`${month}-${new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate()}`:undefined}
    onChange={e=>{setDay(e.target.value);setSegment('');setPage(1)}}/></label>
   <button className="qub-btn" disabled={!data?.totals} onClick={()=>paramsForExport('summary')}><Download size={15}/> Contribution CSV</button>
   <button className="qub-btn" disabled={!data?.totals} onClick={()=>paramsForExport('detail')}><Download size={15}/> Pivot-ready SKU CSV</button>
  </div>
  {data?.totals?<>
   <div className="qub-kpis"><article><BarChart3/><span>Actual Sale Amount</span><strong>{money(data.totals.netSales)}</strong></article>
    <article><BarChart3/><span>Units sold</span><strong>{units(data.totals.units)}</strong></article>
    <article><BarChart3/><span>Product keys</span><strong>{units(data.totals.products)}</strong></article>
    <article><BarChart3/><span>BU / Category / Brand mapped share</span><strong>{pct(data.coverage?.fullyMappedNetPct)}</strong></article></div>
   <section className="qub-card"><div className="qub-sectionhead"><div><h2>Sales distribution · {monthName(month||data.month)}{day?` · ${day}`:''}</h2>
    <p>Share of total merchandise value or units. Only mapped products are displayed. Shares use all imported sales or units.</p></div></div>
    <div className="contribution-tabs">{(Object.keys(names) as Dimension[]).map(d=><button key={d} type="button" className={`contribution-tab ${d===dimension?'active':''}`} onClick={()=>{setDimension(d);setSegment('');setPage(1)}}>{names[d]}</button>)}</div>
    <div className="contribution-layout">
     <div className="contribution-bars">{sortedGroups.map(g=><button type="button" key={g.name} onClick={()=>{setSegment(v=>v===g.name?'':g.name);setPage(1)}}
       className={`contribution-bar ${segment===g.name?'selected':''}`} title={`Show ${g.name} products`}>
       <span className="contribution-barhead"><b>{g.name}</b><strong>{pct(g.netSharePct)} · {money(g.netSales)}</strong></span>
       <span className="contribution-track"><span style={{width:`${Math.min(100,Math.max(0,g.netSharePct))}%`}}/></span></button>)}
      {!sortedGroups.length&&<p className="qub-note">No contribution data for this period.</p>}</div>
     <div className="contribution-breakdown qub-table-scroll"><table><thead><tr><th>{names[dimension]}</th><th>Actual sales</th><th>Sales share</th><th>Units</th><th>Unit share</th><th>Products</th></tr></thead><tbody>
       {sortedGroups.map(g=><tr key={g.name} onClick={()=>{setSegment(v=>v===g.name?'':g.name);setPage(1)}} className={segment===g.name?'qub-highlight':''}>
        <td><strong>{g.name}</strong></td><td>{money(g.netSales)}</td><td>{pct(g.netSharePct)}</td><td>{units(g.units)}</td><td>{pct(g.unitSharePct)}</td><td>{units(g.productKeys)}</td></tr>)}
      </tbody></table></div>
    </div><p className="qub-note contribution-footnote">Click a segment to inspect its products. Unmapped products and bundle reviews are hidden from the distribution; overall shares retain their sales in the denominator.</p>
   </section>
   <section className="qub-card"><div className="qub-sectionhead"><div><h2>SKU-level deep dive {segment?`· ${title}`:''}</h2><p>Mapped products are shown by default. Use mapping review to inspect excluded products and correct classifications.</p></div>
    <div className="qub-head-actions"><button className="qub-btn" onClick={()=>{setUnmapped(v=>!v);setSegment('');setPage(1)}} aria-pressed={unmapped}>{unmapped?'Return to mapped SKUs':'Review mapping gaps'}</button>
     {segment&&<button className="qub-btn" onClick={()=>{setSegment('');setPage(1)}}><X size={14}/> Clear segment</button>}</div></div>
    <form className="contribution-search" onSubmit={e=>{e.preventDefault();setAppliedSearch(search);setPage(1)}}><Search size={15}/><input placeholder="Find product or SKU" value={search} onChange={e=>setSearch(e.target.value)}/><button type="submit">Search</button></form>
    <div className="qub-table-scroll"><table><thead><tr><th>Product / retailer SKU</th><th>BU</th><th>Category</th><th>Brand</th><th>Units</th><th>Actual sales</th><th>Mapping</th><th>Correction</th></tr></thead>
     <tbody>{(data.detail||[]).map(r=><tr key={r.product_key}><td><strong>{r.product_name}</strong><small>{r.source_sku||r.product_key}</small></td>
      <td>{r.business_unit}</td><td>{r.category}</td><td>{r.brand}</td><td>{units(r.units)}</td><td>{money(r.net_sales)}</td>
      <td><small>{r.mapping_status} · {r.mapping_method}</small></td><td><button className="qub-btn" type="button" onClick={()=>edit(r)}>Map</button></td></tr>)}
      {!data.detail.length&&<tr><td colSpan={8} className="qub-empty">No products match these filters.</td></tr>}</tbody></table></div>
     <div className="qub-pagination"><span>{units(data.totalRows)} SKU-period records · Page {page} / {Math.max(1,Math.ceil(data.totalRows/data.pageSize))}</span>
      <button className="qub-btn" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><button className="qub-btn" disabled={page>=Math.ceil(data.totalRows/data.pageSize)} onClick={()=>setPage(p=>p+1)}>Next</button></div>
   </section>
   <section className="qub-card"><div className="qub-sectionhead"><div><h2>Product classification management</h2>
     <p>{units(data.coverage?.unmappedProducts)} products are not fully mapped to BU, category and brand. You can assign a verified UBL code or provide classifications manually.</p></div></div>
    <div className="contribution-mapping-actions"><button className="qub-btn" onClick={()=>paramsForExport('mapping')}><Download size={15}/> Download mapping review CSV</button>
     <label className="qub-btn contribution-file"><Upload size={15}/> Import reviewed CSV <input type="file" accept=".csv,text/csv" onChange={e=>void importCsv(e)} disabled={saving}/></label></div>
    <p className="qub-note contribution-footnote">Edit only the <b>manual_ubl_code, manual_BU, manual_category, manual_brand, manual_format</b> columns in the CSV. Leave blank for automatic exact matching. A UBL code must exist in your master data.</p>
    {editor&&<div className="contribution-editor"><div className="qub-sectionhead"><div><h3>Review product mapping</h3><p>{editor.product_key}</p></div><button className="qub-btn" type="button" onClick={()=>setEditor(null)}><X size={14}/> Close</button></div>
     <div className="contribution-editorgrid"><label>UBL code<input list="qub-master-codes" value={editor.ubl_code} onChange={e=>setEditor({...editor,ubl_code:e.target.value})} placeholder="e.g. 65432003"/></label>
     <label>Business Unit<input value={editor.business_unit} onChange={e=>setEditor({...editor,business_unit:e.target.value})} placeholder="From UBL master"/></label>
     <label>Category<input value={editor.category} onChange={e=>setEditor({...editor,category:e.target.value})}/></label>
     <label>Brand<input value={editor.brand} onChange={e=>setEditor({...editor,brand:e.target.value})}/></label>
     <label>Format (optional)<input value={editor.format} onChange={e=>setEditor({...editor,format:e.target.value})}/></label></div>
     <datalist id="qub-master-codes">{(data.master||[]).map(p=><option key={p.id} value={p.ubl_code||''}>{p.name}</option>)}</datalist>
     <div className="qub-head-actions"><button className="qub-btn contribution-primary" type="button" disabled={saving} onClick={()=>void save([editor])}><Save size={15}/> Save mapping</button>
      <button className="qub-btn" type="button" disabled={saving} onClick={()=>void save([{...emptyMap,product_key:editor.product_key}], 'clear')}>Clear manual mapping</button></div></div>}
   </section>
   <p className="qub-disclaimer">{data.methodology}</p>
  </>:<section className="qub-card"><h2>{data?.notice||'Loading contribution report…'}</h2><p>After the Profit workbook is published, this module will analyze the same records automatically. Product mapping can then be reviewed here.</p></section>}
 </div>;
}
// QUB_PROFIT_REPORTING_V1

export default function SalesContribution(){
 const [view,setView]=useState<'ytd'|'legacy'>('ytd');
 return <><div className="qub-page ytd-switch"><div className="contribution-tabs" aria-label="Contribution report view"><button type="button" className={`contribution-tab ${view==='ytd'?'active':''}`} aria-pressed={view==='ytd'} onClick={()=>setView('ytd')}>Year-to-date contribution</button><button type="button" className={`contribution-tab ${view==='legacy'?'active':''}`} aria-pressed={view==='legacy'} onClick={()=>setView('legacy')}>Monthly / daily &amp; mapping</button></div></div>{view==='ytd'?<YtdContribution/>:<LegacyContribution/>}</>;
}

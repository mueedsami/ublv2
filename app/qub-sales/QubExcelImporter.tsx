'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {FileUp,RefreshCw} from 'lucide-react';

type Job={
 id:string;original_filename:string;size_bytes:number;import_mode:'incremental'|'full';status:string;profit_batch_id?:string|null;profit_confirmed?:boolean;
 progress:string;source_orders:number|null;archive_orders:number|null;archive_lines:number|null;
 error_message:string|null;created_at:string;started_at:string|null;finished_at:string|null;
};
const size=(n:number)=>(n/1024/1024).toFixed(1)+' MB';
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function uploadFile(file:File,session:{partBytes:number;uploads:{index:number;url:string}[]},progress:(percent:number)=>void){
 if(!session.uploads.length||session.partBytes!==6*1024*1024)throw new Error('Unexpected private upload instructions');
 for(let i=0;i<session.uploads.length;i++){
  const part=session.uploads[i];
  if(part.index!==i)throw new Error('Upload parts are out of order');
  const chunk=file.slice(i*session.partBytes,Math.min((i+1)*session.partBytes,file.size),'application/octet-stream');
  for(let attempt=0;attempt<4;attempt++){
   try{
    const r=await fetch(part.url,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:chunk});
    if(!r.ok)throw new Error(`Part ${i+1} failed (${r.status})`);
    break;
   }catch(e){if(attempt===3)throw e;await sleep((attempt+1)*750);}
  }
  progress(Math.round((i+1)/session.uploads.length*100));
 }
}

export default function QubExcelImporter(){
 const [file,setFile]=useState<File|null>(null);
 const [confirmed,setConfirmed]=useState(false);
 const [mode,setMode]=useState<'incremental'|'full'>('incremental');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const [jobs,setJobs]=useState<Job[]>([]),[initialized,setInitialized]=useState<boolean|null>(null);
 const autoStarted=useRef(new Set<string>()),previous=useRef(new Map<string,string>());
 const wasInitialized=useRef<boolean|null>(null);
 const trigger=useCallback(async (id:string)=>{
  if(autoStarted.current.has(id))return;
  autoStarted.current.add(id);
  setMessage('Processing the Excel and updating sales reports. You can follow the progress below.');
  try{
   const r=await fetch('/api/qub-sales/import/process',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});
   const data=await r.json() as {error?:string;status?:string;started?:boolean};
   if(r.status===409){autoStarted.current.delete(id);return;}
   if(!r.ok)throw new Error(data.error||'Could not process Excel');
   if(data.status==='completed'||data.status==='duplicate'){
     setMessage(data.status==='duplicate'?'This Excel was already imported; no changes needed.':'Import complete. Actual sales and customer reports are updated.');
     window.dispatchEvent(new Event('qub-import-complete'));
   }
  }catch(e){setError(e instanceof Error?e.message:'Unable to process the file');}
  finally{
   try{
    const r=await fetch('/api/qub-sales/import',{cache:'no-store'});
    if(r.ok){const d=await r.json() as {jobs?:Job[]};setJobs(d.jobs||[]);}
   }catch{}
  }
 },[]);
 const refresh=useCallback(async()=>{
  try{
   const r=await fetch('/api/qub-sales/import',{cache:'no-store'});
   const d=await r.json() as {jobs?:Job[];initialized?:boolean;error?:string};
   if(!r.ok)throw new Error(d.error||'Unable to check sales imports');
   if(typeof d.initialized==='boolean')setInitialized(d.initialized);
   const list=d.jobs||[];
   if(list.some(j=>j.status==='completed'&&previous.current.has(j.id)&&previous.current.get(j.id)!=='completed')){
      window.dispatchEvent(new Event('qub-import-complete'));
   }
   previous.current=new Map(list.map(j=>[j.id,j.status]));
   setJobs(list);
   const queued=list.find(j=>j.status==='queued') || list.find(j=>j.status==='processing'&&!!j.started_at&&Date.now()-new Date(j.started_at).getTime()>36*60*1000);
   if(queued)void trigger(queued.id); // also rescues interrupted and earlier queued workbooks
  }catch(e){setError(e instanceof Error?e.message:'Unable to refresh import history');}
 },[trigger]);
 useEffect(()=>{void refresh();const timer=window.setInterval(()=>void refresh(),7000);return()=>window.clearInterval(timer);},[refresh]);
 useEffect(()=>{
  if(initialized===null)return;
  if(wasInitialized.current===null)setMode(initialized?'incremental':'full');
  if(wasInitialized.current===false&&initialized)setMode('incremental');
  wasInitialized.current=initialized;
 },[initialized]);
 const active=jobs.find(j=>j.status==='queued'||j.status==='processing');
 async function submit(){
  if(!file||!confirmed||busy||active)return;
  setError('');setMessage('Preparing the Excel upload…');setBusy(true);
  try{
   if(!/\.xlsx$/i.test(file.name))throw new Error('Choose a Shopify sales Excel file (.xlsx).');
   if(file.size>150*1024*1024)throw new Error('The Excel file exceeds 150 MB');
   const r=await fetch('/api/qub-sales/import',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({action:'start',filename:file.name,bytes:file.size,mode,confirmCumulative:confirmed})});
   const started=await r.json();if(!r.ok)throw new Error(started.error||'Cannot start upload');
   setMessage(`Uploading ${size(file.size)}…`);
   await uploadFile(file,started,percent=>setMessage(`Uploading Excel: ${percent}%`));
   const completed=await fetch('/api/qub-sales/import',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'complete',id:started.id})});
   const enqueued=await completed.json();
   if(!completed.ok)throw new Error(enqueued.error||'Upload was not completed');
   setFile(null);setConfirmed(false);
   const input=document.getElementById('qub-excel-file') as HTMLInputElement|null;if(input)input.value='';
   setMessage('Excel received. Processing automatically…');
   void trigger(started.id);
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Upload failed');setMessage('');}
  finally{setBusy(false);}
 }
 return <section className="qub-import-card" aria-labelledby="qub-import-title">
  <div className="qub-sectionhead"><div><h2 id="qub-import-title">Upload Ushop Sales Workbook</h2><p>One Excel containing Raw YYYY and Profit YYYY (or Profit YY) sheets. Actual Sale Amount and customer intelligence publish together after validation.</p></div><button type="button" className="qub-btn" onClick={()=>void refresh()}><RefreshCw size={15}/> Refresh status</button></div>
  <div className="qub-import-grid">
   <label>Sales Excel file<input id="qub-excel-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={e=>{setFile(e.target.files?.[0]||null);setConfirmed(false);}} disabled={busy||!!active}/></label>
   <button type="button" className="qub-btn" onClick={()=>void submit()} disabled={!file||!confirmed||busy||!!active||initialized===null} style={{minHeight:39}}><FileUp size={16}/>{busy?'Uploading…':active?'Processing…':'Upload & Process'}</button>
  </div>
  <label className="qub-import-note" style={{display:'flex',gap:8,alignItems:'flex-start'}}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy||!!active}/><span>I confirm both Raw and Profit sheets contain the complete month-to-date data for every included month. This is not a new-days-only export.</span></label>
  {initialized===false&&<p className="qub-import-note"><strong>First upload:</strong> use the historical Raw and Profit Excel (all years) to establish customer history. Later uploads can contain full cumulative data for just the new or updated month(s).</p>}
  {initialized===true&&<details className="qub-import-advanced"><summary>Advanced upload options</summary><label>Upload mode<select value={mode} onChange={e=>setMode(e.target.value as 'full'|'incremental')} disabled={busy||!!active}><option value="incremental">Merge new or overlapping orders (recommended)</option></select></label></details>}
  {message&&<div className="qub-import-message" role="status">{message}</div>}
  {error&&<div className="qub-import-message qub-import-error" role="alert">{error}</div>}
  {!!jobs.length&&<div className="qub-table-scroll"><table className="qub-import-jobs"><thead><tr><th>Uploaded</th><th>File</th><th>Status</th><th>Progress</th></tr></thead><tbody>{jobs.map(j=><tr key={j.id}><td>{new Date(j.created_at).toLocaleString('en-BD',{timeZone:'Asia/Dhaka',dateStyle:'short',timeStyle:'short'})}</td><td>{j.original_filename}<small>{size(j.size_bytes)}</small></td><td><span className={`qub-job-status ${j.status}`}>{j.status}</span>{j.status==='completed'&&<small>{j.profit_batch_id?'Raw + Profit':'Previous Raw-only import'}</small>}</td><td>{j.error_message||j.progress} {j.status==='failed'&&j.profit_confirmed&&<button type="button" className="qub-btn" onClick={()=>{autoStarted.current.delete(j.id);void trigger(j.id)}}>Retry</button>}</td></tr>)}</tbody></table></div>}
 </section>;
}
// QUB_COMBINED_UPLOADER_V1

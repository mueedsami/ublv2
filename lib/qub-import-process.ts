/** One-click server-side importer. Uses the existing Supabase service key and
 * Python STANDARD LIBRARY; no separate worker, PostgreSQL URI, or recurring CLI.
 * For local/self-hosted Node runtime: processing is invoked by the website.
 * Vercel functions may not provide Python or enough execution time for huge workbooks.
 */
import {createHash,createHmac,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {access,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {createGunzip,createGzip} from 'node:zlib';
import {getSupabaseAdmin} from '@/lib/supabase-admin';

export const QUB_BUCKET = 'qub-sales-private';
const PART_BYTES = 6*1024*1024;
const TABLES = ['qub_sales_monthly','qub_sales_daily','qub_sales_monthly_sku','qub_sales_daily_sku','qub_sales_order_facts'] as const;
const SOURCE_MAPS:Record<string,Record<string,string>>={
  qub_sales_monthly: {
   'Month':'month','Orders':'orders','Units Sold':'units','Distinct Product Keys':'distinct_products',
   'Merchandise Gross BDT':'gross_merchandise','Line Discounts BDT':'line_discounts',
   'Merchandise Net BDT':'net_line_value','Order Total BDT':'order_total','New Customers':'new_customers',
   'Returning Customers':'returning_customers','Identifiable Customers':'identifiable_customers',
   'Retained From Prior Month':'retained_previous_month','Reactivated Customers':'reactivated_customers',
   'New Customer Orders':'new_customer_orders','Returning Customer Orders':'returning_customer_orders',
   'Unresolved Customer Orders':'unresolved_customer_orders','Corporate Tagged Orders':'corporate_tagged_orders',
   'Corporate Identifiable Customers':'corporate_identifiable_customers',
   'Corporate New Customers':'corporate_new_customers','Corporate Returning Customers':'corporate_returning_customers',
   'Corporate Unresolved Orders':'corporate_unresolved_orders','Company Indicated Orders':'company_indicated_orders',
   'Wholesale Promotion Orders':'wholesale_promotion_orders','Unclassified Orders':'unclassified_orders',
   'regular_orders':'regular_orders','ubl_orders':'ubl_orders',
   'corporate_orders':'corporate_orders','review_orders':'review_orders',
   'no_discount_orders':'no_discount_orders','discounted_orders':'discounted_orders',
   'couponed_orders':'couponed_orders','coupon_discounted_orders':'coupon_discounted_orders',
   'discount_recorded_orders':'discount_recorded_orders'
  },
  qub_sales_daily: {
   'date':'sale_date','orders':'orders','units':'units','products':'distinct_products',
   'gross_sales':'gross_merchandise','discounts':'line_discounts','net_sales':'net_line_value',
   'new_customers_first_seen':'new_customers','returning_customers':'returning_customers',
   'unresolved_customer_orders':'unresolved_customer_orders','corporate_tagged_orders':'corporate_tagged_orders',
   'regular_orders':'regular_orders','ubl_orders':'ubl_orders','corporate_orders':'corporate_orders',
   'review_orders':'review_orders','no_discount_orders':'no_discount_orders',
   'discounted_orders':'discounted_orders','couponed_orders':'couponed_orders',
   'coupon_discounted_orders':'coupon_discounted_orders','discount_recorded_orders':'discount_recorded_orders'
  },
  qub_sales_monthly_sku: {
   'month':'month','product_key':'product_key','source_sku':'source_sku','product_name':'product_name',
   'vendor':'vendor','order_lines':'order_lines','orders':'orders','units':'units',
   'gross_sales':'gross_sales','discounts':'discounts','net_sales':'net_sales'
  },
  qub_sales_daily_sku: {
   'date':'sale_date','month':'month','product_key':'product_key','source_sku':'source_sku',
   'product_name':'product_name','vendor':'vendor','order_lines':'order_lines','orders':'orders',
   'units':'units','gross_sales':'gross_sales','discounts':'discounts','net_sales':'net_sales'
  },
  qub_sales_order_facts: {
   'order_id':'order_id','sale_date':'sale_date','month':'month',
   'customer_key':'customer_key','customer_lifecycle':'customer_lifecycle',
   'customer_type':'customer_type','customer_type_basis':'customer_type_basis',
   'pricing_type':'pricing_type','coupon_applied':'coupon_applied',
   'discount_recorded':'discount_recorded','company_indicator':'company_indicator',
   'order_discount':'order_discount','line_discounts':'line_discounts',
   'units':'units','net_line_value':'net_line_value','order_total':'order_total','source':'source'
  }
};
const CSV_FILES:Record<string,string>={
 qub_sales_monthly:'Qub_Monthly_Sales.csv',qub_sales_daily:'Qub_Daily_Sales.csv',
 qub_sales_monthly_sku:'Qub_Monthly_SKU_Sales_Pivot.csv',
 qub_sales_daily_sku:'Qub_Daily_SKU_Sales_Pivot_Raw.csv',
 qub_sales_order_facts:'Qub_Order_Customer_Pivot.csv'
};
const TEXT_COLS = new Set(['month','sale_date','product_key','source_sku','product_name','vendor','order_id','customer_key','customer_lifecycle','customer_type','customer_type_basis','pricing_type','source']);

export type QubJob={id:string;storage_path:string;size_bytes:number;part_count:number;import_mode:string;status:string};

function safeError(error:unknown){return String(error instanceof Error?error.message:error).slice(0,450);}

export async function reportProgress(jobId:string, progress:string){
 const db=getSupabaseAdmin();
 const {error}=await db.from('qub_sales_import_jobs').update({progress}).eq('id',jobId);
 if(error)throw error;
}

function hmacSecret(){
 const value=process.env.QUB_CUSTOMER_HMAC_SECRET || process.env.SUPABASE_SECRET_KEY;
 if(!value || value.length<32)throw new Error('Server Supabase secret is missing or too short for privacy-protected customer matching.');
 return createHmac('sha256',value).update('qub-customer-identity-v1').digest('hex');
}

function pythonCandidates(){
 const list = process.env.QUB_PYTHON_BINARY ? [process.env.QUB_PYTHON_BINARY] :
  process.platform==='win32'?['python','py']:['python3','python'];
 return list;
}

async function runPython(script:string, env:NodeJS.ProcessEnv, args:string[]=[], limitMinutes=20){
 let missingBinary:unknown;
 for (const binary of pythonCandidates()) {
  try {
   await new Promise<void>((resolve,reject)=>{
    const cp=spawn(binary,[script,...args],{env,cwd:process.cwd(),stdio:['ignore','pipe','pipe'],windowsHide:true});
    let tail='';let settled=false;
    const append=(v:string)=>{tail=(tail+v).slice(-3500)};
    cp.stdout.on('data',(part:Buffer)=>append(part.toString()));
    cp.stderr.on('data',(part:Buffer)=>append(part.toString()));
    const clock=setTimeout(()=>{cp.kill();if(!settled){settled=true;reject(new Error(`Excel processing limit exceeded: ${path.basename(script)}`));}},limitMinutes*60*1000);
    cp.once('error',err=>{clearTimeout(clock);if(!settled){settled=true;reject(err);}});
    cp.once('exit',(code,signal)=>{clearTimeout(clock);if(settled)return;settled=true;
      if(code===0)resolve();else reject(new Error(`${path.basename(script)} failed (${code??signal}): ${tail.slice(-650)}`));
    });
   });
   return;
  }catch(error){
   if(error && typeof error==='object'&&'code' in error&&(error as {code?:string}).code==='ENOENT'){
      missingBinary=error;continue;
   }
   throw error;
  }
 }
 throw new Error(`Python 3 not found on the website server (${String(missingBinary)}). Install Python on the server or use a persistent import host.`);
}

async function retrieveXlsx(job:QubJob,filename:string){
 const sb=getSupabaseAdmin();
 const target=await import('node:fs/promises').then(fs=>fs.open(filename,'w'));
 const sha=createHash('sha256');
 try{
  let total=0;
  for(let i=0;i<job.part_count;i++){
   const part=`${job.storage_path}/part-${String(i).padStart(3,'0')}.bin`;
   const {data,error}=await sb.storage.from(QUB_BUCKET).download(part);
   if(error||!data)throw new Error(`Missing secure upload part ${i+1}: ${safeError(error)}`);
   const bytes=Buffer.from(await data.arrayBuffer());
   const expected=Math.min(PART_BYTES,job.size_bytes-i*PART_BYTES);
   if(bytes.length!==expected)throw new Error(`Invalid size in uploaded part ${i+1}`);
   await target.write(bytes);sha.update(bytes);total+=bytes.length;
  }
  if(total!==job.size_bytes)throw new Error('Incomplete Excel upload');
 }finally{await target.close();}
 return sha.digest('hex');
}

/** Reads a quoted CSV file without retaining the 100K+ SKU/day rows in memory. */
async function* readCsv(filename:string):AsyncGenerator<Record<string,string>>{
 const stream=createReadStream(filename,{encoding:'utf8',highWaterMark:128*1024});
 let fields:string[]=[];let line:string[]=[];let field='';let quoted=false;let skipQuote=false;let heading=true;
 let BOM=true;
 for await(const chunk of stream){
  for(let i=0;i<chunk.length;i++){
   const ch=chunk[i];
   if(BOM){BOM=false;if(ch==='\ufeff')continue;}
   if(quoted){
    if(skipQuote){if(ch==='"'){field+='"';skipQuote=false;continue;}quoted=false;skipQuote=false;}
    else if(ch==='"'){skipQuote=true;continue;}
    else {field+=ch;continue;}
   }
   if(ch==='"'&&field===''){quoted=true;continue;}
   if(ch===','){line.push(field);field='';continue;}
   if(ch==='\n'){
     line.push(field.replace(/\r$/,''));field='';
     if(heading){fields=line;heading=false;}
     else if(line.length>1){
       const row:Record<string,string>={};for(let j=0;j<fields.length;j++)row[fields[j]]=line[j]??'';
       yield row;
     }
     line=[];continue;
   }
   field+=ch;
  }
 }
 if(field||line.length){line.push(field);if(heading)fields=line;else{
  const row:Record<string,string>={};for(let j=0;j<fields.length;j++)row[fields[j]]=line[j]??'';
  yield row;
 }}
}

/** Send staged rows to Postgres in bounded batches and publish all four reports atomically. */
async function stageReports(jobId:string,dir:string){
 const db=getSupabaseAdmin();
 for(const dataset of TABLES){
  const mapping=SOURCE_MAPS[dataset];const csvFile=path.join(dir,CSV_FILES[dataset]);
  let count=0;let batch:{job_id:string;dataset:string;row_key:string;payload:Record<string,string|number|null>}[]=[];
  const submit=async()=>{
   if(!batch.length)return;
   for(let attempt=0;attempt<4;attempt++){
    const {error}=await db.from('qub_sales_report_stage').upsert(batch,{onConflict:'job_id,dataset,row_key'});
    if(!error){batch=[];return;}
    if(attempt===3)throw new Error(`Saving ${dataset}: ${safeError(error)}`);
    await new Promise(resolve=>setTimeout(resolve,(attempt+1)*600));
   }
  };
  for await (const csvRow of readCsv(csvFile)){
   const record:Record<string,string|number|null>={};
   for(const [source,col] of Object.entries(mapping)){
    const v=csvRow[source]??'';
    record[col] = TEXT_COLS.has(col) ?
      (col==='month' && /^\d{4}-\d{2}$/.test(v)?`${v}-01`:v||null) :
      (v===''?0:Number(v));
    if(typeof record[col]==='number'&&!Number.isFinite(record[col]))throw new Error(`Invalid numeric value in ${dataset}`);
   }
   if(!record.product_key && dataset.endsWith('_sku'))throw new Error('Missing product key in processed report');
   const row_key=dataset==='qub_sales_order_facts'?String(record.order_id):
    dataset==='qub_sales_monthly'?String(record.month):
    dataset==='qub_sales_daily'?String(record.sale_date):
    dataset==='qub_sales_monthly_sku'?`${record.month}|${record.product_key}`:`${record.sale_date}|${record.product_key}`;
   batch.push({job_id:jobId,dataset,row_key,payload:record});count++;
   if(batch.length>=300)await submit();
   if(count%6000===0)await reportProgress(jobId,`Saving ${dataset.replace('qub_sales_','')} (${count.toLocaleString()} records)`);
  }
  await submit();
  if(!count)throw new Error(`No ${dataset} results were generated`);
  await reportProgress(jobId,`Prepared ${dataset.replace('qub_sales_','')}: ${count.toLocaleString()} rows`);
 }
}

async function fail(jobId:string,error:unknown){
 const db=getSupabaseAdmin();
 await db.from('qub_sales_import_jobs').update({status:'failed',progress:'Processing failed',error_message:safeError(error),finished_at:new Date().toISOString()}).eq('id',jobId).eq('status','processing');
}

export async function processQubImport(jobId:string){
 const db=getSupabaseAdmin();
 const {data:claimed,error:claimError}=await db.rpc('qub_claim_import',{p_job_id:jobId});
 if(claimError)throw claimError;
 if(!claimed)return {started:false,reason:'Another import is already processing, or this job is not queued.'};
 const {data:job,error:jobError}=await db.from('qub_sales_import_jobs').select('id,storage_path,size_bytes,part_count,import_mode,status,original_filename,profit_confirmed').eq('id',jobId).single();
 if(jobError||!job)throw jobError||new Error('Import job missing');
 const temp=path.join(tmpdir(),`qub-auto-${jobId}`);
 try{
  if(job.profit_confirmed!==true)throw new Error('This older upload was not confirmed as a cumulative Raw + Profit workbook. Start a new upload.');
  const requiredScripts=['qub_parse.py','qub_merge_snapshot.py','qub_analyze.py','qub_customer_enrichment.py'];
  for(const name of requiredScripts){try{await access(path.join(process.cwd(),'scripts','qub-sales',name));}catch{throw new Error('Missing existing Raw import engine: '+name+'. Restore scripts/qub-sales from the previous one-click importer package before deploying. No report data has changed.');}}
  await mkdir(temp,{recursive:true});
  const source=path.join(temp,'upload.xlsx');const outputs=path.join(temp,'out');
  await mkdir(outputs,{recursive:true});
  // A previous failed attempt may have staged partial output for this job ID.
  const {error:clearStageError}=await db.from('qub_sales_report_stage').delete().eq('job_id',jobId);
  if(clearStageError)throw clearStageError;
  await reportProgress(jobId,'Reading your Excel file');
  const digest=await retrieveXlsx(job,source);
  const {data:similar,error:similarError}=await db.from('qub_sales_import_jobs').select('id').eq('source_sha256',digest).eq('status','completed').not('profit_batch_id','is',null).neq('id',jobId).limit(1);
  if(similarError)throw similarError;
  if(similar?.length){
   await db.from('qub_sales_import_jobs').update({status:'duplicate',progress:'Already imported — no changes needed',source_sha256:digest,finished_at:new Date().toISOString()}).eq('id',jobId);
   await db.storage.from(QUB_BUCKET).remove(Array.from({length:job.part_count},(_,i)=>`${job.storage_path}/part-${String(i).padStart(3,'0')}.bin`));
   return {started:true,status:'duplicate'};
  }
  await db.from('qub_sales_import_jobs').update({source_sha256:digest}).eq('id',jobId);
  const scripts=path.join(process.cwd(),'scripts','qub-sales');
  const pythonEnv:NodeJS.ProcessEnv={...process.env,QUB_SOURCE_XLSX:source,QUB_WORKDIR:outputs,QUB_CUSTOMER_HMAC_SECRET:hmacSecret()};
  await reportProgress(jobId,'Validating Raw order sheets');
  await runPython(path.join(scripts,'qub_parse.py'),pythonEnv);
  const sourceValidation=JSON.parse(await readFile(path.join(outputs,'source_validation.json'),'utf8')) as Record<string,{orders:number;lines:number}>;
  const sourceOrders=Object.values(sourceValidation).reduce((sum,row)=>sum+(row.orders||0),0);
  const sourceLines=Object.values(sourceValidation).reduce((sum,row)=>sum+(row.lines||0),0);
  if(!sourceOrders||!sourceLines)throw new Error('No valid sales orders and product lines in the Excel file');
  await reportProgress(jobId,'Validating and staging Profit sheet Actual Sale Amount');
  const profitResultPath=path.join(temp,'profit-validation.json');
  await runPython(path.join(process.cwd(),'scripts','stage_qub_profit.py'),pythonEnv,[
   '--file',source,'--raw-db',path.join(outputs,'qub_complete.sqlite'),'--filename',String(job.original_filename||'Ushop.xlsx'),'--result',profitResultPath,'--sha256',digest
  ]);
  const profitResult=JSON.parse(await readFile(profitResultPath,'utf8')) as {batch_id:string;actual_total:string;line_count:number;months:unknown[]};
  if(!/^[a-f0-9]{64}$/.test(profitResult.batch_id)||!profitResult.months?.length||!profitResult.line_count)throw new Error('Invalid staged Profit result');
  await reportProgress(jobId,`Profit validated: ${profitResult.months.length} month(s), BDT ${profitResult.actual_total}`);
  const {error:sourceCountError}=await db.from('qub_sales_import_jobs').update({source_orders:sourceOrders,source_lines:sourceLines}).eq('id',jobId);
  if(sourceCountError)throw sourceCountError;
  const {data:current,error:stateError}=await db.from('qub_sales_import_state').select('snapshot_path').eq('singleton',true).maybeSingle();
  if(stateError)throw stateError;
  if(current?.snapshot_path){
   await reportProgress(jobId,'Matching previous orders and preventing duplicates');
   const {data, error}=await db.storage.from(QUB_BUCKET).download(current.snapshot_path);
   if(error||!data)throw new Error(`Could not read previous customer history: ${safeError(error)}`);
   const historyGz=path.join(temp,'history.sqlite.gz');
   await writeFile(historyGz,Buffer.from(await data.arrayBuffer()));
   const history=path.join(temp,'history.sqlite');
   await pipeline(createReadStream(historyGz),createGunzip(),createWriteStream(history));
   await runPython(path.join(scripts,'qub_merge_snapshot.py'),pythonEnv,[
     '--history',history,'--incoming',path.join(outputs,'qub_complete.sqlite'),'--mode',job.import_mode
   ]);
  }else if(job.import_mode!=='full'){
   throw new Error('First upload must be a complete history file. Please select Full History.');
  }
  await reportProgress(jobId,'Calculating daily sales and customer retention');
  await runPython(path.join(scripts,'qub_analyze.py'),pythonEnv);
  await runPython(path.join(scripts,'qub_customer_enrichment.py'),pythonEnv);
  const stats=JSON.parse(await readFile(path.join(outputs,'stats.json'),'utf8')) as {source_order_count:number;source_lines:number};
  await db.from('qub_sales_import_jobs').update({archive_orders:stats.source_order_count,archive_lines:stats.source_lines}).eq('id',jobId);
  const sqliteFile=path.join(outputs,'qub_complete.sqlite');
  // Analyzer closes its database and checkpoints WAL before snapshot is written.
  const snapshotFile=path.join(temp,'snapshot.gz');
  await pipeline(createReadStream(sqliteFile),createGzip({level:5}),createWriteStream(snapshotFile));
  // Retrying a failed import must never collide with the snapshot saved by an earlier attempt.
  // Immutable, per-attempt paths allow safe retries without overwriting published history.
  const snapshotPath=`snapshots/${jobId}-${randomUUID()}.sqlite.gz`;
  const snapshot=await readFile(snapshotFile);
  const {error:snapshotError}=await db.storage.from(QUB_BUCKET).upload(snapshotPath,snapshot,{contentType:'application/gzip',upsert:false});
  if(snapshotError)throw new Error(`Private history save failed: ${safeError(snapshotError)}`);
  await reportProgress(jobId,'Preparing the updated reports');
  await stageReports(jobId,outputs);
  await reportProgress(jobId,'Publishing all reports together');
  const {data:counts,error:finalError}=await db.rpc('qub_publish_combined_import',{
   p_job_id:jobId,p_snapshot_path:snapshotPath,p_profit_batch:profitResult.batch_id
  });
  if(finalError)throw new Error(`Could not publish reports: ${safeError(finalError)}`);
  // Remove incoming parts AFTER the snapshot and reports are committed.
  const objects=Array.from({length:job.part_count},(_,i)=>`${job.storage_path}/part-${String(i).padStart(3,'0')}.bin`);
  try{const {error:removeError}=await db.storage.from(QUB_BUCKET).remove(objects);if(removeError)console.warn('Qub source file cleanup deferred');}catch{console.warn('Qub source file cleanup deferred');}
  return {started:true,status:'completed',counts};
 }catch(e){await fail(jobId,e);throw e;}
 finally{await rm(temp,{recursive:true,force:true}).catch(()=>{});}
}
// QUB_COMBINED_UPLOADER_V1

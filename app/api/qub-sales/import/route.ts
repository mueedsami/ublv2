import {NextRequest,NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {getSupabaseAdmin} from '@/lib/supabase-admin';
import {qubPrivateDeploymentConfirmed,sameOriginQubMutation} from '@/lib/qub-sales-access';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const BUCKET='qub-sales-private';
const PART_BYTES=6*1024*1024;
const MAX=150*1024*1024;
const pathFor=(id:string,i:number)=>`incoming/${id}/part-${String(i).padStart(3,'0')}.bin`;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});

export async function GET(req:NextRequest){
  if(!qubPrivateDeploymentConfirmed())return json({error:'Enable private website access protection and set QUB_PRIVATE_DEPLOYMENT_CONFIRMED=true before using sales reports or imports.'},503);
  try{
    const sb=getSupabaseAdmin();
    const [{data:jobs,error:jobError},{data:state,error:stateError}]=await Promise.all([
      sb.from('qub_sales_import_jobs')
        .select('id,original_filename,size_bytes,part_count,import_mode,status,progress,source_orders,source_lines,archive_orders,archive_lines,error_message,created_at,started_at,finished_at,profit_confirmed,profit_batch_id')
        .order('created_at',{ascending:false}).limit(15),
      sb.from('qub_sales_import_state').select('singleton,updated_at').limit(1),
    ]);
    if(jobError)throw jobError;
    if(stateError)throw stateError;
    return json({jobs:jobs||[],initialized:!!state?.length,lastUpdated:state?.[0]?.updated_at||null});
  }catch(e){return json({error:e instanceof Error?e.message:'Unable to load import history'},503);}
}

export async function POST(req:NextRequest){
  if(!qubPrivateDeploymentConfirmed())return json({error:'Enable private website access protection and set QUB_PRIVATE_DEPLOYMENT_CONFIRMED=true before using sales reports or imports.'},503);
  if(!sameOriginQubMutation(req))return json({error:'Upload request must originate from the same UBL website.'},403);
  try{
    const body=await req.json();
    const sb=getSupabaseAdmin();
    if(body.action==='start'){
      const name=String(body.filename||'').trim().slice(0,255);
      const bytes=Number(body.bytes);
      const mode=String(body.mode);
      if(body.confirmCumulative!==true)return json({error:'Confirm that the workbook includes Raw and Profit sheets and complete cumulative data for each included month.'},400);
      if(!/\.xlsx$/i.test(name)||name.includes('/')||name.includes('\\'))return json({error:'Choose a Shopify/Qub .xlsx export file.'},400);
      if(!Number.isSafeInteger(bytes)||bytes<100||bytes>MAX)return json({error:'Excel file must be between 100 bytes and 150 MB.'},400);
      if(mode!=='incremental'&&mode!=='full')return json({error:'Choose incremental or full-history replacement.'},400);
      const {data:state,error:stateError}=await sb.from('qub_sales_import_state').select('singleton').limit(1);
      if(stateError)throw stateError;
      if(mode==='full'&&state?.length)return json({error:'Existing history is initialized. Use incremental merge so historical orders are preserved.'},409);
      if(mode==='incremental'&&!state?.length)return json({error:'First upload must be Entire history to establish customer retention. Later uploads can contain any new or overlapping dates.'},409);
      const id=randomUUID();
      const parts=Math.ceil(bytes/PART_BYTES);
      const {error:insertError}=await sb.from('qub_sales_import_jobs').insert({id,original_filename:name,storage_path:`incoming/${id}`,size_bytes:bytes,part_count:parts,import_mode:mode,profit_confirmed:true});
      if(insertError)throw insertError;
      try{
        const signed=await Promise.all(Array.from({length:parts},(_,i)=>
          sb.storage.from(BUCKET).createSignedUploadUrl(pathFor(id,i))));
        const failed=signed.find(r=>r.error);
        if(failed?.error)throw failed.error;
        return json({id,partBytes:PART_BYTES,uploads:signed.map((s,i)=>({index:i,url:s.data!.signedUrl}))});
      }catch(err){
        await sb.from('qub_sales_import_jobs').update({status:'failed',error_message:'Could not sign private upload parts',finished_at:new Date().toISOString()}).eq('id',id);
        throw err;
      }
    }
    if(body.action==='complete'){
      const id=String(body.id||'');
      if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))return json({error:'Invalid import job ID.'},400);
      const {data:job,error:jobError}=await sb.from('qub_sales_import_jobs')
        .select('id,status,size_bytes,part_count').eq('id',id).single();
      if(jobError||!job||job.status!=='awaiting_upload')return json({error:'Import job is not awaiting a file.'},409);
      const {data:objects,error:listError}=await sb.storage.from(BUCKET).list(`incoming/${id}`,{limit:100});
      if(listError)throw listError;
      const byName=new Map((objects||[]).map(o=>[o.name,o]));
      let total=0;
      for(let i=0;i<Number(job.part_count);i++){
        const name=`part-${String(i).padStart(3,'0')}.bin`;
        const found=byName.get(name);
        if(!found)return json({error:`Upload incomplete: part ${i+1}/${job.part_count} is missing. Retry the upload.`},409);
        const size=Number(found.metadata?.size);
        const expected=Math.min(PART_BYTES,Number(job.size_bytes)-i*PART_BYTES);
        if(Number.isFinite(size)&&size>0&&size!==expected)return json({error:`Uploaded part ${i+1} has an unexpected size. Retry with a new import.`},409);
        total+=expected;
      }
      if(total!==Number(job.size_bytes))return json({error:'File part sizes do not match import record.'},409);
      const {data:saved,error:saveError}=await sb.from('qub_sales_import_jobs').update({status:'queued',progress:`Excel received (${job.part_count} secure parts); starting processing`,queued_at:new Date().toISOString()})
        .eq('id',id).eq('status','awaiting_upload').select('id');
      if(saveError||!saved?.length)throw saveError||new Error('Import already queued');
      return json({ok:true,id,status:'queued'});
    }
    return json({error:'Unsupported import action.'},400);
  }catch(e){return json({error:e instanceof Error?e.message:'Unable to queue Excel import'},500);}
}
// QUB_COMBINED_UPLOADER_V1

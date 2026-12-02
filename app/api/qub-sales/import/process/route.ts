import {NextRequest,NextResponse} from 'next/server';
import {qubPrivateDeploymentConfirmed,sameOriginQubMutation} from '@/lib/qub-sales-access';
import {processQubImport} from '@/lib/qub-import-process';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
const respond=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(req:NextRequest){
 if(!qubPrivateDeploymentConfirmed())return respond({error:'This website must be access-protected before importing sales.'},503);
 if(!sameOriginQubMutation(req))return respond({error:'Invalid request origin.'},403);
 try{
  const body=await req.json();
  const id=String(body?.id??'');
  if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))return respond({error:'Invalid import ID'},400);
  const output=await processQubImport(id);
  return respond(output,output.started?200:409);
 }catch(error){return respond({error:error instanceof Error?error.message:'Unable to process this Excel import'},500);}
}

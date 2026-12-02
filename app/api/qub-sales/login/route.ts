import {NextRequest,NextResponse} from 'next/server';
import {QUB_COOKIE,checkQubPassword,issueQubSession} from '@/lib/qub-sales-auth';
export const runtime='nodejs';export const dynamic='force-dynamic';

export async function POST(req:NextRequest){
 try {
  if(!process.env.QUB_REPORT_ACCESS_PASSWORD||process.env.QUB_REPORT_ACCESS_PASSWORD.length<16){
   return NextResponse.json({error:'Report password is not configured on the server'},{status:503});
  }
  const body=await req.json();
  if(typeof body.password!=='string'||!checkQubPassword(body.password)){
   return NextResponse.json({error:'Incorrect report password'},{status:401,headers:{'Cache-Control':'no-store'}});
  }
  const res=NextResponse.json({ok:true},{headers:{'Cache-Control':'no-store'}});
  res.cookies.set(QUB_COOKIE,issueQubSession(),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',maxAge:43200,path:'/'});
  return res;
 }catch{return NextResponse.json({error:'Unable to log in'},{status:400});}
}
export async function DELETE(){
 const res=NextResponse.json({ok:true},{headers:{'Cache-Control':'no-store'}});
 res.cookies.set(QUB_COOKIE,'',{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',maxAge:0,path:'/'});
 return res;
}

import {createHmac,timingSafeEqual} from 'node:crypto';
import type {NextRequest} from 'next/server';

export const QUB_COOKIE='qub_report_session';
const getSecret=()=>process.env.QUB_REPORT_ACCESS_PASSWORD || '';
const sign=(expires:string,secret:string)=>createHmac('sha256',secret).update(`QubSalesSession:v1:${expires}`).digest('hex');

export function issueQubSession(){
 const secret=getSecret();
 if(secret.length<16)throw new Error('Configure QUB_REPORT_ACCESS_PASSWORD with at least 16 characters');
 const expires=String(Date.now()+12*3600*1000);
 return `${expires}.${sign(expires,secret)}`;
}
export function checkQubPassword(input:string){
 const secret=getSecret();if(secret.length<16)return false;
 const a=createHmac('sha256','qub-auth-compare').update(input).digest();
 const b=createHmac('sha256','qub-auth-compare').update(secret).digest();
 return timingSafeEqual(a,b);
}
export function authorizedQub(req:NextRequest){
 const secret=getSecret();if(secret.length<16)return false;
 const raw=req.cookies.get(QUB_COOKIE)?.value || '';
 const [expires,mac,extra]=raw.split('.');
 if(extra||!/^\d{13}$/.test(expires||'')||! /^[a-f0-9]{64}$/.test(mac||''))return false;
 if(Number(expires)<=Date.now())return false;
 const expected=sign(expires,secret);
 return timingSafeEqual(Buffer.from(mac,'hex'),Buffer.from(expected,'hex'));
}

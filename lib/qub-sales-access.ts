import type {NextRequest} from 'next/server';

/** No Qub-specific passwords or cookies. The whole UBL deployment MUST already
 * be protected by organizational SSO or Vercel Authentication before enabling
 * these server endpoints (which use a Supabase service-role connection).
 * This flag is an explicit admin acknowledgement, NOT an authentication mechanism.
 */
export function qubPrivateDeploymentConfirmed():boolean {
  return process.env.QUB_PRIVATE_DEPLOYMENT_CONFIRMED === 'true';
}

/** Reduce browser cross-site submission risk. This does not authenticate users. */
export function sameOriginQubMutation(req:NextRequest):boolean {
  const origin=req.headers.get('origin');
  if(!origin)return false;
  try { return new URL(origin).origin === req.nextUrl.origin; }
  catch { return false; }
}

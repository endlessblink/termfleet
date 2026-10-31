/** A current opaque caller receipt goes only to the fixed loopback operation. No retry. */
export async function reviewOwnerAssignment(assignmentId, env=process.env, {fetch:request=globalThis.fetch}={}) {
 const refused={ok:false,code:'assignment_review_unconfirmed',message:'Task acknowledgment is unconfirmed. Do not repeat it automatically.'};
 try {
  const url=new URL(env.TERMFLEET_BOT_BRIDGE_URL || `http://127.0.0.1:${env.TC_PORT || 7810}`),token=env.TERMFLEET_BOT_CALLER_TOKEN;
  if(url.protocol!=='http:' || url.hostname!=='127.0.0.1' || !url.port || url.username || url.password
    || url.pathname!=='/' || url.search || url.hash || !/^[0-9a-f]{64}$/.test(token || '')
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(assignmentId || ''))return refused;
  const response=await request(`${url.origin}/api/bot/assignment/review`,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json','X-Termfleet-Bot-Caller':token},body:JSON.stringify({assignmentId})});
  const result=await response.json();
  if(typeof result?.ok!=='boolean' || typeof result.message!=='string' || result.ok && (!response.ok || result.assignmentId!==assignmentId || result.state!=='pending'))return refused;
  return result;
 }catch{return refused;}
}

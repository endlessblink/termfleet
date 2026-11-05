/** The host owns reservation, input and reporting debt. HTTP success is not receipt. */
export async function reportOwnerAssignment(assignmentId, {env=process.env,request=fetch}={}) {
  const owed=message=>({ok:false,state:'owed',message});
  const token=env.TERMFLEET_BOT_CALLER_TOKEN;
  let origin;
  try { origin=new URL(env.TERMFLEET_BOT_BRIDGE_URL||`http://127.0.0.1:${env.TC_PORT||'7810'}`); }
  catch { return owed('The local report host is unavailable. The result remains owed.'); }
  if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||origin.username||origin.password||!/^[a-f0-9]{64}$/.test(token||'')||typeof assignmentId!=='string'||!assignmentId.trim())
    return owed('A valid local report host, caller and assignment are required. The result remains owed.');
  try {
    const response=await request(`${origin.origin}/api/bot/assignment/report`,{method:'POST',redirect:'error',
      headers:{'content-type':'application/json','x-termfleet-bot-caller':token},body:JSON.stringify({assignmentId}),signal:AbortSignal.timeout(20000)});
    const raw=await response.text();if(raw.length>65536)throw Error('Invalid report response');
    const result=JSON.parse(raw);
    if(!result||typeof result.ok!=='boolean')throw Error('Invalid report response');
    if(result.ok) {
      if(!response.ok||result.assignmentId!==assignmentId||result.state!=='delivered'||result.checked!==true||!/^owner-report-[a-f0-9]{64}$/.test(result.messageId||''))throw Error('Unbound checked report');
    } else if(result.state!=='owed'||typeof result.message!=='string')throw Error('Invalid report refusal');
    return result;
  } catch { return owed('The checked report outcome could not be read back. The result remains owed; do not retry automatically.'); }
}

export async function dispatchOwnerReport(body, {env=process.env, request=fetch}={}) {
  const uncertain=message=>({ok:false,state:'unknown',received:false,notSent:false,message});
  const token=env.TERMFLEET_BOT_CALLER_TOKEN;
  let origin;
  try { origin=new URL(env.TERMFLEET_BOT_BRIDGE_URL||`http://127.0.0.1:${env.TC_PORT||'7810'}`); }
  catch { return {...uncertain('The local dispatch host is unavailable; nothing was sent.'),notSent:true}; }
  if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||origin.username||origin.password||!/^[a-f0-9]{64}$/.test(token||''))
    return {...uncertain('A valid local dispatch host and caller are required; nothing was sent.'),notSent:true};
  try {
    const response=await request(`${origin.origin}/api/bot/assignment/dispatch`,{method:'POST',redirect:'error',
      headers:{'content-type':'application/json','x-termfleet-bot-caller':token},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    const raw=await response.text();
    if(raw.length>65536)throw Error('Invalid dispatch response');
    const result=JSON.parse(raw);
    if(!result||typeof result.ok!=='boolean'||typeof result.message!=='string'||result.received!==false)throw Error('Invalid dispatch response');
    if(result.ok&&(!response.ok||result.assignmentId!==body.assignmentId||result.state!=='submitted-unverified'||typeof result.reportIntentId!=='string'))throw Error('Unbound dispatch response');
    return result;
  } catch { return uncertain('The dispatch outcome could not be checked. The answer remains owed; do not resend automatically.'); }
}

/** One host-owned fresh creation reservation. A reserved card is not task receipt. */
export async function startOwnerAssignment(assignmentId,projectId,{env=process.env,request=fetch}={}){
 const unknown=message=>({ok:false,state:'unknown',received:false,message});let origin;
 const token=env.TERMFLEET_BOT_CALLER_TOKEN;
 try{origin=new URL(env.TERMFLEET_BOT_BRIDGE_URL||`http://127.0.0.1:${env.TC_PORT||'7810'}`);}catch{return unknown('Prospective report launch host is unavailable; no retry is authorized.');}
 if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||origin.username||origin.password||!/^([a-f0-9]{64})$/.test(token||'')||typeof assignmentId!=='string'||!assignmentId||!/^([A-Za-z0-9_-]{1,120})$/.test(projectId||''))return unknown('Prospective report launch requires an exact owner assignment and project.');
 try{
  const response=await request(`${origin.origin}/api/bot/assignment/start`,{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-termfleet-bot-caller':token},body:JSON.stringify({assignmentId,projectId}),signal:AbortSignal.timeout(20000)});
  const raw=await response.text();if(raw.length>65536)throw Error('response bound');const result=JSON.parse(raw);
  if(!result||typeof result.ok!=='boolean'||result.received!==false||typeof result.message!=='string')throw Error('response invalid');
  if(result.ok&&(!response.ok||result.assignmentId!==assignmentId||result.state!=='reserved-unsent'||typeof result.reportIntentId!=='string'||typeof result.requestId!=='string'||typeof result.paneId!=='string'))throw Error('unbound reservation');
  return result;
 }catch{return unknown('Prospective report launch outcome is unverified. The answer remains owed; do not retry automatically.');}
}

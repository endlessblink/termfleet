import fs from 'node:fs';
import path from 'node:path';

// One approved repair trial, never a general chat-to-browser permission route.
// The signed record authorizes preparing a host question, NOT answering it.
export const CONSENT_APPROVAL = 'b8db5750e8c9';
export const CONSENT_BOT = 'cb1a5cf9f0ab';

export function localConsentPreparation(req, url) {
  const remote=req.socket?.remoteAddress;
  return req.method==='POST' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname)
    && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote)
    && req.headers?.['x-termfleet-consent-preparation']===CONSENT_APPROVAL
    && !['origin','referer','forwarded','x-forwarded-for','x-forwarded-host','cf-connecting-ip','cf-ray','sec-fetch-site'].some(key=>req.headers?.[key])
    && /^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] || '');
}

export function createSiteConsentLaunch({marker,lookup,busy,start}) {
  let preparing=false;
  return async body => {
    const result=(status,code)=>({status,body:{ok:status===202,code}});
    if(!body || typeof body!=='object' || Array.isArray(body)
      || Object.keys(body).length!==1 || typeof body.approvalId!=='string')return result(400,'invalid-launch');
    if(body.approvalId!==CONSENT_APPROVAL)return result(403,'approval-required');
    let approval;
    try {approval=lookup(CONSENT_APPROVAL);} catch {return result(403,'approval-unavailable');}
    if(approval?.id!==CONSENT_APPROVAL || approval.botId!==CONSENT_BOT
      || approval.text!=='Allow popup connection')return result(403,'approval-required');
    if(preparing || busy())return result(409,'owner-bot-busy');
    preparing=true;
    let committed=false,called=false;
    const commitAttempt=()=>{
      if(called)throw Object.assign(Error('One turn only'),{consentCode:'attempt-already-consumed'});
      called=true;
      try {
      fs.mkdirSync(path.dirname(marker),{recursive:true,mode:0o700});
      // Durable consume immediately BEFORE turn/start. Setup has no model/tool
      // turn. A possibly sent turn is never retried, including uncertain writes.
      const fd=fs.openSync(marker,'wx',0o600);
      try {
        fs.writeFileSync(fd,JSON.stringify({approvalId:CONSENT_APPROVAL,botId:CONSENT_BOT,
          at:new Date().toISOString(),state:'turn-attempt-consumed'})+'\n');
        fs.fsyncSync(fd);
      } finally {fs.closeSync(fd);}
      const directory=fs.openSync(path.dirname(marker),'r');
      try {fs.fsyncSync(directory);} finally {fs.closeSync(directory);}
      const parent=fs.openSync(path.dirname(path.dirname(marker)),'r');
      try {fs.fsyncSync(parent);} finally {fs.closeSync(parent);}
      committed=true;
      } catch(error) {throw Object.assign(Error('Turn budget unavailable'),{consentCode:error.code==='EEXIST'?'attempt-already-consumed':'marker-unavailable'});}
    };
    try {
      if(fs.existsSync(marker))return result(409,'attempt-already-consumed');
      await start(commitAttempt);
      return committed?result(202,'consent-preparation-started'):result(503,'turn-budget-not-claimed');
    } catch(error) {
      return result(error.consentCode==='attempt-already-consumed'?409:503,
        error.consentCode || (committed?'preparation-failed-no-retry':'preflight-failed-no-request'));
    } finally {preparing=false;}
  };
}

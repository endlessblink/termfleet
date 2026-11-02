import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSiteConsentLaunch, localConsentPreparation, CONSENT_APPROVAL, CONSENT_BOT } from '../bridge/site-consent-launch.mjs';

function fixture(t, changes = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'consent-launch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  const marker = path.join(dir, 'used.json');
  const options = { marker, lookup: () => ({id:CONSENT_APPROVAL,botId:CONSENT_BOT,text:'Allow popup connection'}),
    busy:()=>false, start:async commitAttempt=>{commitAttempt();calls++;}, ...changes };
  return { marker, options, calls:()=>calls, launch:createSiteConsentLaunch(options) };
}
test('preparation is loopback-only, not a browser or forwarded owner-answer route',()=>{
  const url=new URL('http://127.0.0.1:7810/api/browser-consent/prepare');
  const request={method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{'content-type':'application/json','x-termfleet-consent-preparation':CONSENT_APPROVAL}};
  assert.equal(localConsentPreparation(request,url),true);
  for(const key of ['origin','referer','forwarded','x-forwarded-for','x-forwarded-host','cf-connecting-ip','cf-ray','sec-fetch-site'])
    assert.equal(localConsentPreparation({...request,headers:{...request.headers,[key]:'anything'}},url),false);
  assert.equal(localConsentPreparation({...request,method:'GET'},url),false);
  assert.equal(localConsentPreparation({...request,socket:{remoteAddress:'10.0.0.1'}},url),false);
  assert.equal(localConsentPreparation(request,new URL('https://control.in-theflow.com/api/browser-consent/prepare')),false);
});
test('only genuine exact approval can launch one site-consent request across process instances', async t => {
  const f = fixture(t);
  assert.equal(f.calls(), 0);
  assert.equal((await f.launch({approvalId:'chat-approved'})).status,403);
  assert.equal((await f.launch({approvalId:CONSENT_APPROVAL})).status,202);
  assert.equal(f.calls(),1);
  assert.equal((await createSiteConsentLaunch(f.options)({approvalId:CONSENT_APPROVAL})).status,409);
  assert.equal(f.calls(),1);
  assert.equal(fs.statSync(f.marker).mode & 0o777,0o600);
});
test('wrong bot, altered approval, busy owner and invalid payload never start', async t => {
  for (const changes of [ {lookup:()=>null}, {lookup:()=>({id:CONSENT_APPROVAL,botId:'other',text:'Allow popup connection'})},
    {lookup:()=>({id:CONSENT_APPROVAL,botId:CONSENT_BOT,text:'approved'})}, {busy:()=>true} ]) {
    const f=fixture(t,changes);
    assert.notEqual((await f.launch({approvalId:CONSENT_APPROVAL})).status,202);
    assert.equal(f.calls(),0);
  }
  const f=fixture(t);
  assert.equal((await f.launch({approvalId:CONSENT_APPROVAL,tool:'browser_read'})).status,400);
});
test('uncertain start consumes authorization and concurrent launches never repeat', async t=>{
  const f=fixture(t,{start:async commitAttempt=>{commitAttempt();throw Error('uncertain');}});
  const results=await Promise.all([f.launch({approvalId:CONSENT_APPROVAL}),f.launch({approvalId:CONSENT_APPROVAL})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[409,503]);
  assert.equal((await f.launch({approvalId:CONSENT_APPROVAL})).status,409);
});
test('proven pre-turn setup failure leaves actual turn budget untouched, with no automatic retry',async t=>{
  let starts=0;
  const f=fixture(t,{start:async()=>{starts++;throw Error('setup failed before turn');}});
  const first=await f.launch({approvalId:CONSENT_APPROVAL});
  assert.equal(first.body.code,'preflight-failed-no-request');
  assert.equal(starts,1);assert.equal(fs.existsSync(f.marker),false);
  const second=createSiteConsentLaunch({...f.options,start:async commitAttempt=>{commitAttempt();starts++;}});
  assert.equal((await second({approvalId:CONSENT_APPROVAL})).status,202);
  assert.equal(starts,2);assert.equal((await second({approvalId:CONSENT_APPROVAL})).status,409);
});

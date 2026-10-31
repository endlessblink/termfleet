import test from 'node:test';
import assert from 'node:assert/strict';
import {createMaintenanceAdmission,maintenanceReadOnly,maintenanceRefusal} from '../bridge/maintenance-admission.mjs';
const request=(url='/api/bot/send',method='POST')=>({url,method});
test('seal is monotonic and refuses all unaudited new ingress',()=>{
 const gate=createMaintenanceAdmission();assert.equal(gate.seal(),1);assert.equal(gate.seal(),1);
 for(const req of [request(),request('/api/bot?read=1','GET'),request('/embed','GET'),request('/recover','GET'),request('/logout','GET'),request('/api/commands','GET'),request('/api/terminals/health','GET'),request('/login'),request('/api/bot-artifact','HEAD'),request('/api/word-fixes','DELETE')])assert.equal(gate.admit(req),false,req.url);
 assert.deepEqual(gate.snapshot(),{protocol:'maintenance-admission-v1',sealed:true,epoch:1,pending_handlers:0,handlers_settled:true,quiescence_verified:false});
});
test('audited GETs remain available; mutations and method confusion do not inherit that exception',()=>{
 for(const url of ['/','/index.html','/login','/sw.js','/app/internal-message.mjs','/api/action-evidence?bot_id=synthetic','/api/app-version','/api/bot-artifact?bot=synthetic']){
  const gate=createMaintenanceAdmission();gate.seal();const req=request(url,'GET');assert.equal(maintenanceReadOnly(req),true);assert.equal(gate.admit(req),true);assert.doesNotThrow(()=>gate.assertCurrent(req));assert.equal(gate.snapshot().pending_handlers,0);assert.equal(maintenanceReadOnly(request(url,'POST')),false);
 }
});
test('a pre-effect request crossing the epoch is rejected without changing earlier receipt facts',()=>{
 const gate=createMaintenanceAdmission(),req=request();gate.admit(req);assert.equal(gate.snapshot().pending_handlers,1);gate.assertCurrent(req);gate.seal();assert.throws(()=>gate.assertCurrent(req),error=>error.code===503&&error.maintenanceAdmission);assert.equal(gate.refused(req),true);assert.equal(gate.snapshot().handlers_settled,false);gate.finish(req);gate.finish(req);assert.equal(gate.snapshot().handlers_settled,true);
 const refusal=maintenanceRefusal();assert.equal(refusal.outcome,'not_accepted_this_attempt');assert.equal(refusal.previousOutcome,'unknown');assert.equal(refusal.notSent,undefined);assert.equal(refusal.message,undefined);
});
test('handler settlement is explicit, not an HTTP response or socket-close event',async()=>{
 const gate=createMaintenanceAdmission(),req=request('/api/bot-batch/execute');gate.admit(req);let release;const pending=new Promise(resolve=>release=resolve).finally(()=>gate.finish(req));gate.seal();req.closed=true;req.destroyed=true;assert.equal(gate.snapshot().pending_handlers,1);assert.equal(gate.snapshot().handlers_settled,false);release();await pending;assert.equal(gate.snapshot().handlers_settled,true);
});

test('unknown requests cannot silently pass a pre-effect boundary',()=>{
 for(const sealed of [false,true]){const gate=createMaintenanceAdmission(),req=request();if(sealed)gate.seal();assert.throws(()=>gate.assertCurrent(req),error=>error.code===503&&error.maintenanceAdmission);assert.equal(gate.refused(req),true);assert.equal(gate.snapshot().pending_handlers,0);}
});

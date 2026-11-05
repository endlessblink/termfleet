import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchOwnerReport} from '../../scripts/lib/owner-report-client.mjs';
import * as client from '../../scripts/lib/owner-report-client.mjs';
const body={assignmentId:'claim',paneId:'pane',deliveryId:'D-12345678',requestIds:['R-1'],text:'Check this task'};
const env={TERMFLEET_BOT_CALLER_TOKEN:'a'.repeat(64)};
const response=value=>({ok:true,text:async()=>JSON.stringify(value)});
test('checked report client sends assignment identity only and requires checked original-chat delivery',async()=>{
 assert.equal(typeof client.reportOwnerAssignment,'function');
 const calls=[],receipt={ok:true,assignmentId:'claim',state:'delivered',checked:true,messageId:'owner-report-'+ 'a'.repeat(64)};
 const result=await client.reportOwnerAssignment('claim',{env,request:async(url,options)=>{calls.push({url,options});return response(receipt);}});
 assert.deepEqual(result,receipt);assert.equal(calls.length,1);
 assert.equal(calls[0].url,'http://127.0.0.1:7810/api/bot/assignment/report');
 assert.deepEqual(JSON.parse(calls[0].options.body),{assignmentId:'claim'});
 assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.headers['x-termfleet-bot-caller'],env.TERMFLEET_BOT_CALLER_TOKEN);
 for(const change of [{checked:false},{assignmentId:'other'},{state:'owed'},{messageId:'unbound'}]){
  let attempts=0;const result=await client.reportOwnerAssignment('claim',{env,request:async()=>{attempts++;return response({...receipt,...change});}});
  assert.equal(result.ok,false);assert.equal(result.state,'owed');assert.equal(attempts,1);
 }
});
test('checked report client refuses unsupported host replies and invalid origins without replay',async()=>{
 assert.equal(typeof client.reportOwnerAssignment,'function');
 const refusal={ok:false,state:'owed',code:'checked_report_unverified',message:'No registered checker.'};
 assert.deepEqual(await client.reportOwnerAssignment('claim',{env,request:async()=>response(refusal)}),refusal);
 for(const target of ['https://127.0.0.1:7810','http://elsewhere:7810','http://user@127.0.0.1:7810','invalid']){
  let attempts=0;assert.equal((await client.reportOwnerAssignment('claim',{env:{...env,TERMFLEET_BOT_BRIDGE_URL:target},request:async()=>{attempts++;}})).ok,false);assert.equal(attempts,0);
 }
 let attempts=0;const lost=await client.reportOwnerAssignment('claim',{env,request:async()=>{attempts++;throw Error('lost');}});
 assert.equal(lost.state,'owed');assert.equal(lost.ok,false);assert.equal(attempts,1);
});
test('owner client submits one exact authenticated request and preserves unverified receipt',async()=>{
 const calls=[];const receipt={ok:true,assignmentId:'claim',reportIntentId:'intent',state:'submitted-unverified',received:false,message:'Answer remains owed.'};
 const result=await dispatchOwnerReport(body,{env,request:async(url,options)=>{calls.push({url,options});return response(receipt);}});
 assert.deepEqual(result,receipt);assert.equal(calls.length,1);assert.equal(calls[0].url,'http://127.0.0.1:7810/api/bot/assignment/dispatch');
 assert.deepEqual(JSON.parse(calls[0].options.body),body);assert.equal(calls[0].options.redirect,'error');
 assert.equal(calls[0].options.headers['x-termfleet-bot-caller'],env.TERMFLEET_BOT_CALLER_TOKEN);
});
test('owner client never sends credentials to an invalid destination',async()=>{
 for(const target of ['https://127.0.0.1:7810','http://elsewhere:7810','http://user@127.0.0.1:7810','invalid']) {
  let calls=0;const result=await dispatchOwnerReport(body,{env:{...env,TERMFLEET_BOT_BRIDGE_URL:target},request:async()=>{calls++;}});
  assert.equal(calls,0);assert.equal(result.ok,false);assert.equal(result.notSent,true);
 }
});
test('lost, malformed and unbound host acknowledgements are uncertain and never retried',async()=>{
 for(const request of [async()=>{throw Error('lost acknowledgement');},async()=>response({ok:true,received:true,message:'received'}),
  async()=>response({ok:true,assignmentId:'other',reportIntentId:'intent',state:'submitted-unverified',received:false,message:'queued'}),
  async()=>({ok:false,text:async()=>'not json'})]) {
  let calls=0;const result=await dispatchOwnerReport(body,{env,request:async(...args)=>{calls++;return request(...args);}});
  assert.equal(calls,1);assert.equal(result.ok,false);assert.equal(result.received,false);assert.equal(result.notSent,false);
  assert.match(result.message,/do not resend automatically/i);
 }
});
test('host refusal remains a refusal with the exact unsent state',async()=>{
 const refusal={ok:false,code:'dispatch_target_blocked',state:'blocked-unsent',received:false,notSent:true,message:'The original provider exited.'};
 assert.deepEqual(await dispatchOwnerReport(body,{env,request:async()=>response(refusal)}),refusal);
});

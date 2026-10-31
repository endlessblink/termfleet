import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as team from '../../scripts/termfleet-team.mjs';
const caller = { kind:'bot', botId:'aaaaaaaaaaaa', generationId:'11111111-1111-4111-8111-111111111111',
  issuingTurnId:'22222222-2222-4222-8222-222222222222', provider:'codex', botFolder:'/private/fixture',
  callerReceiptRef:'must-not-be-disclosed', sessionId:'private-session', name:'private-name' };
const state = { id:caller.botId, generationId:caller.generationId, provider:'claude', active:'codex',
  inflight:{ issuingTurnId:caller.issuingTurnId }, privateValue:'must-not-be-disclosed' };
test('supported identity exposes only validated current turn metadata',async()=>{
  assert.equal(typeof team.readCallerIdentity,'function');
  assert.deepEqual(await team.readCallerIdentity(caller,{readState:()=>state}),{
    kind:'bot',botId:caller.botId,generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,provider:'codex',paneId:null,
  });
});
test('identity refuses old unavailable or contradictory bot authority',async()=>{
  assert.equal(typeof team.readCallerIdentity,'function');
  for(const change of [{id:'bbbbbbbbbbbb'},{generationId:'old'},{active:'claude'},{inflight:null},{inflight:{issuingTurnId:'old'}}])
    await assert.rejects(team.readCallerIdentity(caller,{readState:()=>({...state,...change})}));
  await assert.rejects(team.readCallerIdentity({...caller,generationId:undefined},{readState:()=>state}));
  await assert.rejects(team.readCallerIdentity(caller,{readState:()=>{throw Error('unreadable');}}));
});
test('help succeeds without usable caller authority',()=>{
  const result=spawnSync(process.execPath,[new URL('../../scripts/termfleet-team.mjs',import.meta.url).pathname,'help'],{
    encoding:'utf8',env:{...process.env,TERMFLEET_BOT_CALLER_TOKEN:'invalid',TERMFLEET_BOT_ID:'invalid'},
  });
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/identity/);
});

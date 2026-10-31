import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-intake-producers-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const bots = new Bots({dir, fill:()=>null, providerGate:()=>{}, ...options});
  bots.ownerWordsBase = path.join(dir, 'owner');
  const {bot} = bots.create({name:'Intake producer', cwd:dir});
  return {bots, bot};
}

test('current issuing turn UUID is durable before issuer and runner, preserving existing inflight evidence', async t => {
  let bots, id, issued;
  ({bots, bot:{id}} = fixture(t, {
    callerIssuer(context) {
      issued = context.issuingTurnId;
      assert.match(issued, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
      assert.equal(bots.read(id).inflight.issuingTurnId, issued);
      assert.deepEqual(bots.read(id).inflight.eventIds, ['event-existing']);
      return {token:'fixture', revoke(){}};
    },
    run:async()=>{assert.equal(bots.read(id).inflight.issuingTurnId, issued); return {killed:true};},
  }));
  const current = bots.read(id); current.inflight={text:'saved work',at:1,eventIds:['event-existing'],resumed:true}; bots.write(current);
  await bots.turn(id,'saved work');
  assert.equal(bots.read(id).inflight.issuingTurnId, issued, 'uncertain execution keeps its current-turn evidence');
  assert.equal(bots.read(id).inflight.resumed, true);
});

test('a direct turn persists issuer identity before any caller is issued', async t => {
  let bots, id;
  ({bots,bot:{id}}=fixture(t,{callerIssuer(context){assert.equal(bots.read(id).inflight.issuingTurnId,context.issuingTurnId);return null;},run:async()=>({text:'settled'})}));
  const result = await bots.turn(id,'scoped request');
  assert.equal(result.text,'settled', 'issuer assertions cannot be swallowed as a failed run');
});

test('scoped owner intake sees saved owner message and canonical items before tag routing or dispatch', t => {
  let calls=0;
  const {bots,bot}=fixture(t,{onScopeIntake({bot:current,msg,items,scopeIntent}) {
    calls++;
    assert.equal(current.id,bot.id);
    assert.equal(bots.messages(bot.id).at(-1).id,msg.id);
    assert.equal(items.length,1);
    assert.equal(items[0].msgId,msg.id);
    assert.equal(items[0].source,`bot:${bot.id}`);
    assert.deepEqual(items[0].assigned,[]);
    assert.deepEqual(scopeIntent,{preset:'local-coding-v1',projectId:'test'});
    assert.equal(bots.queues.get(bot.id)?.length || 0,0);
    return {version:1,kind:'original-assignment-scope-v1',authorizationGranted:true,executionAllowed:false,executionEnforced:false,
      botId:current.id,generationId:current.generationId,ownerRef:msg.id,requestIds:items.map(item=>item.id),bindingSha256:'a'.repeat(64)};
  }});
  bots.withTags=()=>{assert.equal(calls,1);return 'work';};
  bots.drain=()=>{assert.equal(calls,1);};
  const result=bots.send(bot.id,'Repair the isolated build.',{owner:true,scopeIntent:{preset:'local-coding-v1',projectId:'test'}});
  assert.equal(result.ok,true); assert.equal(calls,1);
});

test('failed scope intake durably holds saved request and idempotent retry without dispatch or tags', t => {
  const {bots,bot}=fixture(t,{onScopeIntake(){throw new Error('private implementation detail');}});
  bots.withTags=()=>assert.fail('must not route tags'); bots.drain=()=>assert.fail('must not dispatch');
  const options={owner:true,scopeIntent:{preset:'local-coding-v1',projectId:'test'},sendId:'scope-request-1'};
  const result=bots.send(bot.id,'Repair the isolated build.',options);
  assert.equal(result.ok,false); assert.equal(result.held,true);
  assert.equal(bots.messages(bot.id).filter(m=>m.role==='operator').length,1);
  assert.equal(bots.read(bot.id).scopeIntakes[result.message.id].state,'held');
  assert.doesNotMatch(JSON.stringify(bots.read(bot.id).scopeIntakes),/private implementation/);
  const repeated=bots.send(bot.id,'Repair the isolated build.',options);
  assert.equal(repeated.ok,false); assert.equal(repeated.held,true); assert.equal(repeated.repeated,true);
  assert.equal(bots.queues.get(bot.id)?.length || 0,0);
});

test('scope intent cannot dispatch without synchronous host intake and owner origin', t => {
  for (const variant of ['missing','nonowner','async']) {
    const {bots,bot}=fixture(t,{...(variant==='async'?{onScopeIntake:()=>Promise.resolve({})}:variant==='nonowner'?{onScopeIntake:()=>assert.fail('nonowner cannot issue')}: {})});
    bots.withTags=()=>assert.fail('must not route');bots.drain=()=>assert.fail('must not dispatch');
    const result=bots.send(bot.id,'Repair the isolated build.',{owner:variant!=='nonowner',scopeIntent:{preset:'local-coding-v1',projectId:'test'}});
    assert.equal(result.ok,false); assert.equal(result.held,true);
  }
});

test('unscoped existing owner sends do not invoke scope intake', t => {
  const {bots,bot}=fixture(t,{onScopeIntake:()=>assert.fail('ordinary request has no explicit scope')});
  bots.drain=()=>{};
  assert.equal(bots.send(bot.id,'Please inspect the build.',{owner:true}).ok,true);
});

test('empty, false, unbound and execution-enabled callback results never accept scope intake', t => {
  for (const mutate of [() => undefined, () => false, receipt => ({...receipt,ownerRef:'another-message'}),
    receipt => ({...receipt,requestIds:[]}), receipt => ({...receipt,authorizationGranted:false}),
    receipt => ({...receipt,executionAllowed:true}), receipt => ({...receipt,generationId:'old-generation'})]) {
    const {bots,bot}=fixture(t,{onScopeIntake({bot:current,msg,items}) {
      return mutate({version:1,kind:'original-assignment-scope-v1',authorizationGranted:true,executionAllowed:false,executionEnforced:false,
        botId:current.id,generationId:current.generationId,ownerRef:msg.id,requestIds:items.map(item=>item.id),bindingSha256:'a'.repeat(64)});
    }});
    bots.withTags=()=>assert.fail('must not route'); bots.drain=()=>assert.fail('must not dispatch');
    const result=bots.send(bot.id,'Inspect the local test.',{owner:true,scopeIntent:{preset:'local-coding-v1',projectId:'test'}});
    assert.equal(result.ok,false); assert.equal(result.held,true);
    assert.equal(bots.read(bot.id).scopeIntakes[result.message.id].state,'held');
  }
});

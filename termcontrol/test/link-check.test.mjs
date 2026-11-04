import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyEvent, checkBot } from '../../scripts/link-check.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as links from '../../scripts/link-check.mjs';
import { helperEventId } from '../bridge/helper-completions.mjs';

const bot = { generationId: 'g1', provider: 'codex' };
const chat = [{ id: 'm1', role: 'operator' }, { id: 'm2', role: 'bot' }];
const ev = (parent, state = 'observed') => ({ state, parentIdentity: { generationId: 'g1', provider: 'codex', ownerMessageId: 'm1', ...parent } });

test('events held on purpose are stale, not lost', () => {
  assert.equal(classifyEvent(ev({ generationId: 'g0' }), bot, chat), 'stale-generation');
  assert.equal(classifyEvent(ev({ provider: 'claude' }), bot, chat), 'stale-provider');
  assert.equal(classifyEvent(ev({ ownerMessageId: 'old' }), bot, chat), 'stale-newer-message');
  assert.equal(classifyEvent(ev({}), { ...bot, blocked: { code: 'x' } }, chat), 'held-bot-blocked');
});
test('passive observations are not a durable dispatch obligation', () => {
  assert.equal(classifyEvent(ev({}), bot, chat), 'held-observation-only');
  const r = checkBot({ ...bot, helperEvents: { aaaaaaaaaaaaaaaa: ev({}), bbbbbbbbbbbbbbbb: ev({ provider: 'claude' }), cccccccccccccccc: ev({}, 'delivered') } }, chat);
  assert.deepEqual(r.lost, []);
  assert.deepEqual(r.counts, { 'held-observation-only': 1, 'stale-provider': 1 });
});

const now=1_000_000,host={version:1,observedAt:now,paused:false,draining:false};
const pending=()=>({...ev({},'pending'),at:now-180_000});
test('only aged pending dispatch with fresh explicitly unpaused host facts is lost',()=>{
  assert.equal(classifyEvent(pending(),bot,chat,{now,host}),'lost');
  for(const facts of [undefined,{...host,observedAt:now-180_000},{...host,paused:undefined}])
    assert.equal(classifyEvent(pending(),bot,chat,{now,host:facts}),'unknown-host');
  assert.equal(classifyEvent({...pending(),at:now},bot,chat,{now,host}),'held-grace');
});
test('stop, cancellation, pause and waiting question never become lost',()=>{
  assert.equal(classifyEvent({...pending(),executionCancelled:true},bot,chat,{now,host}),'held-cancelled');
  assert.equal(classifyEvent(pending(),{...bot,coordinationReportStopId:'stop'},chat,{now,host}),'stale-stop');
  assert.equal(classifyEvent(pending(),bot,chat,{now,host:{...host,paused:true}}),'held-automatic');
  assert.equal(classifyEvent(pending(),bot,[...chat,{id:'q',role:'bot',question:{text:'Waiting?'}}],{now,host}),'held-question');
});
test('read-only scan never reports missing or corrupt canonical stores clean',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'link-check-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  assert.equal(links.scanHelperLinks(path.join(root,'absent'),{now,host}).coverage,'unknown');
  const folder=path.join(root,'bot');fs.mkdirSync(folder);
  const identity={botId:'bot',paneId:'pane',incarnation:'1',provider:'codex',sessionId:'session',turnId:'turn',kind:'completion'},key=helperEventId(identity);
  fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify({...bot,id:'bot',helperEvents:{[key]:{...pending(),identity,queueText:'exact pending dispatch'}}}));
  fs.writeFileSync(path.join(folder,'chat.jsonl'),chat.map(row=>JSON.stringify(row)).join('\n'));
  const before=fs.readFileSync(path.join(folder,'bot.json'),'utf8');
  const result=links.scanHelperLinks(root,{now,host});assert.equal(result.coverage,'complete');assert.equal(result.lostTotal,1);
  assert.deepEqual(result.bots[0].lost,[key]);
  assert.equal(fs.readFileSync(path.join(folder,'bot.json'),'utf8'),before);
  fs.writeFileSync(path.join(root,'provider-state.json'),'{');
  assert.equal(links.scanHelperLinks(root,{now,host}).coverage,'unknown');
  fs.rmSync(path.join(root,'provider-state.json'));fs.writeFileSync(path.join(folder,'chat.jsonl'),'{');
  assert.equal(links.scanHelperLinks(root,{now,host}).coverage,'unknown');
});
test('even an empty inventory cannot turn missing host coverage into CLEAN',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'link-empty-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  assert.equal(links.scanHelperLinks(root,{now}).coverage,'unknown');
  assert.equal(links.scanHelperLinks(root,{now,host}).coverage,'complete');
});

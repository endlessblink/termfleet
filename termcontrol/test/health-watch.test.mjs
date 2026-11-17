// Noam 2026-11-02 (step 0 follow-up): the watcher lives OUTSIDE the bridge, so a bridge failure cannot silence it, and the two watch each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../../scripts/lib/health-watch.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { helperEventId } from '../bridge/helper-completions.mjs';
const M = 60_000; const NOW = 10_000_000;
const ok = { bridgeActive: true, bridgeHeartbeatAt: NOW - 30_000, pendingOps: [] };
test('a healthy system raises nothing', () => assert.deepEqual(judge({ now: NOW, ...ok }), []));
test('a dead bridge, a silent bridge heartbeat and a stuck unsettled operation each raise their own notice', () => {
  assert.deepEqual(judge({ now: NOW, ...ok, bridgeActive: false }).map((p) => p.key), ['bridge-down']);
  assert.deepEqual(judge({ now: NOW, ...ok, bridgeHeartbeatAt: NOW - 4 * M }).map((p) => p.key), ['bridge-silent']);
  const stuck = judge({ now: NOW, ...ok, pendingOps: [{ id: 'abc', at: NOW - 5 * M }] });
  assert.deepEqual(stuck.map((p) => p.key), ['stuck-operation']);
  assert.match(stuck[0].body, /abc/); assert.match(stuck[0].body, /everything else keeps running/);
  assert.doesNotMatch(stuck[0].title + stuck[0].body, /holding everything|paused/i);
});
test('a fresh pending operation is normal and raises nothing', () => assert.deepEqual(judge({ now: NOW, ...ok, pendingOps: [{ id: 'x', at: NOW - 20_000 }] }), []));
// Noam 2026-11-02 "never false positives": the first run of the watcher raised "bridge silent" before the bridge had written its first heartbeat.
import { settle } from '../../scripts/lib/health-watch.mjs';
test('a problem is announced only when two runs in a row see it, and once', () => {
  const p = [{ key: 'bridge-silent', title: 't', body: 'b' }];
  let r = settle({ pending: [], announced: [] }, p);
  assert.deepEqual(r.notify, []); assert.deepEqual(r.state.pending, ['bridge-silent']);
  r = settle(r.state, p); assert.deepEqual(r.notify.map((n) => n.key), ['bridge-silent']);
  r = settle(r.state, p); assert.deepEqual(r.notify, [], 'once');
  r = settle(r.state, []); assert.deepEqual(r.state, { pending: [], announced: [] });
});
test('lost helper notices persist and dedupe by full bot and event identity across runs',()=>{
  const snapshot={coverage:'complete',lostTotal:1,bots:[{id:'bot',bot:'Helper bot',lost:['sameprefix-event-one']} ]};
  const problems=judge({now:NOW,...ok,helperLinks:snapshot});assert.equal(problems.length,1);
  let result=settle({pending:[],announced:[]},problems);assert.equal(result.notify.length,0);
  result=settle(JSON.parse(JSON.stringify(result.state)),problems);assert.equal(result.notify.length,1);
  result=settle(JSON.parse(JSON.stringify(result.state)),problems);assert.equal(result.notify.length,0);
  const next=judge({now:NOW,...ok,helperLinks:{...snapshot,bots:[{...snapshot.bots[0],lost:['sameprefix-event-two']} ]}});
  assert.notEqual(next[0].key,problems[0].key);
  assert.deepEqual(judge({now:NOW,...ok,helperLinks:{coverage:'unknown',lostTotal:0,bots:[]}}),[],'unknown coverage is not a lost result alarm');
});
test('isolated actual watcher consumes canonical links, persists notices once and records unknown coverage',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-watcher-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const repo=path.join(root,'repo'),home=path.join(root,'home'),cfg=path.join(home,'.config/termcontrol'),health=path.join(cfg,'health');
  const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),copied=new Set();
  const copy=file=>{
    if(copied.has(file))return;copied.add(file);
    const text=fs.readFileSync(path.join(source,file),'utf8'),target=path.join(repo,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);
    for(const match of text.matchAll(/from\s+['"]([^'"]+)['"]/g))if(match[1].startsWith('.'))copy(path.normalize(path.join(path.dirname(file),match[1])));
  };
  copy('scripts/health-watcher.mjs');
  const notices=path.join(root,'notices.jsonl');
  fs.writeFileSync(path.join(repo,'termcontrol/bridge/push.mjs'),`import fs from 'node:fs';export class Push { async notify(value){fs.appendFileSync(process.env.FIXTURE_NOTICES,JSON.stringify(value)+'\\n');} }`);
  const bin=path.join(root,'bin');fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'systemctl'),`#!${process.execPath}\nif(process.argv.includes('is-active'))console.log('active');`,{mode:0o755});
  fs.mkdirSync(health,{recursive:true});const folder=path.join(cfg,'bots/bot');fs.mkdirSync(folder,{recursive:true});
  const now=Date.now(),identity={botId:'bot',paneId:'pane',incarnation:'1',provider:'codex',sessionId:'session',turnId:'turn',kind:'completion'},key=helperEventId(identity);
  const bot={id:'bot',name:'Fixture helper',generationId:'generation',provider:'codex',helperEvents:{[key]:{identity,at:now-180_000,state:'pending',queueText:'pending payload',parentIdentity:{generationId:'generation',provider:'codex',ownerMessageId:'owner'}}}};
  fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify(bot));fs.writeFileSync(path.join(folder,'chat.jsonl'),JSON.stringify({id:'owner',role:'operator'})+'\n');
  const run=()=>{
    fs.writeFileSync(path.join(health,'bridge-heartbeat.json'),JSON.stringify({at:Date.now(),helperLinks:{version:1,observedAt:Date.now(),paused:false,draining:false}}));
    const env={...process.env,HOME:home,TC_CONFIG_DIR:cfg,FIXTURE_NOTICES:notices,PATH:bin+path.delimiter+process.env.PATH};delete env.NODE_TEST_CONTEXT;
    const result=spawnSync(process.execPath,[path.join(repo,'scripts/health-watcher.mjs')],{cwd:repo,env,encoding:'utf8',timeout:10_000});assert.equal(result.status,0,result.stderr);
    return JSON.parse(fs.readFileSync(path.join(health,'watcher-heartbeat.json'),'utf8'));
  };
  assert.equal(run().helperLinks.coverage,'complete');assert.equal(fs.existsSync(notices),false);
  run();run();assert.equal(fs.readFileSync(notices,'utf8').trim().split('\n').length,1);
  bot.helperEvents[key].executionCancelled=true;fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify(bot));run();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(health,'watcher-state.json'),'utf8')).pending,[]);
  fs.writeFileSync(path.join(folder,'chat.jsonl'),'{');assert.equal(run().helperLinks.coverage,'unknown');
  assert.equal(fs.readFileSync(notices,'utf8').trim().split('\n').length,1,'held and unreadable data never notify lost');
});
// S2.30: browser build-up is an alarm, measured on the real system (normal today: 1 browser service, 18 processes).
test('more than one bot-browser service, or a browser group that has grown past 150 processes, raises one notice', () => {
  const ok = { now: NOW, bridgeActive: true, bridgeHeartbeatAt: NOW - 1000, pendingOps: [] };
  assert.deepEqual(judge({ ...ok, browserUnits: 1, browserProcs: 18 }), []);
  assert.deepEqual(judge({ ...ok, browserUnits: 3, browserProcs: 60 }).map((p) => p.key), ['browser-buildup']);
  assert.deepEqual(judge({ ...ok, browserUnits: 1, browserProcs: 400 }).map((p) => p.key), ['browser-buildup']);
});
// S2.32: a hand edit of the generated plan file is an alarm from the outside watcher.
test('a plan file edited by hand raises one notice naming the line', () => {
  const ok = { now: NOW, bridgeActive: true, bridgeHeartbeatAt: NOW - 1000, pendingOps: [] };
  assert.deepEqual(judge({ ...ok, planDrift: { drift: false } }), []);
  const p = judge({ ...ok, planDrift: { drift: true, firstDifference: 'line 7: database says "a", file says "b"' } });
  assert.deepEqual(p.map((x) => x.key), ['plan-drift']); assert.match(p[0].body, /line 7/);
});
// S2.32 shadow: the ledger and its database copy must agree.
test('the ledger and the task database copy disagreeing by more than 100 events raises one notice', () => {
  const ok = { now: NOW, bridgeActive: true, bridgeHeartbeatAt: NOW - 1000, pendingOps: [] };
  assert.deepEqual(judge({ ...ok, ledgerShadow: { ledger: 55700, db: 55690 } }), []);
  assert.deepEqual(judge({ ...ok, ledgerShadow: { ledger: 55700, db: 50000 } }).map((p) => p.key), ['ledger-shadow-drift']);
});

test('S2.35: a stuck delivery does not claim to hold everything; it alarms later and says what is true', async () => {
  const { judge } = await import('../../scripts/lib/health-watch.mjs');
  const M = 60_000, T = 1_000_000_000_000;
  const base = { now: T, bridgeActive: true, bridgeHeartbeatAt: T };
  assert.equal(judge({ ...base, pendingOps: [{ id: 'd1', at: T - 10 * M, kind: 'delivery' }] }).length, 0, 'ten minutes: still quiet');
  const late = judge({ ...base, pendingOps: [{ id: 'd1', at: T - 40 * M, kind: 'delivery' }] });
  assert.deepEqual(late.map((p) => p.key), ['stuck-delivery']);
  assert.match(late[0].body, /everything else keeps running/);
  assert.deepEqual(judge({ ...base, pendingOps: [{ id: 'x', at: T - 9 * M }] }).map((p) => p.key), ['stuck-operation'], 'any other stuck operation raises its own notice');
});

// Noam 2026-10-20: close a terminal from the phone. The request reaches the TermFleet app,
// which closes the card like its X; an unanswered request is taken back, never left to fire later.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestClose } from '../../scripts/lib/close-request.mjs';

const fastPause = () => new Promise((r) => setTimeout(r, 5));

test('explicit absence reconciliation never writes a close request or stops anything',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-absence-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const state of [true,null,false]){
    const r=await requestClose('terminal-owned',{dir,verifyAbsentOnly:true,running:async()=>state,stop:async()=>{throw Error('must not stop');}});
    assert.equal(r.ok,state===false);
    assert.equal(Boolean(r.closure),state===false);
    assert.deepEqual(fs.readdirSync(dir),[]);
  }
});

test('automatic cleanup without exact proof never writes a manual close request', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-guarded-close-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let effects = 0;
  const result = await requestClose('terminal-fixture', { by: 'auto-cleanup', dir, timeoutMs: 1, pause: async () => {}, running: async () => { effects++; return true; }, stop: async () => { effects++; return true; } });
  assert.equal(result.reason, 'guard-unavailable');
  assert.equal(result.ok, false);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(effects, 0);
});

test('guarded proof uses a distinct envelope and neither fallback may issue raw kill', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-guarded-close-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const paneId = 'terminal-fixture';
  const finishedHelperProof = { version: 1, paneId, completionToken: '["exact-saved-result"]' };
  for (const response of [{ ok: false, reason: 'not-found' }, { ok: true, title: 'fixture' }]) {
    let stops = 0, observed;
    const result = await requestClose(paneId, { by: 'auto-cleanup', finishedHelperProof, dir, running: async () => true, stop: async () => { stops++; return true; }, pause: async () => {
      const file = fs.readdirSync(dir).find(n => n.endsWith('.request.json'));
      if (!file) return;
      observed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      fs.rmSync(path.join(dir, file));
      fs.writeFileSync(path.join(dir, `${observed.requestId}.result.json`), JSON.stringify(response));
    } });
    assert.equal(observed.kind, 'close-finished-helper', 'older apps must refuse rather than silently treat proof as manual close');
    assert.deepEqual(observed.finishedHelperProof, finishedHelperProof);
    assert.equal(result.ok, false, 'a bare app success is no guarded execution receipt');
    assert.equal(stops, 0, JSON.stringify(response));
  }
});

test('the app answers: closed, or refused with a plain reason', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-close-'));
  const app = setInterval(() => {
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.request.json'))) {
      const req = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      fs.rmSync(path.join(dir, name));
      const result = req.paneId === 'terminal-tab-a-p1' ? { ok: true, title: 'Fix the photo upload' } : { ok: false, reason: 'several-terminals' };
      fs.writeFileSync(path.join(dir, `${req.requestId}.result.json`), JSON.stringify({ requestId: req.requestId, ...result }));
      assert.equal(req.kind, 'close');
      assert.equal(req.by, 'phone:owner');
    }
  }, 5);
  try {
    const closed = await requestClose('terminal-tab-a-p1', { by: 'phone:owner', dir, pause: fastPause, running: async () => false });
    assert.equal(closed.ok,true); assert.equal(closed.title,'Fix the photo upload');
    assert.equal(closed.closure.daemonAbsent,true); assert.equal(closed.closure.paneId,'terminal-tab-a-p1');
    const refused = await requestClose('terminal-tab-b-p2', { by: 'phone:owner', dir, pause: fastPause, running: async () => false });
    assert.equal(refused.ok, false);
    assert.match(refused.error, /several terminals/);
    assert.deepEqual(fs.readdirSync(dir), [], 'nothing left behind');
  } finally { clearInterval(app); }
});

test('an app from before the close fix says "not found" for a running terminal: the error says it needs one relaunch', async () => {
  // Noam 2026-10-21 'לא יכול לסגור את זה': the running app answered every close "not found".
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-close-'));
  const app = setInterval(() => {
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.request.json'))) {
      const req = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      fs.rmSync(path.join(dir, name));
      fs.writeFileSync(path.join(dir, `${req.requestId}.result.json`), JSON.stringify({ requestId: req.requestId, ok: false, reason: 'not-found' }));
    }
  }, 5);
  try {
    // Still running: the daemon stops it (works on what runs today); its card goes with the next relaunch.
    const stopped = [];
    const today = await requestClose('terminal-tab-a-p1', { dir, pause: fastPause, running: async () => true, stop: async (id) => { stopped.push(id); return true; } });
    assert.equal(today.ok, true);
    assert.equal(today.stoppedInDaemon, true);
    assert.deepEqual(stopped, ['terminal-tab-a-p1']);
    // The daemon could not stop it either: plain error, nothing claimed.
    const outdated = await requestClose('terminal-tab-a-p1', { dir, pause: fastPause, running: async () => true, stop: async () => false });
    assert.equal(outdated.reason, 'app-outdated');
    assert.match(outdated.error, /needs one relaunch/);
    // Already ended: that is closed, so removing its bot is not blocked.
    const gone = await requestClose('terminal-tab-a-p1', { dir, pause: fastPause, running: async () => false, stop: async () => { throw new Error('nothing to stop'); } });
    assert.equal(gone.ok,true); assert.equal(gone.alreadyClosed,true); assert.equal(gone.closure.daemonAbsent,true);
  } finally { clearInterval(app); }
});

test('a bot\'s close sheet closes its terminals at the same time, not one after another', async () => {
  const { closeBotItems } = await import('../bridge/bot-close.mjs');
  let open = 0, most = 0;
  const requestClose = async () => { open++; most = Math.max(most, open); await new Promise((r) => setTimeout(r, 30)); open--; return { ok: true }; };
  const plan = { items: ['a', 'b', 'c'].map((x) => ({ id: `terminal:terminal-${x}`, kind: 'terminal', label: x })) };
  const r = await closeBotItems({ botId: 'b1', ids: plan.items.map((i) => i.id), plan, bots: { append() {},summary:()=>({helpers:['a','b','c'].map(x=>({paneId:`terminal-${x}`}))}) }, routines: {}, requestClose });
  assert.equal(r.ok, true);
  assert.equal(most, 3);
  assert.deepEqual(r.results.map((x) => x.label), ['a', 'b', 'c'], 'results keep the sheet order');
});

test('no answer (TermFleet not updated or closed): the request is taken back and nothing closes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-close-'));
  const r = await requestClose('terminal-tab-a-p1', { dir, timeoutMs: 60, pause: fastPause });
  assert.equal(r.reason, 'no-answer');
  assert.match(r.error, /Nothing was closed/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await requestClose('not-a-terminal', { dir })).ok, false);
});

test('closing ends the processes too: if the terminal still runs after the app closed its card, it is stopped', async () => {
  // Noam 2026-10-22: cleaning up idle terminals must also end what runs in them.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-close-'));
  const app = setInterval(() => {
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.request.json'))) {
      const req = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      fs.rmSync(path.join(dir, name));
      fs.writeFileSync(path.join(dir, `${req.requestId}.result.json`), JSON.stringify({ requestId: req.requestId, ok: true, title: 'Old job' }));
    }
  }, 5);
  try {
    const stopped = [];
    const r = await requestClose('terminal-tab-a-p1', { dir, pause: fastPause, running: async () => true, stop: async (id) => { stopped.push(id); return true; } });
    assert.deepEqual([r.ok, stopped], [true, ['terminal-tab-a-p1']]);
    const unknown = await requestClose('terminal-tab-a-p1', { dir, pause: fastPause, running: async () => true, stop: async () => false });
    assert.equal(unknown.ok, false);
    assert.match(unknown.error, /still running/);
  } finally { clearInterval(app); }
});

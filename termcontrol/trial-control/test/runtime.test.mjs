import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { TrialRuntime } from '../runtime.mjs';
import { TRIAL_BOT_ID } from '../switch.mjs';
import { call } from '../../core/client.mjs';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'trial-runtime-'));
  const conversation = randomUUID();
  const sources = ['owner', 'bot', 'agent'].map(role => ({ id: randomUUID(), conversation, run: randomUUID(), sender: role, role, token: randomUUID() }));
  writeFileSync(join(directory, 'config.json'), JSON.stringify({ sources }));
  writeFileSync(join(directory, 'runtime.json'), JSON.stringify({ version: 1, bot: TRIAL_BOT_ID, cwd: directory, provider: 'claude', model: 'sonnet' }));
  const runtime = new TrialRuntime(directory);
  t.after(async () => { await runtime.close(); rmSync(directory, { recursive: true, force: true }); });
  return { directory, sources, runtime };
}

// Worker threads refuse inline programs, so a stand-in bridge is a real file.
function script(f, source) { const file = join(f.directory, 'gateway.mjs'); writeFileSync(file, source); return file; }

test('default construction starts nothing and invalid scoped config refuses before a spawn', async t => {
  const f = fixture(t);
  assert.equal(f.runtime.child, null);
  f.sources[2].conversation = randomUUID();
  writeFileSync(join(f.directory, 'config.json'), JSON.stringify({ sources: f.sources }));
  await assert.rejects(f.runtime.start(), /provisioned/);
  assert.equal(f.runtime.child, null);
});

test('existing writer socket is never borrowed and its record is not opened or mutated', async t => {
  const f = fixture(t);
  const external = spawn(process.execPath, [new URL('../../core/service.mjs', import.meta.url).pathname, f.directory], { stdio: ['ignore', 'pipe', 'pipe'] });
  external.stderr.resume();
  t.after(async () => { if (external.exitCode === null && external.signalCode === null) { const exit = once(external, 'exit'); external.kill('SIGTERM'); await exit; } });
  await new Promise((resolveReady, reject) => {
    external.once('error', reject);
    external.stdout.on('data', data => { if (data.toString().includes('"event":"ready"')) resolveReady(); });
    external.once('exit', () => reject(Error('fixture writer failed')));
  });
  const before = await call(f.directory, f.sources[0].token, 'GET', '/view?limit=1');
  await assert.rejects(f.runtime.start(), /ownership refused/);
  assert.equal(f.runtime.runner, null);
  assert.equal(existsSync(join(f.directory, 'runtime-worker.json')), false);
  const after = await call(f.directory, f.sources[0].token, 'GET', '/view?limit=1');
  assert.equal(after.body.revision, before.body.revision);
  assert.deepEqual(after.body.entries, []);
});

test('off holds queued work and a second on reuses the record without permanent Stop or replay', async t => {
  const f = fixture(t);
  assert.equal((await f.runtime.start()).ok, true);
  assert.equal((await f.runtime.verify()).ok, true);
  const first = f.runtime.runner;
  const message = await first.message('Keep these exact owner words; never replay on undo');
  assert.equal((await f.runtime.stop()).ok, true);
  assert.equal((await first.view()).stopped, false);
  assert.equal((await first.view()).entries.find(entry => entry.id === message.id).state, 'failed');
  assert.equal((await f.runtime.close()).ok, true);
  assert.equal(f.runtime.runner, null);
  assert.equal(existsSync(join(f.directory, 'runtime-worker.json')), false);
  assert.equal((await f.runtime.start()).ok, true);
  assert.notEqual(f.runtime.runner, first);
  const view = await f.runtime.runner.view();
  assert.equal(view.stopped, false);
  assert.equal(view.entries.find(entry => entry.id === message.id).state, 'failed');
  assert.equal((await f.runtime.stop()).ok, true);
});

test('retained unowned worker marker refuses start and undo rather than inferring child exit', async t => {
  const f = fixture(t);
  writeFileSync(join(f.directory, 'runtime-worker.json'), JSON.stringify({ version: 1, gatewayPid: 99999999 }), { mode: 0o600 });
  await assert.rejects(f.runtime.start(), /reconciliation/);
  assert.equal((await f.runtime.stop()).ok, false);
  assert.equal((await f.runtime.close()).ok, false);
  assert.equal(f.runtime.child, null);
  assert.equal(existsSync(join(f.directory, 'runtime-worker.json')), true);
});

test('declared import snapshot must match its fixed bot and owner before starting', async t => {
  const f = fixture(t);
  const snapshot = 'a'.repeat(64);
  writeFileSync(join(f.directory, 'runtime.json'), JSON.stringify({ version: 1, bot: TRIAL_BOT_ID, cwd: f.directory, provider: 'claude', model: 'sonnet', historySnapshot: snapshot }));
  writeFileSync(join(f.directory, 'manifest.json'), JSON.stringify({ botId: TRIAL_BOT_ID, snapshot, owner: { ...f.sources[0], id: randomUUID() } }));
  await assert.rejects(f.runtime.start(), /history identity mismatch/);
  assert.equal(f.runtime.child, null);
});

test('initial imported history is verified before runner policy can mutate the record', async t => {
  const f = fixture(t);
  const snapshot = 'a'.repeat(64);
  writeFileSync(join(f.directory, 'runtime.json'), JSON.stringify({ version: 1, bot: TRIAL_BOT_ID, cwd: f.directory, provider: 'claude', model: 'sonnet', historySnapshot: snapshot }));
  writeFileSync(join(f.directory, 'manifest.json'), JSON.stringify({ botId: TRIAL_BOT_ID, snapshot, owner: f.sources[0], entries: [{}], attachmentEntries: [] }));
  await assert.rejects(f.runtime.start(), /IMPORT_TOTAL_COUNT_MISMATCH/);
  assert.equal(f.runtime.runner, null);
  const response = await call(f.directory, f.sources[0].token, 'GET', '/view?limit=1');
  assert.deepEqual(response.body.entries, []);
  assert.equal(existsSync(join(f.directory, 'runtime-worker.json')), false);
  assert.equal(existsSync(join(f.directory, 'history-verified.json')), false);
});

test('close is bounded during unavailable-core draining and retains reconciliation marker', async t => {
  const f = fixture(t);
  writeFileSync(join(f.directory, 'runtime-worker.json'), '{}', { mode: 0o600 });
  let aborted = false;
  f.runtime.runner = { stopProcesses: async () => { aborted = true; }, draining: new Promise(() => {}), processes: new Map() };
  const start = Date.now();
  assert.equal((await f.runtime.close()).ok, false);
  assert.equal(aborted, true);
  assert.ok(Date.now() - start < 5000, 'shutdown must not wait forever for a missing core');
  assert.equal(existsSync(join(f.directory, 'runtime-worker.json')), true);
  f.runtime.runner = null;
});

test('shutdown escalates only its own stalled writer and retains the unclean-work marker', async t => {
  const f = fixture(t); await f.runtime.start();
  const writer = f.runtime.ready.writerPid;
  process.kill(writer, 'SIGSTOP');
  const start = Date.now();
  assert.equal((await f.runtime.close()).ok, false);
  assert.ok(Date.now() - start < 6000, 'stalled writer cannot hold gateway shutdown forever');
  assert.equal(f.runtime.child, null);
  if (existsSync(`/proc/${writer}/status`)) assert.match(readFileSync(`/proc/${writer}/status`, 'utf8'), /State:\s+Z/);
  assert.equal(existsSync(join(f.directory, 'runtime-worker.json')), true);
});

test('a chat the owner stopped reopens after a restart and still takes his next message; held work stays held', async t => {
  const f = fixture(t);
  assert.equal((await f.runtime.start()).ok, true);
  await f.runtime.runner.stop();
  assert.equal((await f.runtime.verify()).ok, true, 'Stop is not a lost record: ingress stays open for the owner');
  assert.equal((await f.runtime.stop()).ok, true); assert.equal((await f.runtime.close()).ok, true);
  const reopened = new TrialRuntime(f.directory);
  t.after(() => reopened.close());
  assert.equal((await reopened.start()).ok, true);
  assert.equal((await reopened.runner.view()).stopped, true, 'reopening never continues by itself');
  await reopened.runner.resume();
  const message = await reopened.runner.message('New words after Stop');
  assert.equal((await reopened.runner.view()).entries.find(entry => entry.id === message.id).state, 'waiting');
  assert.equal((await reopened.stop()).ok, true); assert.equal((await reopened.close()).ok, true);
});

test('after the bridge is killed outright the chat reopens: its own orphan run is ended, interrupted work is held, waiting work is answered once', async t => {
  const f = fixture(t), bin = join(f.directory, 'claude'), log = join(f.directory, 'launches');
  writeFileSync(bin, `#!/usr/bin/env node
const fs=require('node:fs');(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);fs.appendFileSync('${log}',p.context.trigger.payload.text+' '+process.pid+'\\n');
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');if(/hang/.test(p.context.trigger.payload.text))setInterval(()=>{},1000);else event('result',{decision:{reply:'answered'}});})();`, { mode: 0o700 });
  const bystander = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' }); t.after(() => bystander.kill('SIGKILL'));
  const gateway = spawn(process.execPath, [script(f, `
    import { TrialRuntime } from ${JSON.stringify(new URL('../runtime.mjs', import.meta.url).href)};
    const r = new TrialRuntime(${JSON.stringify(f.directory)}); await r.start(); await r.runner.message('hang'); void r.runner.drain().catch(() => {});
    for (;;) { await new Promise(d => setTimeout(d, 50)); if ((await r.runner.view()).entries.some(e => e.state === 'working')) break; }
    await r.runner.message('still waiting'); console.log('ready'); setInterval(() => {}, 1000);`)],
    { env: { ...process.env, TC_CLAUDE_BIN: bin }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => gateway.kill('SIGKILL'));
  await Promise.race([once(gateway.stdout, 'data'), once(gateway, 'exit').then(() => { throw Error('stand-in bridge failed'); })]);
  const orphan = Number(readFileSync(log, 'utf8').trim().split(' ')[1]);
  const alive = pid => { try { return !/State:\s+Z/.test(readFileSync(`/proc/${pid}/status`, 'utf8')); } catch { return false; } };
  const refused = new TrialRuntime(f.directory);
  await assert.rejects(refused.start(), /reconciliation/, 'a living owner is never taken over');
  await refused.close();
  assert.equal(alive(orphan), true);
  const gone = once(gateway, 'exit'); gateway.kill('SIGKILL'); await gone;
  assert.equal(alive(orphan), true, 'the fixture leaves a real orphan');
  const before = process.env.TC_CLAUDE_BIN; process.env.TC_CLAUDE_BIN = bin;
  t.after(() => { if (before === undefined) delete process.env.TC_CLAUDE_BIN; else process.env.TC_CLAUDE_BIN = before; });
  const reopened = new TrialRuntime(f.directory); t.after(() => reopened.close());
  assert.equal((await reopened.start()).ok, true);
  assert.equal(alive(orphan), false); assert.equal(alive(bystander.pid), true, 'nothing else is touched');
  let view; for (let i = 0; i < 300; i++) { view = await reopened.runner.view(); if (view.entries.some(e => e.kind === 'bot-answer' && e.state === 'closed')) break; await new Promise(d => setTimeout(d, 20)); }
  const owned = text => view.entries.find(e => e.kind === 'owner-message' && e.payload.text === text);
  assert.equal(owned('hang').state, 'failed', 'work that may have happened is held, never repeated');
  assert.equal(view.entries.filter(e => e.kind === 'bot-answer').length, 1);
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').filter(l => l.startsWith('still waiting')).length, 1);
  assert.equal((await reopened.stop()).ok, true); assert.equal((await reopened.close()).ok, true, 'and it can be switched off');
});

test('after the bridge is killed outright Back to the old chat also works, without opening the chat first', async t => {
  const f = fixture(t);
  const gateway = spawn(process.execPath, [script(f, `
    import { TrialRuntime } from ${JSON.stringify(new URL('../runtime.mjs', import.meta.url).href)};
    const r = new TrialRuntime(${JSON.stringify(f.directory)}); await r.start(); console.log('ready'); setInterval(() => {}, 1000);`)], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => gateway.kill('SIGKILL'));
  await Promise.race([once(gateway.stdout, 'data'), once(gateway, 'exit').then(() => { throw Error('stand-in bridge failed'); })]);
  const gone = once(gateway, 'exit'); gateway.kill('SIGKILL'); await gone;
  const reopened = new TrialRuntime(f.directory); t.after(() => reopened.close());
  assert.equal((await reopened.stop()).ok, true); assert.equal((await reopened.close()).ok, true);
  assert.equal(existsSync(join(f.directory, 'runtime-worker.json')), false);
});

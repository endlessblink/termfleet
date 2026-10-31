import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { TrialSwitch, TRIAL_BOT_ID } from '../switch.mjs';
import { trialSwitchCommand } from '../cli.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'trial-switch-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = { routines: [{ id: 'enabled', enabled: true }, { id: 'disabled', enabled: false }], watches: [{ path: '/private/a', paused: false, head: 'abc' }, { path: '/private/b', paused: true, head: 'def' }] };
  const old = { verified: true, active: true, archived: false, refuses: false, busy: false, queued: 0, helpers: [], settings: structuredClone(settings) };
  const calls = [];
  const adapter = {
    inspectOld: async () => structuredClone(old),
    archiveOld: async () => { calls.push('archive'); old.active = false; old.archived = true; old.refuses = true; old.settings.routines.forEach(r => { r.enabled = false; }); old.settings.watches.forEach(w => { w.paused = true; }); return { ok: true }; },
    restoreOld: async () => { calls.push('restore'); old.active = true; old.archived = false; old.refuses = false; return { ok: true }; },
    restoreSettings: async saved => { calls.push('settings'); old.settings = structuredClone(saved); return { ok: true }; },
    stopNew: async () => { calls.push('stop'); return { ok: true }; },
    reconcileNew: async () => { calls.push('reconcile'); return { ok: true }; },
    verifyNew: async () => ({ ok: true }),
  };
  return { directory, settings, old, calls, adapter, control: new TrialSwitch({ directory, adapter }) };
}

test('readiness names every open helper without starting or closing anything', async t => {
  const f = await fixture(t);
  f.old.helpers = Array.from({ length: 9 }, (_, i) => ({ name: `Helper ${i + 1}` }));
  const ready = await f.control.readiness();
  assert.equal(ready.canStart, false);
  assert.match(ready.reasons.join(' '), /9 helpers still open: Helper 1, Helper 2/);
  assert.match(ready.reasons.join(' '), /Helper 9/);
  assert.equal(f.control.read().mode, 'off');
  assert.deepEqual(f.calls, []);
  f.old.helpers = [];
  assert.equal((await f.control.readiness()).canStart, true);
  f.old.queued = undefined;
  assert.equal((await f.control.readiness()).canStart, false);
  f.old.queued = 0; f.old.busy = undefined;
  assert.equal((await f.control.readiness()).canStart, false);
});

test('defaults off without provisioning or starting anything', async t => {
  const f = await fixture(t);
  assert.equal((await f.control.command('status')).mode, 'off');
  assert.equal(await f.control.allowMessages(), false);
  assert.equal(await f.control.blocksOld(), false);
  assert.deepEqual(f.calls, []);
});

test('on verifies exclusive ownership; off restores exact enabled and disabled settings in order', async t => {
  const f = await fixture(t);
  assert.equal((await f.control.command('on')).mode, 'on');
  assert.equal(await f.control.allowMessages(), true);
  assert.equal(await f.control.blocksOld(), true);
  const saved = JSON.parse(await readFile(join(f.directory, 'switch.json'), 'utf8'));
  assert.equal((await stat(join(f.directory, 'switch.json'))).mode & 0o777, 0o600);
  assert.equal(saved.bot, TRIAL_BOT_ID);
  assert.deepEqual(saved.settings, f.settings);
  assert.equal((await f.control.command('off')).mode, 'off');
  assert.deepEqual(f.calls, ['archive', 'stop', 'reconcile', 'restore', 'settings']);
  assert.deepEqual(f.old.settings, f.settings);
  assert.equal(await f.control.blocksOld(), false);
  assert.equal(await f.control.allowMessages(), false);
});

for (const [label, change] of [
  ['busy turn', { busy: true }], ['queued work', { queued: 1 }],
  ['owned helper even if idle', { helpers: [{ paneId: 'never-close' }] }],
  ['unknown queue', { queued: undefined }], ['unverified runtime', { verified: false }],
  ['already archived', { active: false, archived: true }],
]) test(`refuses transfer with ${label} without touching old bot`, async t => {
  const f = await fixture(t); Object.assign(f.old, change);
  await assert.rejects(f.control.command('on'));
  assert.deepEqual(f.calls, []);
  assert.equal(await f.control.allowMessages(), false);
  assert.equal((await f.control.command('status')).mode, 'off');
});

test('archive must prove all old paths refuse before new ingress opens; off repairs partial transfer', async t => {
  const f = await fixture(t);
  f.adapter.archiveOld = async () => { f.old.active = false; f.old.archived = true; return { ok: true }; };
  await assert.rejects(f.control.command('on'), /exclusive/);
  assert.equal(await f.control.allowMessages(), false);
  assert.equal(await f.control.blocksOld(), true);
  assert.equal((await f.control.command('status')).mode, 'error');
  assert.equal((await f.control.command('off')).mode, 'off');
  assert.deepEqual(f.old.settings, f.settings);
});

test('on errors stay disabled across reopen and never retry archive automatically', async t => {
  const f = await fixture(t);
  f.adapter.archiveOld = async () => { f.calls.push('archive'); throw Error('private failure'); };
  await assert.rejects(f.control.command('on'));
  const reopened = new TrialSwitch({ directory: f.directory, adapter: f.adapter });
  assert.equal(await reopened.allowMessages(), false);
  await assert.rejects(reopened.command('on'), /off/);
  assert.deepEqual(f.calls, ['archive']);
  assert.equal((await reopened.command('off')).mode, 'off');
});

test('off disables before Stop and refuses restoration when owned runs cannot be reconciled', async t => {
  const f = await fixture(t); await f.control.command('on');
  f.adapter.stopNew = async () => { assert.equal(await f.control.allowMessages(), false); f.calls.push('stop'); return { ok: true }; };
  f.adapter.reconcileNew = async () => ({ ok: false });
  await assert.rejects(f.control.command('off'), /reconcile/);
  assert.equal(f.old.active, false);
  assert.deepEqual(f.calls, ['archive', 'stop']);
  assert.equal(await f.control.blocksOld(), true);
  f.adapter.reconcileNew = async () => ({ ok: true });
  assert.equal((await f.control.command('off')).mode, 'off');
});

test('write admission rechecks ownership and current generation after asynchronous checks', async t => {
  const f = await fixture(t); await f.control.command('on');
  f.old.active = true;
  assert.equal(await f.control.allowMessages(), false);
  f.old.active = false;
  const original = f.adapter.verifyNew;
  let release, entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  f.adapter.verifyNew = async () => { entered(); await new Promise(resolve => { release = resolve; }); return { ok: true }; };
  const pending = f.control.allowMessages(); await waiting;
  f.adapter.verifyNew = original;
  await f.control.command('off'); release();
  assert.equal(await pending, false);
});

test('concurrent controllers cannot both switch or archive under the kernel lock', async t => {
  const f = await fixture(t);
  let release, entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  const archive = f.adapter.archiveOld;
  f.adapter.archiveOld = async () => { entered(); await new Promise(resolve => { release = resolve; }); return archive(); };
  const first = f.control.command('on'); await waiting;
  const second = new TrialSwitch({ directory: f.directory, adapter: f.adapter });
  await assert.rejects(second.command('on'), /in progress/);
  release(); await first;
  assert.deepEqual(f.calls, ['archive']);
});

test('malformed persisted state fails closed and is never replaced with guessed defaults', async t => {
  const f = await fixture(t);
  await writeFile(join(f.directory, 'switch.json'), '{broken', { mode: 0o600 });
  assert.equal(await f.control.allowMessages(), false);
  assert.equal(await f.control.blocksOld(), true);
  await assert.rejects(f.control.command('on'), /state/);
  assert.equal(await readFile(join(f.directory, 'switch.json'), 'utf8'), '{broken');
});

test('status preserves the stored phase but never claims enabled after ownership verification fails', async t => {
  const f = await fixture(t); await f.control.command('on');
  f.adapter.verifyNew = async () => ({ ok: false });
  const status = await f.control.command('status');
  assert.equal(status.mode, 'on');
  assert.equal(status.enabled, false);
});

test('SIGKILL of a switching controller releases its kernel lock and leaves recovery disabled', async t => {
  const f = await fixture(t);
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { TrialSwitch } from ${JSON.stringify(new URL('../switch.mjs', import.meta.url).href)};
    const adapter = {
      inspectOld: async () => (${JSON.stringify(f.old)}),
      verifyNew: async () => { process.stdout.write('holding\\n'); await new Promise(() => setInterval(() => {}, 1000)); }
    };
    await new TrialSwitch({directory:${JSON.stringify(f.directory)},adapter}).command('on');
  `], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.resume();
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw Error('controller exited before holding lock'); })]);
  assert.equal(f.control.blocksOld(), true);
  const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
  assert.equal(await f.control.allowMessages(), false);
  let restored;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { restored = await f.control.command('off'); break; }
    catch (error) { if (!/in progress/.test(error.message)) throw error; await new Promise(resolve => setTimeout(resolve, 20)); }
  }
  assert.equal(restored?.mode, 'off');
});

test('restoration mismatch keeps old paths blocked until exact settings are restored', async t => {
  const f = await fixture(t); await f.control.command('on');
  const restore = f.adapter.restoreSettings;
  f.adapter.restoreSettings = async () => ({ ok: true });
  await assert.rejects(f.control.command('off'), /Exact old/);
  assert.equal(await f.control.allowMessages(), false);
  assert.equal(f.control.blocksOld(), true);
  f.adapter.restoreSettings = restore;
  await f.control.command('off');
  assert.deepEqual(f.old.settings, f.settings);
  assert.equal(f.control.blocksOld(), false);
});

test('CLI uses authenticated same-origin request and emits no cookie or private response fields', async () => {
  const requests = [];
  const fetchRequest = async (url, options) => {
    requests.push({ url: url.toString(), options });
    return { ok: true, json: async () => ({ bot: TRIAL_BOT_ID, mode: 'on', enabled: true, source: 'record-core/1', settings: { private: true }, token: 'private' }) };
  };
  const result = await trialSwitchCommand(['on', 'https://private.example'], { env: { TC_TRIAL_COOKIE: 'fixture-only' }, fetchRequest });
  assert.equal(requests[0].url, 'https://private.example/api/trial-chat/switch');
  assert.equal(requests[0].options.headers.cookie, 'fixture-only');
  assert.equal(requests[0].options.headers.origin, 'https://private.example');
  assert.equal(requests[0].options.redirect, 'error');
  assert.deepEqual(JSON.parse(requests[0].options.body), { action: 'on' });
  assert.equal(JSON.stringify(result).includes('private'), false);
  await trialSwitchCommand(['status', 'http://127.0.0.1:8787'], { env: { TC_TRIAL_COOKIE: 'fixture-only' }, fetchRequest });
  assert.equal(requests[1].options.method, 'GET');
  assert.equal(requests[1].options.body, undefined);
});

test('CLI refuses missing auth, unsafe cookie transport and unsuccessful gateway responses', async () => {
  let requested = false;
  const fetchRequest = async () => { requested = true; return { ok: false, status: 401 }; };
  await assert.rejects(trialSwitchCommand(['on', 'https://private.example'], { env: {}, fetchRequest }), /cookie/);
  await assert.rejects(trialSwitchCommand(['on', 'http://private.example'], { env: { TC_TRIAL_COOKIE: 'fixture-only' }, fetchRequest }), /HTTPS/);
  await assert.rejects(trialSwitchCommand(['on', 'https://user:pass@private.example'], { env: { TC_TRIAL_COOKIE: 'fixture-only' }, fetchRequest }), /HTTPS/);
  assert.equal(requested, false);
  await assert.rejects(trialSwitchCommand(['off', 'https://private.example'], { env: { TC_TRIAL_COOKIE: 'fixture-only' }, fetchRequest }), /HTTP 401/);
});


test('fresh Start verifies copy before moving results, and failed archive restores old bytes', async t => {
  const f = await fixture(t);
  let moved = false;
  f.adapter.beginTransfer = async () => 'private-backup';
  f.adapter.prepareTransfer = async progress => { f.calls.push('copy'); progress({ phase: 'Copying history', completed: 2, total: 2 }); return { directory: '/private/new', moved: [{ key: 'stuck', itemId: 'new-item' }] }; };
  f.adapter.moveObserved = async copy => { assert.equal(copy.moved[0].itemId, 'new-item'); moved = true; f.calls.push('move'); return { ok: true, settings: f.settings }; };
  f.adapter.rollbackTransfer = async backup => { assert.equal(backup, 'private-backup'); moved = false; Object.assign(f.old, { active: true, archived: false, refuses: false, settings: structuredClone(f.settings) }); return { ok: true }; };
  f.adapter.archiveOld = async () => { assert.equal(moved, true); throw Error('archive failed after copy'); };
  await assert.rejects(f.control.command('on'), /archive failed/);
  assert.equal(moved, false);
  assert.equal(f.control.read().mode, 'off');
  assert.deepEqual(f.calls.slice(0, 2), ['copy', 'move']);
  assert.equal(f.control.blocksOld(), false);
});

test('a failed fresh copy never moves old results and rollback holds until the private worker is closed', async t => {
  const f = await fixture(t);
  f.adapter.beginTransfer = async () => 'private-backup';
  f.adapter.prepareTransfer = async () => { throw Error('copy mismatch'); };
  f.adapter.moveObserved = async () => { assert.fail('unverified copy moved old work'); };
  f.adapter.rollbackTransfer = async () => ({ ok: true });
  await assert.rejects(f.control.command('on'), /copy mismatch/);
  assert.equal(f.control.read().mode, 'off');
  assert.equal(f.old.active, true);
});


test('readiness lists every independent waiting reason', async t => {
  const f = await fixture(t);
  Object.assign(f.old, { queued: 3, waitingReasons: ['A previous handoff is waiting.', 'A reply needs retrying.', 'A message is blocked.'] });
  const readiness = await f.control.readiness();
  assert.equal(readiness.canStart, false);
  assert.deepEqual(readiness.reasons, f.old.waitingReasons);
});

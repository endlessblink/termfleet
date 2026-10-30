import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { collectWaiting, createWaitingNotifier } from '../bridge/waiting.mjs';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-waiting-pause-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'waiting-seen.json'), pushes = [], desktops = [];
  const automatic = createAutomaticActionBarrier({ file: path.join(dir, 'automatic-actions.paused'), operationsDir: path.join(dir, 'operations') });
  const pause = () => fs.writeFileSync(path.join(dir, 'automatic-actions.paused'), 'private fixture pause');
  const resume = () => fs.unlinkSync(path.join(dir, 'automatic-actions.paused'));
  const effects = { push: async note => pushes.push(note), desktop: async note => desktops.push(note) };
  return { dir, file, automatic, pause, resume, effects, pushes, desktops };
}
const question = () => collectWaiting({ bots: [{ id: 'fixture', name: 'Fixture', pendingQuestions: [{ id: 'exact-question', text: 'Which approved repair should I apply?' }] }] });

test('paused notification does not initialize seen state or emit either notification', async t => {
  const f = fixture(t); f.pause();
  const notify = createWaitingNotifier({ file: f.file, ...f.effects, canNotify: () => !f.automatic.paused });
  assert.deepEqual(await notify(question()), []);
  assert.equal(fs.existsSync(f.file), false, 'pause must not create the seen-state file');
  assert.deepEqual(f.pushes, []); assert.deepEqual(f.desktops, []);
});

test('pause preserves persisted and in-memory seen state, and the exact pending question notifies once after resume', async t => {
  const f = fixture(t);
  const notify = createWaitingNotifier({ file: f.file, ...f.effects, canNotify: () => !f.automatic.paused });
  await notify([]); // preserve the existing first-run baseline behavior
  const before = fs.readFileSync(f.file);
  f.pause();
  assert.deepEqual(await notify(question()), []);
  assert.deepEqual(fs.readFileSync(f.file), before);
  assert.deepEqual(f.pushes, []); assert.deepEqual(f.desktops, []);
  f.resume();
  assert.deepEqual(await notify(question()), question());
  assert.equal(f.pushes.length, 1); assert.equal(f.desktops.length, 1);
  assert.match(f.pushes[0].body, /Which approved repair should I apply/);
  const seen = fs.readFileSync(f.file);
  f.pause(); await notify([]); // a paused refresh cannot forget an already-notified question
  assert.deepEqual(fs.readFileSync(f.file), seen);
  f.resume(); assert.deepEqual(await notify(question()), []);
  assert.equal(f.pushes.length, 1); assert.equal(f.desktops.length, 1);
});

test('unpaused real questions notify while internal continuation diagnostics remain quiet', async t => {
  const f = fixture(t), notify = createWaitingNotifier({ file: f.file, ...f.effects });
  await notify([]);
  const diagnostic = collectWaiting({ bots: [{ id: 'fixture', name: 'Fixture', helperDelivery: { continuations: [{ authorityDiagnostic: { code: 'authority-unverified', observation: 'recorded' } }] } }] });
  assert.deepEqual(diagnostic, []); assert.deepEqual(await notify(diagnostic), []);
  assert.equal(f.pushes.length, 0); assert.equal(f.desktops.length, 0);
  assert.deepEqual(await notify(question()), question());
  assert.equal(f.pushes.length, 1); assert.equal(f.desktops.length, 1);
});

test('the server notifier wiring observes the current pause before persisting or notifying', async t => {
  const f = fixture(t);
  const source = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  const declaration = source.slice(source.indexOf('const notifyWaiting = '), source.indexOf('\nlet waitingBusy =', source.indexOf('const notifyWaiting = ')));
  assert.ok(declaration.startsWith('const notifyWaiting = '));
  // Exercise the actual production factory arguments with the real pause barrier;
  // no server, account, provider, desktop process or external push is started.
  const notify = vm.runInNewContext(`${declaration}\nnotifyWaiting`, {
    process: { env: {} }, path, os: { homedir: () => f.dir }, automatic: f.automatic,
    push: { notify: f.effects.push }, createWaitingNotifier: options => createWaitingNotifier({ ...options, desktop: f.effects.desktop }),
  });
  await notify([]);
  const file = path.join(f.dir, '.config', 'termcontrol', 'waiting-seen.json'), before = fs.readFileSync(file);
  f.pause();
  assert.equal((await notify(question())).length, 0);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.equal(f.pushes.length, 0); assert.equal(f.desktops.length, 0);
  f.resume(); assert.equal((await notify(question())).length, 1);
  assert.equal(f.pushes.length, 1); assert.equal(f.desktops.length, 1);
});

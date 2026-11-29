import test from 'node:test';
import assert from 'node:assert/strict';
import { closeOwnTerminal, ownedChildren } from './team-close.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { observeStarter, sameStarter, publishStartedRequest, settleStarter, readStarters, verifiedStarterPane, observeChildRun } from './helper-starter.mjs';

test('launch binding requires request-bound execution evidence, never just the occupant of a pane', async () => {
  let reads = 0;
  const observe = async () => { reads++; return { reachable: true, byId: new Map([['terminal-child', { runtimeRunId: 'run-2', alive: true }]]) }; };
  assert.equal(await observeChildRun('terminal-child', undefined, observe), null);
  assert.equal(reads, 0);
  assert.equal(await observeChildRun('terminal-child', 'run-1', observe), null);
  assert.equal(await observeChildRun('terminal-child', 'run-2', observe), 'run-2');
});

const starter = { kind: 'session', provider: 'claude', pid: 111, startTicks: '777', bootId: 'test-boot' };
const pane = { id: 'terminal-helper', provider: 'codex', cwd: '/fixture', sessionId: 'child-session', runtimeRunId: 'run-one', startedAt: 1000, title: 'helper' };
const records = [{ version: 1, requestId: 'request-one', starter, paneId: pane.id, cwd: pane.cwd, provider: pane.provider, runtimeRunId: pane.runtimeRunId, at: 1000, task: 'helper', state: 'started' }];
test('validated bot generation owns its receipt; a replacement generation does not', () => {
  const caller = { kind: 'bot', botId: 'coach', generationId: 'generation-1', callerReceiptRef: 'validated' };
  const bot = observeStarter(caller);
  const botRecords = [{ ...records[0], starter: bot }];
  assert.equal(ownedChildren([pane], null, { starter: bot, records: botRecords }).length, 1);
  assert.deepEqual(ownedChildren([pane], null, { starter: { ...bot, generationId: 'generation-2' }, records: botRecords }), []);
  assert.equal(sameStarter(bot, starter), false);
});
async function close({ current = starter, unsaved = [], branch = { ok: true, state: 'integrated' } } = {}) {
  let calls = 0;
  const result = await closeOwnTerminal({ query: pane.id, panes: [pane], owned: ownedChildren([pane], null, { starter: current, records }),
    resolvePane: () => ({ pane }), stateOf: () => 'idle', changes: () => null, unsaved: () => unsaved,
    branchGate: () => branch, record: () => {}, request: async () => { calls++; return { ok: true }; } });
  return { result, calls };
}

test('an outside starter can safely close its own recorded helper', async () => {
  const { result, calls } = await close();
  assert.equal(result.ok, true, result.text); assert.equal(calls, 1);
});
test('a different outside session cannot close that helper', async () => {
  const { result, calls } = await close({ current: { ...starter, pid: 222 } });
  assert.equal(result.ok, false); assert.equal(calls, 0);
});
test('owned helper with unsaved work is refused without a close request', async () => {
  const { result, calls } = await close({ unsaved: ['unfinished.txt'] });
  assert.equal(result.ok, false); assert.match(result.text, /unsaved work/); assert.equal(calls, 0);
});
test('owned helper still passes the existing branch gate', async () => {
  const { result, calls } = await close({ branch: { ok: false, reason: 'branch not joined' } });
  assert.equal(result.ok, false); assert.equal(calls, 0); assert.doesNotMatch(result.text, /did not start/);
});

function temporary(t) { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-starter-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; }
function processFixture(root, pid, parent, exe, args = [exe], ticks = '123') {
  const folder = path.join(root, String(pid)); fs.mkdirSync(folder, { recursive: true });
  const fields = Array(20).fill('0'); fields[0] = 'S'; fields[1] = String(parent); fields[19] = ticks;
  fs.writeFileSync(path.join(folder, 'stat'), `${pid} (test) ${fields.join(' ')}`);
  fs.symlinkSync(exe, path.join(folder, 'exe'));
  fs.writeFileSync(path.join(folder, 'cmdline'), args.join('\0'));
}
test('identity uses the real ancestor lifetime, ignoring supplied pane/session labels and PID reuse', t => {
  const root = temporary(t); fs.mkdirSync(path.join(root, 'sys/kernel/random'), { recursive: true }); fs.writeFileSync(path.join(root, 'sys/kernel/random/boot_id'), 'boot');
  processFixture(root, 10, 1, '/usr/bin/claude'); processFixture(root, 20, 10, '/usr/bin/bash');
  processFixture(root, 11, 1, '/usr/bin/claude'); processFixture(root, 21, 11, '/usr/bin/bash');
  const a = observeStarter({ paneId: 'forged-label', sessionId: 'borrowed' }, { procRoot: root, selfPid: 20 });
  assert.equal(a.pid, 10);
  const b = observeStarter({ paneId: 'forged-label', sessionId: 'borrowed' }, { procRoot: root, selfPid: 21 });
  assert.equal(sameStarter(a, b), false);
  assert.equal(sameStarter(a, { ...a, startTicks: '124' }), false);
  assert.equal(sameStarter(a, { ...a, bootId: 'other-boot' }), false);
});
test('shared app-server and fake provider argv cannot grant ownership', t => {
  const root = temporary(t); fs.mkdirSync(path.join(root, 'sys/kernel/random'), { recursive: true }); fs.writeFileSync(path.join(root, 'sys/kernel/random/boot_id'), 'boot');
  processFixture(root, 10, 1, '/usr/bin/codex', ['codex', 'app-server']); processFixture(root, 20, 10, '/usr/bin/bash');
  assert.equal(observeStarter({}, { procRoot: root, selfPid: 20 }).kind, 'unverified');
  processFixture(root, 30, 1, '/usr/bin/bash', ['claude']);
  assert.equal(observeStarter({}, { procRoot: root, selfPid: 30 }).kind, 'unverified');
});
test('one durable ownership receipt precedes publication and binds only a launch result', t => {
  const root = temporary(t), directory = path.join(root, 'starters');
  const request = { requestId: 'new-request', cwd: root, provider: 'codex', createdAt: 1000, title: 'helper' };
  publishStartedRequest(request, starter, root, { directory });
  const wire = JSON.parse(fs.readFileSync(path.join(root, 'new-request.request.json')));
  assert.equal(wire.starterRef, request.requestId); assert.equal(wire.starter, undefined);
  assert.equal(readStarters({ directory })[0].state, 'pending');
  assert.throws(() => settleStarter(request.requestId, { ok: true, childPaneId: pane.id }, { directory }), /mismatch/);
  assert.throws(() => settleStarter(request.requestId, { requestId: 'another', ok: true, childPaneId: pane.id }, { directory }), /mismatch/);
  assert.throws(() => settleStarter(request.requestId, { requestId: request.requestId, ok: true }, { directory }), /identify/);
  const acknowledgement = { requestId: request.requestId, ok: true, childPaneId: pane.id };
  settleStarter(request.requestId, acknowledgement, { directory, runtimeRunId: 'run-one' });
  settleStarter(request.requestId, acknowledgement, { directory, runtimeRunId: 'run-one' });
  assert.throws(() => settleStarter(request.requestId, acknowledgement, { directory, runtimeRunId: 'replacement' }), /differently/);
  const row = readStarters({ directory })[0];
  assert.equal(row.paneId, pane.id); assert.equal(row.state, 'started');
  assert.deepEqual(row.acknowledgement, acknowledgement);
  assert.throws(() => publishStartedRequest(request, starter, root, { directory }), /exist/i);
  assert.equal(readStarters({ directory }).length, 1);
});
test('interrupted launcher requires an exact native intake binding', t => {
  const root = temporary(t), directory = path.join(root, 'starters');
  const request = { requestId: 'interrupted', cwd: root, provider: 'codex', createdAt: 1000 };
  publishStartedRequest(request, starter, root, { directory });
  const file = path.join(root, 'interrupted.intake.json');
  fs.writeFileSync(file, JSON.stringify({ requestId: request.requestId, request: { ...request, cwd: '/wrong' }, state: 'started', childPaneId: pane.id }), { mode: 0o600 });
  assert.equal(readStarters({ directory })[0].state, 'pending');
  fs.writeFileSync(file, JSON.stringify({ requestId: request.requestId, request, state: 'started', childPaneId: pane.id }));
  assert.equal(readStarters({ directory })[0].paneId, pane.id);
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'interrupted.json'))).state, 'started');
  assert.equal(readStarters({ directory })[0].runtimeRunId, null);
  const current = { ...pane, cwd: root };
  assert.equal(ownedChildren([current], null, { starter, records: readStarters({ directory }) }).length, 1);
  fs.writeFileSync(file, JSON.stringify({ requestId: request.requestId, request, state: 'started', childPaneId: pane.id, runtimeRunId: pane.runtimeRunId,
    helperBoardSession: 'native-board-session', helperBoardClaimStatus: 'claimed' }));
  const recovered = readStarters({ directory });
  assert.equal(ownedChildren([current], null, { starter, records: recovered }).length, 1);
  assert.equal(recovered[0].boardSession, 'native-board-session');
  fs.writeFileSync(file, JSON.stringify({ requestId: request.requestId, request, state: 'started', childPaneId: pane.id, runtimeRunId: 'replacement', helperBoardSession: 'native-board-session', helperBoardClaimStatus: 'claimed' }));
  assert.throws(() => readStarters({ directory }), /Execution identity changed/);
});
test('known replacement runs are refused while older launch replies grant pane ownership', () => {
  assert.deepEqual(ownedChildren([{ ...pane, runtimeRunId: 'replacement' }], null, { starter, records }), []);
  assert.equal(ownedChildren([pane], null, { starter, records: [{ ...records[0], runtimeRunId: null }] }).length, 1);
  assert.deepEqual(ownedChildren([{ ...pane, id: 'terminal-other' }], null, { starter, records: [{ ...records[0], runtimeRunId: null }] }), []);
});
test('self and legacy parent identity require current independently observed provider presence', () => {
  const own = { ...pane, provider: 'claude', providerPresence: { state: 'running', pid: starter.pid, startTime: starter.startTicks, observedAt: 1000 } };
  assert.equal(verifiedStarterPane([own], starter, 1001), pane.id);
  assert.equal(verifiedStarterPane([own], { kind: 'unverified', paneId: pane.id }, 1001), null);
  assert.equal(verifiedStarterPane([own], { ...starter, pid: 999 }, 1001), null);
  assert.equal(verifiedStarterPane([own], starter, 10000), null);
});
test('new receipt prevents a forged parent-pane label from falling back to legacy ownership', () => {
  const p = { ...pane, parentPaneId: 'forged' };
  assert.deepEqual(ownedChildren([p], 'forged', { starter: { ...starter, pid: 999 }, records }), []);
  assert.deepEqual(ownedChildren([pane], null, { starter, records: [] }), []);
});

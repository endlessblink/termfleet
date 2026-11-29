import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as inventory from '../bridge/inventory.mjs';
import { agentInputRequest } from '../bridge/agent-input.mjs';
import { describe as describePane, refreshSendTarget } from '../../scripts/termfleet-team.mjs';

// Lost connection to live helpers, 29 Nov 2026 (Noam R-38082: "צריך לתקן את איבוד הקשר! ... לוודא שזה אף פעם לא קורה!").
// Rule: a starter can always reach a live helper it started; when the identity check truly cannot prove the
// helper, the starter is told at once with the reason and the helper is shown as unreachable, never as idle.
// Fixtures copy the two live specimens read on 29 Nov: Codex 0.164/0.172 first records are ~20-23 KB; the old
// builder's Codex process held 229 open files, 30 threads and 7 conversation files (its own +
// 6 sub-agents); the fresh helper 112 open files and its one conversation.
const HEADER_BYTES = 23000;
const uuid = n => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

function machine(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-helper-reach-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let nextFd = 3;
  const proc = (pid, ppid, name, children, { threads = 1, files = 0, cmdline = `/private/${name}\0` } = {}) => {
    const dir = path.join(root, String(pid));
    fs.mkdirSync(path.join(dir, 'fd'), { recursive: true });
    for (let n = 0; n < threads; n++) {
      const tid = n === 0 ? pid : pid * 1000 + n;
      fs.mkdirSync(path.join(dir, 'task', String(tid)), { recursive: true });
      fs.writeFileSync(path.join(dir, 'task', String(tid), 'children'), n === 0 ? children.join(' ') : '');
    }
    fs.writeFileSync(path.join(dir, 'stat'), `${pid} (${name}) S ${ppid} ${Array(17).fill('0').join(' ')} ${pid}\n`);
    fs.writeFileSync(path.join(dir, 'cmdline'), cmdline);
    for (let n = 0; n < files; n++) fs.symlinkSync('/dev/null', path.join(dir, 'fd', String(nextFd++)));
  };
  const conversation = (pid, id, parent = null, extra = {}) => {
    const file = path.join(root, `rollout-2026-11-29T00-00-00-${id}.jsonl`);
    const meta = { type: 'session_meta', payload: { id, ...(parent ? { parent_thread_id: parent } : {}), ...extra, instructions: '' } };
    meta.payload.instructions = 'x'.repeat(Math.max(0, HEADER_BYTES - JSON.stringify(meta).length));
    fs.writeFileSync(file, JSON.stringify(meta) + '\n' + JSON.stringify({ type: 'private body' }) + '\n');
    fs.symlinkSync(file, path.join(root, String(pid), 'fd', String(nextFd++)));
  };
  const look = (pane, pid, budget) => inventory.observeProviderPresence(pane,
    { pid, runtimeRunId: pane.runtimeRunId, alive: true }, { procRoot: root, ...(budget ? { budget } : {}) });
  return { proc, conversation, look };
}

const helper = (id, sessionId) => ({ id, provider: 'codex', sessionId, runtimeRunId: `run-${id}`, project: 'coach-record',
  alive: true, connection: 'available', processState: 'running', turn: 'idle', live: 'idle' });

test('a helper with many sub-agents never makes the next helper unreachable in the same fleet look', t => {
  const m = machine(t);
  const old = helper('old-builder', uuid(1)), fresh = helper('fresh-helper', uuid(2));
  // Old builder: Node launcher -> native Codex (7 conversation files) -> code-mode host, as read from /proc.
  m.proc(100, 1, 'node', [101], { threads: 7, files: 20, cmdline: 'node\0/private/bin/codex\0--no-daemon\0' });
  // Its sub-agents' tool processes under the native Codex, sized so this check costs what the live one did
  // on 29 Nov (3942 of the look's 4096 work units; the fresh helper's alone 972).
  const tools = Array.from({ length: 61 }, (_, n) => 1000 + n);
  m.proc(101, 100, 'codex', [102, ...tools], { threads: 30, files: 222 }); m.proc(102, 101, 'codex-code-mode-host', [], { threads: 18, files: 9 });
  for (const pid of tools) m.proc(pid, 101, 'tool-server', [], { threads: 7 + (pid % 2) });
  m.conversation(101, old.sessionId);
  for (let n = 0; n < 6; n++) m.conversation(101, uuid(10 + n), old.sessionId, { source: { subagent: 'thread_spawn' } });
  // Fresh helper: native Codex started directly (one conversation file) -> code-mode host.
  const freshTools = Array.from({ length: 22 }, (_, n) => 3000 + n);
  m.proc(200, 1, 'codex', [201, ...freshTools], { threads: 39, files: 111 }); m.proc(201, 200, 'codex-code-mode-host', [], { threads: 19, files: 9 });
  for (const pid of freshTools) m.proc(pid, 200, 'tool-server', [], { threads: 8 });
  m.conversation(200, fresh.sessionId);
  // reconcileLivePanes hands every pane of one look the same budget, in map order. The time limit here is
  // generous on purpose: this checks the work counter, not the speed of the test machine.
  const budget = { deadline: Date.now() + 10_000, remaining: 4096 };
  assert.equal(m.look(old, 100, budget).state, 'running');
  const presence = m.look(fresh, 200, budget);
  assert.equal(presence.state, 'running', `fresh helper was ${presence.state} (${presence.reason || 'no reason'})`);
  assert.equal(agentInputRequest({ ...fresh, providerPresence: presence }, 'hello').sessionId, fresh.sessionId);
});

test('a sub-agent of a sub-agent (Codex guardian) is named plainly and not typed into, as the terminal service refuses it', t => {
  const m = machine(t);
  const pane = helper('old-builder', uuid(1)), child = uuid(20), guardian = uuid(21);
  m.proc(100, 1, 'bash', [101]); m.proc(101, 100, 'codex', []);
  m.conversation(101, pane.sessionId);
  m.conversation(101, child, pane.sessionId, { source: { subagent: { thread_spawn: { depth: 1 } } } });
  m.conversation(101, guardian, child, { source: { subagent: { other: 'guardian' } } });
  const presence = m.look(pane, 100);
  // Second round, 29 Nov: accepting it here while the terminal service (pty.rs) refused it made the bridge call
  // the old builder reachable. Both checks widen together (Antigravity request 7).
  assert.equal(presence.state, 'hosted');
  assert.equal(presence.reason, 'nested-sub-agent');
  assert.throws(() => agentInputRequest({ ...pane, providerPresence: presence }, 'hello'), error => /sub-agent of its own/.test(error.reason));
});

test('a conversation whose parents never lead to the helper stays foreign: not typed into, and the reason is plain', t => {
  const m = machine(t);
  const pane = helper('h', uuid(1)), stranger = uuid(30), strangerChild = uuid(31);
  m.proc(100, 1, 'bash', [101]); m.proc(101, 100, 'codex', []);
  m.conversation(101, pane.sessionId);
  m.conversation(101, stranger);
  m.conversation(101, strangerChild, stranger);
  const presence = m.look(pane, 100);
  assert.equal(presence.state, 'hosted');
  assert.throws(() => agentInputRequest({ ...pane, providerPresence: presence }, 'hi'), error =>
    error.message === 'Exact supported agent input identity is unavailable; nothing was sent.'
    && /conversation that is not this helper/.test(error.reason));
});

test('a check that runs out of work is told with its reason, never a bare "unknown"', t => {
  const m = machine(t);
  const pane = helper('h', uuid(1));
  m.proc(100, 1, 'bash', [101]); m.proc(101, 100, 'codex', []);
  m.conversation(101, pane.sessionId);
  const presence = m.look(pane, 100, { deadline: Date.now() + 10_000, remaining: 3 });
  assert.equal(presence.state, 'unknown');
  assert.equal(presence.reason, 'work-limit');
  assert.throws(() => agentInputRequest({ ...pane, providerPresence: presence }, 'hi'), error => /work limit/.test(error.reason));
});

test('the starter sees an unreachable helper as unreachable with the reason, never as idle', async () => {
  const pane = { ...helper('h', uuid(1)), providerPresence: { state: 'hosted', reason: 'foreign-conversation',
    provider: 'codex', sessionId: uuid(1), runtimeRunId: 'run-h', rootPid: 100, pid: 101, rootStartTime: '100', startTime: '101' } };
  const shown = describePane(pane, null);
  assert.match(shown, /unreachable/);
  assert.match(shown, /conversation that is not this helper/);
  assert.doesNotMatch(shown, /· idle/);
  await assert.rejects(refreshSendTarget(pane, async () => [pane]), error =>
    /original agent connection/.test(error.message) && /Why: .*conversation that is not this helper/.test(error.message));
});

test('a reachable helper is shown with its plain state and sends', async () => {
  const pane = { ...helper('h', uuid(1)), providerPresence: { state: 'running', provider: 'codex', sessionId: uuid(1),
    runtimeRunId: 'run-h', rootPid: 100, pid: 101, rootStartTime: '100', startTime: '101' } };
  assert.match(describePane(pane, null), /· idle/);
  assert.equal(await refreshSendTarget(pane, async () => [pane]), pane);
});

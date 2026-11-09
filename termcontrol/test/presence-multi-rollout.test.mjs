import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as inventory from '../bridge/inventory.mjs';
import { projectPaneLiveness } from '../bridge/liveness.mjs';
import { agentInputRequest } from '../bridge/agent-input.mjs';

// S2.90 — a finished Codex helper holds its own conversation file plus its sub-conversations'.
// It is alive and its own: never "Connection unknown", and still never typed into.
const sessionId = '11111111-1111-4111-8111-111111111111';
const sub = '33333333-3333-4333-8333-333333333333';
const pane = { id: 'helper', provider: 'codex', sessionId, turn: 'idle', live: 'idle' };
const life = { pid: 100, runtimeRunId: 'run-a', processState: 'running', alive: true, exited: false, producing: false };

function build(t, ids) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-multi-rollout-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const proc = (pid, ppid, name, children) => {
    const dir = path.join(root, String(pid));
    fs.mkdirSync(path.join(dir, 'task', String(pid)), { recursive: true });
    fs.mkdirSync(path.join(dir, 'fd'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'stat'), `${pid} (${name}) S ${ppid} ${Array(17).fill('0').join(' ')} ${pid}\n`);
    fs.writeFileSync(path.join(dir, 'cmdline'), `/private/${name}\0`);
    fs.writeFileSync(path.join(dir, 'task', String(pid), 'children'), children.join(' '));
  };
  proc(100, 1, 'bash', [101]);
  proc(101, 100, 'codex', []);
  ids.forEach((id, n) => {
    const file = path.join(root, `rollout-2026-11-04T00-00-00-${id}.jsonl`);
    fs.writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { id } }) + '\n');
    fs.symlinkSync(file, path.join(root, '101', 'fd', String(8 + n)));
  });
  return () => inventory.observeProviderPresence(pane, life, { procRoot: root });
}

test('own conversation among sub-conversations is hosted, not unknown', t => {
  const observe = build(t, [sessionId, sub]);
  assert.equal(observe().state, 'hosted');
});

test('several conversations without the pane\'s own stay unknown', t => {
  const observe = build(t, [sub, '44444444-4444-4444-8444-444444444444']);
  assert.equal(observe().state, 'unknown');
});

test('a hosted pane is not unknown in the header and cannot be typed into', t => {
  const presence = build(t, [sessionId, sub])();
  const now = presence.observedAt;
  const projected = projectPaneLiveness({ ...pane, providerPresence: presence },
    { reachable: true, now, byId: new Map([[pane.id, life]]) });
  assert.notEqual(projected.turn, 'unknown');
  assert.equal(projected.alive, true);
  assert.throws(() => agentInputRequest({ ...pane, runtimeRunId: 'run-a', providerPresence: presence }, 'hi'));
});

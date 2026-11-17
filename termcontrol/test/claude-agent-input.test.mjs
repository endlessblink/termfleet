import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as inventory from '../bridge/inventory.mjs';
import { agentInputRequest } from '../bridge/agent-input.mjs';

// S2.88 — each supported agent has its own identity proof, and input is refused only when that
// proof fails. A Claude terminal is proven by its process id, its start time and its conversation id,
// all three read from the record Claude Code writes for its own process.
const sessionId = '22222222-2222-4222-8222-222222222222';
const other = '55555555-5555-4555-8555-555555555555';
const pane = { id: 'pane', provider: 'claude', sessionId, runtimeRunId: 'run-a', turn: 'idle', live: 'idle' };
const life = { pid: 100, runtimeRunId: 'run-a', processState: 'running', alive: true, exited: false, producing: false };

/** A fake process tree (bash 100 -> claude 101) and a fake folder of Claude's per-process records. */
function build(t, record) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-claude-input-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const procRoot = path.join(root, 'proc'), claudeSessions = path.join(root, 'sessions');
  fs.mkdirSync(claudeSessions, { recursive: true });
  const proc = (pid, ppid, name, children) => {
    const dir = path.join(procRoot, String(pid));
    fs.mkdirSync(path.join(dir, 'task', String(pid)), { recursive: true });
    fs.mkdirSync(path.join(dir, 'fd'), { recursive: true });
    // The last field is the start time; here it is the process id itself.
    fs.writeFileSync(path.join(dir, 'stat'), `${pid} (${name}) S ${ppid} ${Array(17).fill('0').join(' ')} ${pid}\n`);
    fs.writeFileSync(path.join(dir, 'cmdline'), `/private/${name}\0`);
    fs.writeFileSync(path.join(dir, 'task', String(pid), 'children'), children.join(' '));
  };
  proc(100, 1, 'bash', [101]);
  proc(101, 100, 'claude', []);
  if (record) fs.writeFileSync(path.join(claudeSessions, '101.json'), JSON.stringify(record));
  return { root, observe: () => inventory.observeProviderPresence(pane, life, { procRoot, claudeSessions }) };
}

/** Run one send in a child process whose terminal service is a stub that records every write. */
function send(t, root, candidate, call, mode = 'ok') {
  const trace = path.join(root, 'writes.jsonl'), loader = path.join(root, 'loader.mjs'), script = path.join(root, 'run.mjs');
  fs.writeFileSync(loader, `export async function load(url,ctx,next){if(url.endsWith('/scripts/termfleetctl.mjs'))return {format:'module',shortCircuit:true,source:\`import fs from 'node:fs';export const defaultDaemonSocket=()=>'/private';export const requestDaemon=async req=>{if(req.type==='listSessions')return {ok:true,value:{sessions:[{id:'pane'}]}};fs.appendFileSync(process.env.FIXTURE_TRACE,JSON.stringify(req)+String.fromCharCode(10));return process.env.FIXTURE_MODE==='refuse'?{ok:true,value:{type:'error',message:'agent_input_existing_shared_shell_unsupported'}}:{ok:true,value:{ok:true}};};\`};return next(url,ctx);}`);
  fs.writeFileSync(script, `import {sendKey,sendToPane} from ${JSON.stringify(new URL('../bridge/send.mjs', import.meta.url).href)};console.log(JSON.stringify(await ${call[0]}(${JSON.stringify(candidate)},${JSON.stringify(call[1])})));`);
  const result = spawnSync(process.execPath, ['--experimental-loader', loader, script], { encoding: 'utf8', env: { ...process.env, FIXTURE_TRACE: trace, FIXTURE_MODE: mode, TC_CONFIG_DIR: path.join(root, 'config') } });
  assert.equal(result.status, 0, result.stderr);
  return { result: JSON.parse(result.stdout), writes: fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [] };
}

test('a Claude terminal whose process, start time and conversation all match is recognised as running', t => {
  const presence = build(t, { pid: 101, sessionId, procStart: '101' }).observe();
  assert.equal(presence.state, 'running');
  assert.equal(presence.pid, 101);
  assert.equal(presence.startTime, '101');
  assert.equal(presence.rootPid, 100);
  assert.equal(presence.rootStartTime, '100');
  assert.equal(presence.provider, 'claude');
  assert.equal(presence.sessionId, sessionId);
  assert.equal(presence.runtimeRunId, 'run-a');
});

test('a record with another start time is not proof', t => {
  assert.notEqual(build(t, { pid: 101, sessionId, procStart: '999' }).observe().state, 'running');
});

test('a record for another conversation is not proof', t => {
  assert.notEqual(build(t, { pid: 101, sessionId: other, procStart: '101' }).observe().state, 'running');
});

test('a record that names another process is not proof', t => {
  assert.notEqual(build(t, { pid: 202, sessionId, procStart: '101' }).observe().state, 'running');
});

test('no record at all is not proof', t => {
  assert.notEqual(build(t, null).observe().state, 'running');
});

test('a Claude terminal without proof is refused before anything is written', t => {
  const { root, observe } = build(t, null);
  const unproven = { ...pane, providerPresence: observe() };
  assert.throws(() => agentInputRequest(unproven, 'hi'));
  assert.throws(() => agentInputRequest({ ...pane, providerPresence: undefined }, 'hi'));
  const { result, writes } = send(t, root, { ...pane, providerPresence: undefined }, ['sendToPane', 'Private message']);
  assert.deepEqual(writes, []);
  assert.ok(result.error);
  assert.equal(result.notSent, true);
  assert.notEqual(result.uncertain, true);
});

test('a key pressed for a proven Claude terminal reaches that terminal as ordinary input', t => {
  const { root, observe } = build(t, { pid: 101, sessionId, procStart: '101' });
  const { result, writes } = send(t, root, { ...pane, providerPresence: observe() }, ['sendKey', 'enter']);
  assert.equal(result.ok, true);
  assert.deepEqual(writes, [{ type: 'writeSession', id: 'pane', data: '\r' }]);
});

test('a refusal from the terminal service is reported with its reason and as not sent', t => {
  const { root } = build(t, null);
  const codex = { id: 'pane', provider: 'codex', sessionId: 'session', runtimeRunId: 'run', providerPresence: { state: 'running', rootPid: 20, rootStartTime: '100', pid: 21, startTime: '101', provider: 'codex', sessionId: 'session', runtimeRunId: 'run', observedAt: Date.now() } };
  const { result, writes } = send(t, root, codex, ['sendToPane', 'Private message'], 'refuse');
  assert.equal(writes.length, 1);
  assert.match(String(result.error), /agent_input_existing_shared_shell_unsupported/);
  assert.equal(result.notSent, true);
  assert.notEqual(result.uncertain, true);
});

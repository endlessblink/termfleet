import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Lost connection, second round (29 Nov, after release unify-c5d64d1586). The real send to the old builder failed
// one layer down: the bridge's own check had learned to count a sub-agent's sub-agent (Codex's guardian) as the
// helper's, the terminal service had not, and it refused with the bare code agent_input_session_changed while
// `termfleet-team list` still showed the helper as idle.
// Rule: the bridge never calls a helper reachable that the terminal service will refuse; a starter is told before
// anything is typed, in plain words, and sees the helper as unreachable. When the service itself refuses, its code
// is put into words too. These run the REAL `termfleet-team send` and `list` commands, with the real identity check
// over a stand-in process tree shaped like the old builder, and the bridge's real send; only the terminal service is a
// recording stand-in.
const main = '01a2242b-5e24-72e0-90f1-1412c908f2f1', sub = '01a2275c-8a48-74a0-a406-dbd27d933dec',
  guardian = '01a2275c-8a87-7b73-a37d-bf81f6c3d29a', sibling = '01a2242d-7a8c-7ad0-b10e-930289f4fe81';
const repo = new URL('../../', import.meta.url).pathname;
const href = rel => new URL(rel, 'file://' + repo).href;

function standIn(root, conversations) {
  const proc = path.join(root, 'proc');
  const make = (pid, ppid, name, children, cmdline) => {
    const dir = path.join(proc, String(pid));
    fs.mkdirSync(path.join(dir, 'task', String(pid)), { recursive: true });
    fs.mkdirSync(path.join(dir, 'fd'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'task', String(pid), 'children'), children.join(' '));
    fs.writeFileSync(path.join(dir, 'stat'), `${pid} (${name}) S ${ppid} ${Array(17).fill('0').join(' ')} ${pid}\n`);
    fs.writeFileSync(path.join(dir, 'cmdline'), cmdline);
  };
  // Node launcher -> native Codex holding the conversation files, as on the live old builder.
  make(100, 1, 'node', [101], 'node\0/private/bin/codex\0--no-daemon\0');
  make(101, 100, 'codex', [], '/private/bin/codex\0--no-daemon\0');
  conversations.forEach(([id, parent], n) => {
    const file = path.join(root, `rollout-2026-11-29T14-51-45-${id}.jsonl`);
    fs.writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { id, ...(parent ? { parent_thread_id: parent } : {}) } }) + '\n{"private":true}\n');
    fs.symlinkSync(file, path.join(proc, '101', 'fd', String(20 + n)));
  });
  return proc;
}

function run(t, { conversations, service = 'accepts', command = 'send' }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-reach-service-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const procRoot = standIn(root, conversations), trace = path.join(root, 'effects.jsonl');
  const stub = path.join(root, 'fleet-stub.mjs'), loader = path.join(root, 'loader.mjs');
  // The pane list comes from the real identity check over the stand-in tree, then the real liveness projection.
  fs.writeFileSync(stub, `import fs from 'node:fs';
import { observeProviderPresence } from ${JSON.stringify(href('termcontrol/bridge/inventory.mjs'))};
import { projectPaneLiveness } from ${JSON.stringify(href('termcontrol/bridge/liveness.mjs'))};
export const fleetPanes = async () => {
  const life = { pid: 100, runtimeRunId: 'run', alive: true, exited: false, processState: 'running', producing: false };
  const pane = { id: 'worker', provider: 'codex', sessionId: ${JSON.stringify(main)}, runtimeRunId: 'run', cwd: '/', project: 'coach-record', turn: 'idle', live: 'idle' };
  const presence = observeProviderPresence(pane, life, { procRoot: ${JSON.stringify(procRoot)} });
  return [projectPaneLiveness({ ...pane, providerPresence: presence }, { reachable: true, now: presence.observedAt, byId: new Map([['worker', life]]) })];
};
export const waitForReply = async () => ({ error: 'Timed out' });
// The terminal service stand-in: it lists the one live terminal and records every input it is asked to type.
export const requestDaemon = async req => {
  if (req.type === 'listSessions') return { ok: true, value: { sessions: [{ id: 'worker', pid: 100, runtimeRunId: 'run', lastExit: null, scrollbackBytes: 10 }] } };
  if (!/^write/.test(req.type)) return { ok: true, value: { ok: true } };
  fs.appendFileSync(${JSON.stringify(trace)}, JSON.stringify({ effect: 'input', type: req.type, data: req.data }) + '\\n');
  return { ok: true, value: ${JSON.stringify(service)} === 'refuses' ? { ok: false, error: 'agent_input_session_changed' } : { ok: true } };
};
`);
  const from = JSON.stringify(JSON.stringify('file://' + stub));
  fs.writeFileSync(loader, `const stub=${from};
export async function load(url,ctx,next){let code;
    const original='export * from '+JSON.stringify(url+'?fixture')+';';
    if(url.endsWith('/scripts/termfleet-child.mjs'))code=original+'export const resolveCaller=()=>({kind:"terminal",paneId:"sender"});';
    if(url.endsWith('/scripts/lib/bot-caller.mjs'))code=original+'export const resolveBotCaller=()=>null;';
    if(url.endsWith('/termcontrol/bridge/orchestrate.mjs'))code=original+'export { fleetPanes, waitForReply } from '+stub+';';
    if(url.endsWith('/scripts/termfleetctl.mjs'))code=original+'export { requestDaemon } from '+stub+';';
    if(url.endsWith('/termcontrol/bridge/liveness.mjs'))code=original+'export const screenOf=async()=>"fixture idle prompt";';
    if(url.endsWith('/termcontrol/bridge/delivery.mjs'))code=original+'export const trustDecision=()=>null;';
    return code?{format:'module',shortCircuit:true,source:code}:next(url,ctx);
  }`);
  const args = command === 'send' ? ['send', 'worker', 'One harmless line', '--no-req', '--observe'] : ['list'];
  const result = spawnSync(process.execPath, ['--experimental-loader', loader, path.join(repo, 'scripts/termfleet-team.mjs'), ...args],
    { encoding: 'utf8', timeout: 15000, env: { ...process.env, XDG_DATA_HOME: path.join(root, 'data'), TC_CONFIG_DIR: path.join(root, 'config'),
      TERMFLEET_REQ_DIR: path.join(root, 'req') } });
  const effects = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  return { ...result, effects, said: `${result.stdout}\n${result.stderr}` };
}

const oldBuilder = [[main, null], [sub, main], [sibling, main], [guardian, sub]];

test('a helper whose sub-agent started its own sub-agent: nothing is typed, the starter is told why in plain words', t => {
  const result = run(t, { conversations: oldBuilder });
  assert.deepEqual(result.effects, [], 'the terminal service would refuse this helper, so not one key may be sent');
  assert.notEqual(result.status, 0, result.said);
  assert.match(result.said, /NOT sent/);
  assert.match(result.said, /sub-agents started a sub-agent of its own/);
});

test('the same helper is listed as unreachable with that reason, never as idle', t => {
  const result = run(t, { conversations: oldBuilder, command: 'list' });
  assert.equal(result.status, 0, result.said);
  assert.match(result.said, /codex · unreachable \(one of its sub-agents started a sub-agent of its own/);
  assert.doesNotMatch(result.said, /codex · idle/);
});

test('when the terminal service refuses anyway, the starter reads the refusal in words, with the code kept', t => {
  const result = run(t, { conversations: [[main, null], [sub, main]], service: 'refuses' });
  assert.notEqual(result.status, 0, result.said);
  assert.match(result.said, /NOT sent.*: the helper cannot be reached: the terminal service found a conversation/);
  assert.match(result.said, /agent_input_session_changed/);
  assert.match(result.said, /Nothing was typed into it/);
});

test('a helper with only direct sub-agents is still reached through the real send path', t => {
  const result = run(t, { conversations: [[main, null], [sub, main], [sibling, main]] });
  assert.ok(result.effects.some(e => e.effect === 'input' && e.type === 'writeAgentSession'), result.said);
  assert.doesNotMatch(result.said, /NOT sent/);
});

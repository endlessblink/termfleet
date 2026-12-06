// TF-231 reopened (6 Dec 2026, Noam's phone, Income-Zen): every tap on a folder-trust card answered "Exact supported agent input
// identity is unavailable; nothing was sent." Cause: the start-screen input check (agent-input.mjs) demanded process details that
// the inventory (observeProviderPresence) only gathered once a conversation existed, and a helper stuck on its start screen never
// has one. This test uses no stand-in for either check: a real process shaped like a TermFleet-launched Codex helper, the real
// observation over /proc, the real card from the real screen text, the real answerScreenChoice and its real default write, with
// only the terminal service's socket replaced by a recorder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

const FOLDER = '/home/endlessblink/TermFleet/bots/Income-Zen';
// The exact screen of 6 Dec 2026 (startup-watch.jsonl).
const TODAY = ['Folder access', FOLDER,
  'Trust this folder? Codex can read, edit, and run files here, subject to your permission settings. Folder settings can run code',
  'automatically, even without a model request. Continue only if you trust these files. Your trust decision will be saved.',
  '› 1. Trust and continue', '2. Back to Agent Command Center', 'enter continue · esc back'].join('\n');

async function world(t) {
  const root = fs.mkdtempSync('/tmp/tf-trust-');
  const socket = path.join(root, 'd.sock'), writes = [];
  const service = net.createServer({ allowHalfOpen: true }, (conn) => { let raw = ''; conn.on('data', (c) => { raw += c; }); conn.on('end', () => {
    let request = {}; try { request = JSON.parse(raw); } catch { /* not a request */ }
    if (/^write/.test(request.type || '')) writes.push(request);
    conn.end(JSON.stringify({ ok: true, type: request.type }));
  }); });
  await new Promise((resolve) => service.listen(socket, resolve));
  process.env.TERMFLEET_DAEMON_SOCKET = socket;
  // A process the bridge recognises as this pane's Codex agent: started through node from a file named `codex`, no conversation file open.
  const bin = path.join(root, 'codex'); fs.writeFileSync(bin, 'setInterval(() => {}, 1e6);\n');
  const id = 'terminal-trust-real-gate';
  const agent = spawn(process.execPath, [bin], { env: { ...process.env, TERMFLEET_PANE_ID: id }, stdio: 'ignore' });
  await new Promise((resolve) => setTimeout(resolve, 150));
  t.after(() => { agent.kill('SIGKILL'); service.close(); delete process.env.TERMFLEET_DAEMON_SOCKET; fs.rmSync(root, { recursive: true, force: true }); });
  const { observeProviderPresence } = await import('../bridge/inventory.mjs');
  const { screenPromptAsk } = await import('../bridge/asks.mjs');
  const { answerScreenChoice } = await import('../bridge/send.mjs');
  const helper = ({ launched = true } = {}) => {
    const life = { pid: agent.pid, runtimeRunId: 'run-1', alive: true, managedAgentProvider: launched ? 'codex' : null };
    const pane = { id, provider: 'codex', project: 'Income-Zen', cwd: FOLDER, sessionId: null, runtimeRunId: 'run-1', managedAgentProvider: life.managedAgentProvider };
    return { ...pane, providerPresence: observeProviderPresence(pane, life) };
  };
  const press = (pane, key) => {
    const prompt = screenPromptAsk(pane, TODAY);
    assert.ok(prompt, 'the trust screen is read as a card');
    let screen = TODAY; const before = writes.length;
    return answerScreenChoice(pane, prompt, key, { live: async () => new Set([pane.id]), pause: async () => {}, record: () => {},
      // The terminal moves on once a key has reached it.
      screen: async () => (writes.length > before ? 'Working (0s • esc to interrupt)' : screen) });
  };
  return { writes, helper, press, agent };
}

test('a TermFleet-launched helper stuck on the trust screen is provable, and "Trust and continue" reaches its terminal', async (t) => {
  const w = await world(t), pane = w.helper();
  const p = pane.providerPresence;
  assert.equal(p.state, 'starting', `the inventory proves a helper that has not begun (presence: ${JSON.stringify(p)})`);
  assert.equal(p.pid, w.agent.pid);
  assert.match(String(p.startTime || ''), /^\d+$/);
  assert.match(String(p.rootStartTime || ''), /^\d+$/);
  const result = await w.press(pane, '1');
  assert.equal(result.ok, true, `the tap is accepted (result: ${JSON.stringify(result)})`);
  assert.equal(w.writes.length, 1, 'exactly one key reached the terminal service');
  assert.deepEqual({ type: w.writes[0].type, kind: w.writes[0].menu_kind, data: w.writes[0].data, pid: w.writes[0].provider_pid },
    { type: 'writeStartupMenuInput', kind: 'folder-trust', data: '1', pid: w.agent.pid });
});

test('"Back" reaches the terminal too, and ordinary typing into a helper that has not begun stays refused', async (t) => {
  const w = await world(t), pane = w.helper();
  const result = await w.press(pane, '2');
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(w.writes.at(-1)?.data, '2');
  const { inputReach, agentInputRequest } = await import('../bridge/agent-input.mjs');
  assert.equal(inputReach(pane).ok, false, 'a starting helper is never "running"');
  assert.throws(() => agentInputRequest(pane, 'free text'), /nothing was sent/);
});

test('a refused tap carries its reason code and plain words to the card; nothing is typed', async (t) => {
  const w = await world(t), pane = w.helper({ launched: false });
  const result = await w.press(pane, '1');
  assert.equal(result.ok, undefined);
  assert.equal(result.notSent, true);
  assert.equal(result.code, 'missing-launch-provenance', `the reason code reaches the caller (result: ${JSON.stringify(result)})`);
  assert.match(String(result.reason || ''), /not started by TermFleet/);
  assert.equal(w.writes.length, 0, 'nothing reached the terminal');
});

test('"Stop this helper" leaves one line in the owning bot\'s chat saying it was stopped', async (t) => {
  const os = await import('node:os');
  const { Bots } = await import('../bridge/bots.mjs');
  const root = fs.mkdtempSync('/tmp/tf-trust-stop-'), home = path.join(root, 'home');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) { fs.mkdirSync(path.join(home, dir), { recursive: true }); fs.writeFileSync(path.join(home, dir, file), '{}'); }
  fs.writeFileSync(path.join(root, 'daemon.sock'), '');
  const bots = new Bots({ dir: path.join(root, 'bots'), checks: { home, socket: path.join(root, 'daemon.sock') }, notify: () => {}, run: async () => ({ text: 'ok' }) });
  const { bot } = bots.create({ name: 'Stop fixture', cwd: os.tmpdir() });
  bots.append(bot.id, { role: 'operator', origin: 'owner', text: 'תכין לי שלושה עיצובים' });
  bots.append(bot.id, { role: 'terminal-ask', pane: 'terminal-stopped-helper', askId: 'codex::prompt:Trust this folder?', label: 'נועם: "יותר ריווח". Own ONLY a NEW spaced preview copy', text: 'Trust this folder?', options: [] });
  const mod = await import('../bridge/helper-stop-note.mjs').catch(() => ({}));
  assert.equal(typeof mod.noteHelperStopped, 'function', 'the stop has a line to leave');
  mod.noteHelperStopped(bots, 'terminal-stopped-helper'); mod.noteHelperStopped(bots, 'terminal-stopped-helper');
  const lines = bots.messages(bot.id).filter((m) => m.role === 'note' && m.helperStoppedPane === 'terminal-stopped-helper');
  assert.equal(lines.length, 1, 'said once');
  assert.match(lines[0].text, /עצרת את העוזר/);
  assert.match(lines[0].text, /יותר ריווח/);
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /if \(result\?\.stopped\) \{ try \{ noteHelperStopped\(bots, fresh\.id\)/, 'the send door calls it after a successful stop');
});

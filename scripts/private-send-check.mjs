#!/usr/bin/env node
// The real send into a terminal, proven privately (manager, 26 Nov: before any step of the send door touches a real send).
// A private terminal service (the installed one, run with its own socket, home and data; headless), a private bridge with a
// stand-in bot, and a stand-in Codex helper launched by the service as a managed agent that keeps the record Codex keeps. Then the
// real helper command sends into it. Nothing here touches Noam's terminals, his bridge, his chats or any cloud model.
//   1. A plain send reaches the helper, and the command reads it as received from the helper's own record.
//   2. A bot's send goes through the bridge: its delivery entry is asked, then received, proven by that record.
//   3. When the helper has finished (its process ended), a send is refused with its reason stored, and nothing is typed or resent.
//   4. The conversation's writer lock is held while the helper runs and released when it ends (the one-writer rule's evidence).
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { enterPrivateHarness } from './lib/private-process-boundary.mjs';
import { seedPrivateMoveFixture } from './lib/private-move-fixture.mjs';

// The installed terminal service lives under the real home, which the private boundary hides: a copy goes into the private folder
// first (outside the boundary), and the check runs that copy.
if (!process.env.TF_PRIVATE_PROCESS_ROOT) {
  const installed = fs.realpathSync(process.env.TF_TERMINAL_SERVICE_BIN || path.join(os.userInfo().homedir, '.local/bin/termfleet'));
  const outer = fs.mkdtempSync('/tmp/tf-send-');
  try {
    fs.mkdirSync(path.join(outer, 'service'), { mode: 0o700 }); fs.copyFileSync(installed, path.join(outer, 'service', 'termfleet')); fs.chmodSync(path.join(outer, 'service', 'termfleet'), 0o700);
    if (process.env.TF_TERMINAL_SERVICE_BIN) fs.writeFileSync(path.join(outer, 'service', 'changed'), installed); // a privately built service: the send-door proof runs too
    process.env.TF_PRIVATE_PROCESS_ROOT = outer;
    enterPrivateHarness('tf-send-');
  } finally { fs.rmSync(outer, { recursive: true, force: true }); }
  process.exit(process.exitCode ?? 1);
}
const root = enterPrivateHarness('tf-send-');
if (!root) process.exit(process.exitCode ?? 1);
const service = path.join(root, 'service', 'termfleet'), changed = fs.existsSync(path.join(root, 'service', 'changed'));
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// The Claude fixture bot: a Codex bot's owner-message turn allows only the owner dispatch, which the send door will take up.
const BOT = '6986898abbcb', PANE = 'terminal-00000000-0000-4000-8000-0000000000aa-0000-4000-8000-0000000000aa';
const log = (s) => console.log(s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (name, cond, detail) => { if (!cond) throw new Error(`FAILED: ${name} ${detail ? JSON.stringify(detail).slice(0, 900) : ''}`); log(`ok   ${name}`); };
let b, daemon, ok = false;
try {
  if (!fs.existsSync(service)) throw new Error(`The terminal service is not installed at ${service}.`);
  const { movedBotBridge, until } = await import(pathToFileURL(path.join(repo, 'scripts/lib/moved-bot-bridge.mjs')).href);
  const { chatStore, parseLines } = await import(pathToFileURL(path.join(repo, 'termcontrol/bridge/chat-store.mjs')).href);
  seedPrivateMoveFixture(root, BOT);
  b = await movedBotBridge({ root, id: BOT, claude: true });
  // The stand-in helper is named codex in its own folder, on the service's path only (the bot's own stand-in is the other codex).
  const helperBin = path.join(root, 'helperbin'), helper = path.join(helperBin, 'codex'), state = path.join(root, 'helper-state.jsonl');
  fs.mkdirSync(helperBin, { recursive: true, mode: 0o700 });
  fs.writeFileSync(helper, `#!${process.execPath}\n${fs.readFileSync(path.join(repo, 'scripts/lib/private-send-helper.cjs'), 'utf8')}`, { mode: 0o700 });
  const runtime = b.env.XDG_RUNTIME_DIR, socket = path.join(runtime, 'terminal-workspace', 'daemon.sock');
  b.env.TERMFLEET_DAEMON_SOCKET = socket; // the bridge, the bot's turns and the helper command all talk to the private service
  const serviceLog = fs.openSync(path.join(root, 'service.log'), 'w');
  daemon = spawn(service, ['--terminal-workspace-daemon'], { env: { ...b.env, PATH: `${helperBin}:/usr/bin:/bin`, HELPER_STATE: state }, stdio: ['ignore', serviceLog, serviceLog] });
  await until('private terminal service', () => fs.existsSync(socket), 15000);
  const request = (payload) => new Promise((resolve, reject) => { const s = net.createConnection(socket); let out = ''; s.setEncoding('utf8'); s.on('data', (c) => (out += c)); s.on('end', () => { try { resolve(JSON.parse(out)); } catch { reject(new Error(out)); } }); s.on('error', reject); s.end(JSON.stringify(payload)); });
  const started = await request({ type: 'ensureManagedAgentSession', id: PANE, cwd: root, launch: { version: 1, provider: 'codex', task: 'Private send check task.', model: null } });
  step('the private service launches the stand-in helper as a managed agent', started?.id === PANE, started);
  const helperRun = await until('helper ready', () => { try { return fs.readFileSync(state, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1); } catch { return null; } }, 15000);
  const conversation = helperRun.started, home = b.env.HOME;
  const status = path.join(b.env.XDG_DATA_HOME, 'terminal-workspace', 'agent-status');
  fs.mkdirSync(status, { recursive: true });
  fs.writeFileSync(path.join(status, `pane-${PANE}.json`), JSON.stringify({ paneId: PANE, source: 'codex', sessionId: conversation, cwd: root, updatedAt: Date.now(), state: 'idle' }));
  const lock = path.join(home, '.codex', 'thread-writer-locks', `${conversation}.lock`);
  const holdsLock = (pid) => { try { return fs.readdirSync(`/proc/${pid}/fd`).some((fd) => { try { return fs.readlinkSync(`/proc/${pid}/fd/${fd}`) === lock; } catch { return false; } }); } catch { return false; } };
  step('the conversation writer lock is held while the helper runs', fs.existsSync(lock) && holdsLock(helperRun.pid));
  const rollout = () => { const dir = path.join(home, '.codex', 'sessions'); for (const f of fs.readdirSync(dir, { recursive: true })) if (String(f).endsWith(`${conversation}.jsonl`)) return fs.readFileSync(path.join(dir, f), 'utf8'); return ''; };
  const team = (...args) => spawnSync(process.execPath, [path.join(repo, 'scripts/termfleet-team.mjs'), ...args], { env: { ...b.env }, encoding: 'utf8', timeout: 60000 });

  // 1. The plain path: the real command, the real service, the helper's own record.
  const plain = team('send', PANE, 'Plain private send.');
  step('a plain send reaches the helper and is read as received from its own record', plain.status === 0 && /received/.test(plain.stdout) && rollout().includes('Plain private send.'), { out: plain.stdout, err: plain.stderr.slice(-600) });

  // 1b. A helper with a sub-agent beside its own conversation (22 of 58 real refusals on 25-26 Nov): still its own, received.
  if (changed) {
    const spawned = team('send', PANE, 'SPAWN subagent');
    await sleep(500);
    const withSub = team('send', PANE, 'A follow-up while its sub-agent runs.');
    step('[changed service] a helper with its own sub-agent receives a follow-up', spawned.status === 0 && withSub.status === 0 && rollout().includes('A follow-up while its sub-agent runs.'), { spawn: spawned.stderr.slice(-300), out: withSub.stdout, err: withSub.stderr.slice(-400) });
  }

  // 2. A bot's send through the bridge: asked, then received by the helper's record.
  await b.start();
  const deliveries = () => parseLines(chatStore(b.folder).text()).filter((r) => r.entry === 'delivery');
  const before = deliveries().length;
  const asked = await b.send(`SENDHELPER ${PANE}`);
  step('his message reached the private bridge', asked?.status === 200, asked);
  const sent = await until('bot send recorded', () => { try { return fs.readFileSync(path.join(root, 'sends.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1); } catch { return null; } }, 60000);
  step('the bot\'s send command completed', sent.status === 0, sent);
  const received = await until('delivery received', () => deliveries().slice(before).find((e) => e.state === 'received'), 30000).catch(() => null);
  step('the bot\'s delivery entry is received, proven by the helper\'s own record', received?.proof?.sessionId === conversation, deliveries().slice(before));
  step('the helper\'s record holds that exact delivery', rollout().includes(`[delivery ${received.delivery}]`));
  await until('bot idle', async () => (await b.view()).bot.state !== 'working', 40000);

  // 3. The helper finishes: its process ends. A send now is refused with its reason, nothing is typed or resent.
  const exit = team('send', PANE, 'EXIT now'); // the stand-in agent ends its own process; the card stays
  step('the helper is told to finish', exit.status === 0, { out: exit.stdout, err: exit.stderr.slice(-300) });
  await until('helper gone', () => !fs.existsSync(`/proc/${helperRun.pid}`), 15000);
  step('the writer lock is no longer held once the helper ends', !holdsLock(helperRun.pid));
  const lines = rollout().split('\n').length;
  const late = team('send', PANE, 'Send to a finished helper.');
  step('a send to a finished helper is refused and says nothing was sent', late.status !== 0 && /NOT sent|not sent|unavailable|closed|No terminal matches/i.test(late.stdout + late.stderr), { out: late.stdout, err: late.stderr.slice(-400) });
  // The bot's own send to the finished helper: refused, nothing typed, nothing resent.
  const seen = deliveries().length, sendsBefore = fs.readFileSync(path.join(root, 'sends.jsonl'), 'utf8').trim().split('\n').length;
  await b.send(`SENDHELPER ${PANE}`);
  const again = await until('second bot send', () => { const all = fs.readFileSync(path.join(root, 'sends.jsonl'), 'utf8').trim().split('\n'); return all.length > sendsBefore ? JSON.parse(all.at(-1)) : null; }, 60000);
  step('the bot\'s send to the finished helper is refused', again.status !== 0, again);
  const after = deliveries().slice(seen);
  step('no delivery to the finished helper is typed or received', !after.some((e) => ['typed', 'received'].includes(e.state)), after);
  step('nothing reached the finished helper\'s record', rollout().split('\n').length === lines && !rollout().includes('Send to a finished helper.'));
  // Today the refusal comes before the bridge is asked, so no entry stores its reason: the send door's step 1 records it.
  log(`note the refusal is ${after.some((e) => e.state === 'refused' && e.reason) ? 'stored with its reason' : 'NOT stored in the chat record (it happens before the bridge is asked)'}: ${String(again.err || '').trim().slice(0, 120)}`);
  if (changed) {
    // 4. The finished helper continues its own conversation in its own card: same conversation, no new helper.
    const before = fs.readFileSync(state, 'utf8').trim().split('\n').length;
    const resumed = await request({ type: 'ensureManagedAgentSession', id: PANE, cwd: root, launch: { version: 1, provider: 'codex', task: 'Continue: the follow-up after the finish.', model: null, resume: conversation } });
    step('[changed service] the finished helper is resumed in its own card', resumed?.id === PANE, resumed);
    const again = await until('resumed helper ready', () => { const all = fs.readFileSync(state, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); return all.length > before ? all.at(-1) : null; }, 15000);
    step('[changed service] it continues the same conversation, and no other helper started', again.mode === 'resume' && again.started === conversation && fs.readFileSync(state, 'utf8').trim().split('\n').length === before + 1, again);
    fs.writeFileSync(path.join(status, `pane-${PANE}.json`), JSON.stringify({ paneId: PANE, source: 'codex', sessionId: conversation, cwd: root, updatedAt: Date.now(), state: 'idle' }));
    await sleep(800);
    const afterResume = team('send', PANE, 'Send after the resume.');
    step('[changed service] a send after the resume is received in the same conversation', afterResume.status === 0 && rollout().includes('Send after the resume.'), { out: afterResume.stdout, err: afterResume.stderr.slice(-400) });
    // 5. One live writer per conversation: a second card may not open it while the first holds it.
    const second = await request({ type: 'ensureManagedAgentSession', id: `${PANE.slice(0, -2)}bb`, cwd: root, launch: { version: 1, provider: 'codex', task: 'Second card.', model: null, resume: conversation } }).catch((e) => ({ error: String(e.message) }));
    step('[changed service] a second card holding the same conversation is refused', /conversation_has_other_owner/.test(JSON.stringify(second)), second);
    // 6. Claude under his rule: a finished Claude helper's resume is refused until his rule allows it, then allowed.
    const claudeHelper = path.join(helperBin, 'claude'); fs.copyFileSync(helper, claudeHelper); fs.chmodSync(claudeHelper, 0o700);
    const cid = '0b5ee1a0-0000-4000-8000-0000000000cc', claudePane = `${PANE.slice(0, -2)}cc`;
    const denied = await request({ type: 'ensureManagedAgentSession', id: claudePane, cwd: root, launch: { version: 1, provider: 'claude', task: 'Continue.', model: null, resume: cid } }).catch((e) => ({ error: String(e.message) }));
    step('[changed service] a Claude helper resume is refused without his rule', /denied|owner-approval-required/i.test(JSON.stringify(denied)), denied);
    const rules = path.join(home, '.local/share/terminal-workspace/provider-policy'); fs.mkdirSync(rules, { recursive: true });
    fs.writeFileSync(path.join(rules, 'owner-rules.json'), JSON.stringify({ claudeResumeFinishedHelpers: true }));
    const allowed = await request({ type: 'ensureManagedAgentSession', id: `${claudePane.slice(0, -2)}dd`, cwd: root, launch: { version: 1, provider: 'claude', task: 'Continue.', model: null, resume: cid } }).catch((e) => ({ error: String(e.message) }));
    step('[changed service] with his rule, the Claude helper resume is allowed', allowed?.type === 'ensureSession', allowed);
  }
  ok = true;
  log('Private send check passed.');
} catch (error) {
  console.error(error.stack || String(error));
  try { console.error(fs.readFileSync(path.join(root, 'service.log'), 'utf8').slice(-1500)); } catch { /* no log */ }
  try { const v = await b.view(); console.error('view:', JSON.stringify({ state: v.bot?.state, why: v.bot?.blocked || v.bot?.paused || null, rows: v.messages.slice(-6).map((m) => [m.role, String(m.text || '').slice(0, 160)]) })); } catch (e) { console.error('no view', e.message); }
  try { console.error('helper runs:', fs.readFileSync(path.join(root, 'helper-state.jsonl'), 'utf8')); } catch { /* none */ }
  try { console.error('bot turns:', JSON.stringify((b?.launches() || []).map((l) => l.said)), '\nbridge:', String(b?.state?.out || '').slice(-1500)); } catch { /* no bridge */ }
  process.exitCode = 1;
} finally {
  try { await b?.stop(); } catch { /* already gone */ }
  try { daemon?.kill('SIGTERM'); } catch { /* already gone */ }
  await sleep(300);
  if (!ok) process.exitCode = 1;
}

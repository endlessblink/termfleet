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
import crypto from 'node:crypto';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { enterPrivateHarness } from './lib/private-process-boundary.mjs';
import { seedPrivateMoveFixture } from './lib/private-move-fixture.mjs';
import { fnv } from './lib/agent-status-paths.mjs';

// The installed terminal service lives under the real home, which the private boundary hides: a copy goes into the private folder
// first (outside the boundary), and the check runs that copy.
if (!process.env.TF_PRIVATE_PROCESS_ROOT) {
  const installed = fs.realpathSync(process.env.TF_TERMINAL_SERVICE_BIN || path.join(os.userInfo().homedir, '.local/bin/termfleet'));
  const outer = fs.mkdtempSync('/tmp/tf-send-');
  try {
    fs.mkdirSync(path.join(outer, 'service'), { mode: 0o700 }); fs.copyFileSync(installed, path.join(outer, 'service', 'termfleet')); fs.chmodSync(path.join(outer, 'service', 'termfleet'), 0o700);
    // Which service this is: its exact bytes, and whether it is the installed one (known failures are tied to that, nothing else).
    fs.writeFileSync(path.join(outer, 'service', 'identity.json'), JSON.stringify({ sha256: crypto.createHash('sha256').update(fs.readFileSync(installed)).digest('hex'), installed: !process.env.TF_TERMINAL_SERVICE_BIN }));
    process.env.TF_PRIVATE_PROCESS_ROOT = outer;
    enterPrivateHarness('tf-send-');
  } finally { fs.rmSync(outer, { recursive: true, force: true }); }
  process.exit(process.exitCode ?? 1);
}
const root = enterPrivateHarness('tf-send-');
if (!root) process.exit(process.exitCode ?? 1);
const service = path.join(root, 'service', 'termfleet');
let changed = false; // whether this service can continue a finished helper's conversation (asked of the service itself, below)
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// The Claude fixture bot: a Codex bot's owner-message turn allows only the owner dispatch, which the send door will take up.
const BOT = '6986898abbcb', PANE = 'terminal-00000000-0000-4000-8000-0000000000aa-0000-4000-8000-0000000000aa';
const log = (s) => console.log(s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (name, cond, detail) => { if (!cond) throw new Error(`FAILED: ${name} ${detail ? JSON.stringify(detail).slice(0, 900) : ''}`); log(`ok   ${name}`); };
let b, daemon, app, ok = false;
try {
  if (!fs.existsSync(service)) throw new Error(`The terminal service is not installed at ${service}.`);
  const { movedBotBridge, until } = await import(pathToFileURL(path.join(repo, 'scripts/lib/moved-bot-bridge.mjs')).href);
  const { chatStore, parseLines } = await import(pathToFileURL(path.join(repo, 'termcontrol/bridge/chat-store.mjs')).href);
  seedPrivateMoveFixture(root, BOT);
  b = await movedBotBridge({ root, id: BOT, claude: true, automatic: true }); // automatic actions on: the helper-id binding is one
  // The stand-in helper is named codex in its own folder, on the service's path only (the bot's own stand-in is the other codex).
  // Shaped like a real Codex helper in his terminals (read 26 Nov, 22:45): the terminal starts the node launcher `codex`; under it
  // runs the native program, also named codex, which holds the conversation files and writer locks (and its sub-agents' too).
  const helperBin = path.join(root, 'helperbin'), helper = path.join(helperBin, 'codex'), state = path.join(root, 'helper-state.jsonl');
  const nativeDir = path.join(root, 'helpernative'), native = path.join(nativeDir, 'codex-native.cjs');
  fs.mkdirSync(helperBin, { recursive: true, mode: 0o700 }); fs.mkdirSync(nativeDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(native, fs.readFileSync(path.join(repo, 'scripts/lib/private-send-helper.cjs'), 'utf8'), { mode: 0o600 });
  fs.symlinkSync(process.execPath, path.join(nativeDir, 'codex')); // its command line starts with a program named codex, as the real one's does
  fs.writeFileSync(helper, `#!${process.execPath}\n${fs.readFileSync(path.join(repo, 'scripts/lib/private-send-launcher.cjs'), 'utf8')}`, { mode: 0o700 });
  const runtime = b.env.XDG_RUNTIME_DIR, socket = path.join(runtime, 'terminal-workspace', 'daemon.sock');
  b.env.TERMFLEET_DAEMON_SOCKET = socket; // the bridge, the bot's turns and the helper command all talk to the private service
  const serviceLog = fs.openSync(path.join(root, 'service.log'), 'w');
  daemon = spawn(service, ['--terminal-workspace-daemon'], { env: { ...b.env, PATH: `${helperBin}:/usr/bin:/bin`, HELPER_STATE: state }, stdio: ['ignore', serviceLog, serviceLog] });
  await until('private terminal service', () => fs.existsSync(socket), 15000);
  const request = (payload) => new Promise((resolve, reject) => { const s = net.createConnection(socket); let out = ''; s.setEncoding('utf8'); s.on('data', (c) => (out += c)); s.on('end', () => { try { resolve(JSON.parse(out)); } catch { reject(new Error(out)); } }); s.on('error', reject); s.end(JSON.stringify(payload)); });
  // A service that can continue a conversation rejects a malformed one; an older service does not know the field at all.
  const probe = await request({ type: 'ensureManagedAgentSession', id: `${PANE.slice(0, -2)}ff`, cwd: root, launch: { version: 1, provider: 'codex', task: 'probe', model: null, resume: 'not-a-conversation' } }).catch((e) => ({ error: String(e.message) }));
  changed = /managed_agent_resume_invalid/.test(JSON.stringify(probe));
  log(`note this terminal service ${changed ? 'can' : 'cannot'} continue a finished helper's conversation`);
  const states = () => { try { return fs.readFileSync(state, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const home = b.env.HOME, status = path.join(b.env.XDG_DATA_HOME, 'terminal-workspace', 'agent-status');
  fs.mkdirSync(status, { recursive: true });
  // As on his machine: the helpers' folder is one Codex already trusts (his settings list about 80 such folders).
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
  fs.appendFileSync(path.join(home, '.codex', 'config.toml'), `\n[projects."${root}"]\ntrust_level = "trusted"\n`);
  const rolloutOf = (id) => { const dir = path.join(home, '.codex', 'sessions'); try { for (const f of fs.readdirSync(dir, { recursive: true })) if (String(f).endsWith(`${id}.jsonl`)) return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { /* none yet */ } return ''; };
  const team = (...args) => spawnSync(process.execPath, [path.join(repo, 'scripts/termfleet-team.mjs'), ...args], { env: { ...b.env }, encoding: 'utf8', timeout: 60000 });

  // 0. The real shape (a node launcher with the native codex under it), on its own card. On the installed service its refusal is
  // accepted only as a stored, named known failure of that exact service (scripts/lib/private-send-known.json); the check fails if
  // that step passes while listed, if the installed service changed while it is listed, or if it fails any other way.
  const identity = JSON.parse(fs.readFileSync(path.join(root, 'service', 'identity.json'), 'utf8'));
  const known = JSON.parse(fs.readFileSync(path.join(repo, 'scripts/lib/private-send-known.json'), 'utf8'));
  if (identity.installed) for (const k of known) if (k.service !== identity.sha256) throw new Error(`FAILED: known failure ${k.id} is listed for terminal service ${k.service.slice(0, 12)}, but the installed one is ${identity.sha256.slice(0, 12)}. Check it again on this service and update the list.`);
  const realPane = `${PANE.slice(0, -2)}ee`, before0 = states().length;
  const realStart = await request({ type: 'ensureManagedAgentSession', id: realPane, cwd: root, launch: { version: 1, provider: 'codex', task: 'Real-shaped check task.', model: null } });
  step('the private service launches a real-shaped helper (launcher with the native codex under it)', realStart?.id === realPane, realStart);
  const realRun = await until('real-shaped helper ready', () => states()[before0] || null, 15000);
  fs.writeFileSync(path.join(status, `pane-${fnv(realPane)}.json`), JSON.stringify({ paneId: realPane, source: 'codex', sessionId: realRun.started, cwd: root, updatedAt: Date.now(), state: 'idle' }));
  const realSend = team('send', realPane, 'Real-shaped private send.');
  const realOk = realSend.status === 0 && /received/.test(realSend.stdout) && rolloutOf(realRun.started).includes('Real-shaped private send.');
  const listed = identity.installed ? known.find((k) => k.step === 'real-shaped-plain-send' && k.service === identity.sha256) : null;
  if (realOk && listed) throw new Error(`FAILED: known failure ${listed.id} now passes on this service. Remove it from the list.`);
  if (realOk) log('ok   [real shape] a plain send reaches a launcher + native Codex helper and is read as received from its own record');
  else if (listed && realSend.stderr.includes(listed.error)) {
    log(`known [real shape] ${listed.id}: ${listed.reason}`);
    log(`note known failure ${listed.id} on terminal service ${identity.sha256.slice(0, 12)}: the steps below use a one-process stand-in and prove the bridge and CLI path only, not a real send`);
  } else throw new Error(`FAILED: [real shape] a plain send reaches a launcher + native Codex helper ${JSON.stringify({ out: realSend.stdout, err: realSend.stderr.slice(-600) }).slice(0, 900)}`);
  await request({ type: 'killSession', id: realPane, userRequested: true }).catch(() => null);
  if (!realOk) fs.writeFileSync(helper, `#!${process.execPath}\n${fs.readFileSync(native, 'utf8')}`, { mode: 0o700 });

  const before1 = states().length;
  const started = await request({ type: 'ensureManagedAgentSession', id: PANE, cwd: root, launch: { version: 1, provider: 'codex', task: 'Private send check task.', model: null } });
  step('the private service launches the stand-in helper as a managed agent', started?.id === PANE, started);
  const helperRun = await until('helper ready', () => states()[before1] || null, 15000);
  const conversation = helperRun.started;
  fs.writeFileSync(path.join(status, `pane-${fnv(PANE)}.json`), JSON.stringify({ paneId: PANE, source: 'codex', sessionId: conversation, cwd: root, updatedAt: Date.now(), state: 'idle' }));
  // The helper is this bot's own, as a start through the door records it.
  // As a real start records it: no conversation id yet. The bridge binds it from the terminal's status (below).
  fs.writeFileSync(path.join(b.folder, 'helpers.json'), JSON.stringify([{ paneId: PANE, provider: 'codex', cwd: root, task: 'Private send check task.', at: Date.now() }]));
  const lock = path.join(home, '.codex', 'thread-writer-locks', `${conversation}.lock`);
  const holdsLock = (pid) => { try { return fs.readdirSync(`/proc/${pid}/fd`).some((fd) => { try { return fs.readlinkSync(`/proc/${pid}/fd/${fd}`) === lock; } catch { return false; } }); } catch { return false; } };
  step('the conversation writer lock is held while the helper runs', fs.existsSync(lock) && holdsLock(helperRun.pid));
  const rollout = () => rolloutOf(conversation);

  // 1. The plain path: the real command, the real service, the helper's own record.
  const plain = team('send', PANE, 'Plain private send.');
  step('a plain send reaches the helper and is read as received from its own record', plain.status === 0 && /received/.test(plain.stdout) && rollout().includes('Plain private send.'), { out: plain.stdout, err: plain.stderr.slice(-600) });

  // 1a. A helper in a folder Codex has not trusted yet asks "Trust this folder?" first. Inside a folder he trusts projects in, the
  // send answers it and the message is received; nothing typed before that is taken as the message.
  {
    const fresh = path.join(root, 'new-project'), freshPane = `${PANE.slice(0, -2)}dd`, n = states().length;
    fs.mkdirSync(fresh, { recursive: true });
    const made = await request({ type: 'ensureManagedAgentSession', id: freshPane, cwd: fresh, launch: { version: 1, provider: 'codex', task: 'New-folder task.', model: null } });
    await sleep(1500);
    const run = states()[n] || null;
    fs.writeFileSync(path.join(status, `pane-${fnv(freshPane)}.json`), JSON.stringify({ paneId: freshPane, source: 'codex', sessionId: run?.started, cwd: fresh, updatedAt: Date.now(), state: 'idle' }));
    const answered = spawnSync(process.execPath, [path.join(repo, 'scripts/termfleet-team.mjs'), 'send', freshPane, 'A message to a helper in a new folder.'], { env: { ...b.env, TERMFLEET_TRUST_ROOTS: root }, encoding: 'utf8', timeout: 60000 });
    step('a helper asking "Trust this folder?" in a folder he trusts projects in: the send answers it, and the message is received', made?.id === freshPane && answered.status === 0 && rolloutOf(run?.started).includes('A message to a helper in a new folder.'), { out: answered.stdout.slice(-300), err: answered.stderr.slice(-400) });
    await request({ type: 'killSession', id: freshPane, userRequested: true }).catch(() => null);
  }

  // 1b. A helper with a sub-agent beside its own conversation (22 of 58 real refusals on 25-26 Nov): still its own, received.
  if (changed) {
    const spawned = team('send', PANE, 'SPAWN subagent');
    await sleep(500);
    const withSub = team('send', PANE, 'A follow-up while its sub-agent runs.');
    step('[changed service] a helper with its own sub-agent receives a follow-up', spawned.status === 0 && withSub.status === 0 && rollout().includes('A follow-up while its sub-agent runs.'), { spawn: spawned.stderr.slice(-300), out: withSub.stdout, err: withSub.stderr.slice(-400) });
  }

  // 2. A bot's send through the bridge: asked, then received by the helper's record.
  await b.start();
  const bound = await until('conversation id bound', () => { try { return JSON.parse(fs.readFileSync(path.join(b.folder, 'helpers.json'), 'utf8')).at(-1)?.sessionId || null; } catch { return null; } }, 75000).catch(() => null);
  step('the bridge binds the helper\'s conversation id from its terminal\'s status, as for a real helper', bound === conversation, { bound, conversation });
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
  // The bot's own send to the finished helper. With the changed service it continues the helper's own conversation in its own card
  // (send door, step 2); with the installed one it is refused, and the refusal is now stored at the door (step 4).
  const seen = deliveries().length, runsBefore = fs.readFileSync(state, 'utf8').trim().split('\n').length, sendsBefore = fs.readFileSync(path.join(root, 'sends.jsonl'), 'utf8').trim().split('\n').length;
  await b.send(`SENDHELPER ${PANE}`);
  const again = await until('second bot send', () => { const all = fs.readFileSync(path.join(root, 'sends.jsonl'), 'utf8').trim().split('\n'); return all.length > sendsBefore ? JSON.parse(all.at(-1)) : null; }, 90000);
  const after = deliveries().slice(seen);
  if (changed) {
    step('[changed service] the bot\'s send to its finished helper continues it', again.status === 0 && /Continued the finished helper in its own card/.test(again.out), again);
    const run = fs.readFileSync(state, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    step('[changed service] the same conversation goes on in the same card, and no other helper started', run.length === runsBefore + 1 && run.at(-1).mode === 'resume' && run.at(-1).started === conversation, run.slice(-2));
    step('[changed service] the delivery is received, proven by that conversation\'s own record', after.some((e) => e.state === 'received' && e.proof?.sessionId === conversation), after);
  } else {
    step('the bot\'s send to the finished helper is refused', again.status !== 0, again);
    step('no delivery to the finished helper is typed or received', !after.some((e) => ['typed', 'received'].includes(e.state)), after);
    step('nothing reached the finished helper\'s record', rollout().split('\n').length === lines && !rollout().includes('Send to a finished helper.'));
    step('the refusal is stored at the door with its reason', after.some((e) => e.state === 'refused' && e.reason), after);
  }
  if (changed) {
    // 5. One live writer per conversation: a second card may not open it while the first holds it.
    const second = await request({ type: 'ensureManagedAgentSession', id: `${PANE.slice(0, -2)}bb`, cwd: root, launch: { version: 1, provider: 'codex', task: 'Second card.', model: null, resume: conversation } }).catch((e) => ({ error: String(e.message) }));
    step('[changed service] a second card holding the same conversation is refused', /conversation_has_other_owner/.test(JSON.stringify(second)), second);
    // 5b. A closed card: the helper finished and its card was closed. The bot's send makes the app open a new visible card that
    // continues the same conversation (the app runs here privately, on a hidden screen, with this check's own folders and service).
    const resumed = fs.readFileSync(state, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
    const done = team('send', PANE, 'EXIT now');
    await until('resumed helper gone', () => !fs.existsSync(`/proc/${resumed.pid}`), 15000);
    await request({ type: 'killSession', id: PANE, userRequested: true }).catch(() => null);
    const appLog = fs.openSync(path.join(root, 'app.log'), 'w');
    // Inside the sealed check a hidden screen needs: a writable temp folder, its socket folder made first, and the generic graphics
    // driver (the card's own driver crashes the virtual screen there).
    fs.mkdirSync('/tmp/.X11-unix', { recursive: true, mode: 0o1777 });
    app = spawn('xvfb-run', ['-a', service], { env: { ...b.env, PATH: `${helperBin}:/usr/bin:/bin`, HELPER_STATE: state, TMPDIR: '/tmp',
      __EGL_VENDOR_LIBRARY_FILENAMES: '/usr/share/glvnd/egl_vendor.d/50_mesa.json' }, stdio: ['ignore', appLog, appLog], detached: true });
    await until('the private app takes requests', () => fs.existsSync(path.join(b.env.XDG_DATA_HOME, 'terminal-workspace', 'child-requests', '.intake-heartbeat')), 30000);
    const seen2 = deliveries().length, runs2 = states().length, sends2 = fs.readFileSync(path.join(root, 'sends.jsonl'), 'utf8').trim().split('\n').length;
    await b.send(`SENDHELPER ${PANE}`);
    const closedSend = await until('bot send to the closed card', () => { const all = fs.readFileSync(path.join(root, 'sends.jsonl'), 'utf8').trim().split('\n'); return all.length > sends2 ? JSON.parse(all.at(-1)) : null; }, 120000);
    step('[changed service] the helper is finished and its card closed', done.status === 0 && !(await request({ type: 'listSessions' })).value?.sessions?.some((s) => s.id === PANE), done.stderr.slice(-300));
    step('[changed service] the bot\'s send to a closed card opens a new card that continues it', closedSend.status === 0 && /in a new card/.test(closedSend.out), closedSend);
    const runs = states().slice(runs2);
    step('[changed service] the new card continues the same conversation, and no other helper started', runs.length === 1 && runs[0].mode === 'resume' && runs[0].started === conversation, runs);
    const after2 = await until('delivery received in the new card', () => deliveries().slice(seen2).find((e) => e.state === 'received') || null, 30000).catch(() => null);
    step('[changed service] the new card was told to read the stored task file, proven by the conversation\'s own record and recorded as that (not as read in full)', after2?.proof?.sessionId === conversation && after2?.proof?.how === 'told to read the file' && /child-tasks\//.test(after2?.taskFile || ''), deliveries().slice(seen2));
    // 6. Claude under his rule: a finished Claude helper's resume is refused until his rule allows it, then allowed.
    const claudeHelper = path.join(helperBin, 'claude'); fs.writeFileSync(claudeHelper, `#!${process.execPath}\n${fs.readFileSync(native, 'utf8')}`, { mode: 0o700 });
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
  try { console.error('app:', fs.readFileSync(path.join(root, 'app.log'), 'utf8').slice(-1500)); } catch { /* no app run */ }
  try { const v = await b.view(); console.error('view:', JSON.stringify({ state: v.bot?.state, why: v.bot?.blocked || v.bot?.paused || null, rows: v.messages.slice(-6).map((m) => [m.role, String(m.text || '').slice(0, 160)]) })); } catch (e) { console.error('no view', e.message); }
  try { console.error('helper runs:', fs.readFileSync(path.join(root, 'helper-state.jsonl'), 'utf8')); } catch { /* none */ }
  try { console.error('bot turns:', JSON.stringify((b?.launches() || []).map((l) => l.said)), '\nbridge:', String(b?.state?.out || '').slice(-1500)); } catch { /* no bridge */ }
  process.exitCode = 1;
} finally {
  try { await b?.stop(); } catch { /* already gone */ }
  try { if (app?.pid) process.kill(-app.pid, 'SIGTERM'); } catch { /* already gone */ }
  try { daemon?.kill('SIGTERM'); } catch { /* already gone */ }
  await sleep(300);
  if (!ok) process.exitCode = 1;
}

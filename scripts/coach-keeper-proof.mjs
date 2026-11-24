#!/usr/bin/env node
// Private joined proof: the coach (a COPY, moved onto the record) starts an owner-exclusive helper through today's real
// path: its turn runs the team command, the real bridge reserves, the app's own launch code asks a REAL private keeper,
// and the keeper reads the record itself before it starts anything. Stand-in providers, no network, own home and socket.
// Usage: node scripts/coach-keeper-proof.mjs <copy> <keeper program> [record|file] [refused]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const copy = fs.realpathSync(process.argv[2]), keeperBin = fs.realpathSync(process.argv[3]), store = process.argv[4] || 'record', refused = process.argv[5] === 'refused';
const userHome = os.userInfo().homedir;
if (!process.env.COACH_PROOF_INSIDE) {
  const node = fs.realpathSync(process.execPath), runtime = path.dirname(path.dirname(node));
  const r = spawnSync('/usr/bin/bwrap', ['--die-with-parent', '--unshare-net', '--unshare-pid', '--ro-bind', '/', '/', '--tmpfs', '/tmp', '--tmpfs', '/run', '--tmpfs', userHome, '--ro-bind', runtime, runtime, '--dev', '/dev', '--proc', '/proc',
    '--chdir', repo, '--clearenv', '--setenv', 'PATH', `${path.dirname(node)}:/usr/bin:/bin`, '--setenv', 'HOME', userHome, '--setenv', 'COACH_PROOF_INSIDE', '1', node, fileURLToPath(import.meta.url), copy, keeperBin, store, refused ? 'refused' : ''], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const { movedBotBridge, until, sleep } = await import('./lib/moved-bot-bridge.mjs');
const { updateBotState, readBotState } = await import('../termcontrol/bridge/bot-stores.mjs');
const { moveToRecord } = await import('../termcontrol/bridge/chat-record.mjs');
const { chatStore, parseLines, onRecord } = await import('../termcontrol/bridge/chat-store.mjs');
const { pendingChatQuestions } = await import('../termcontrol/bridge/continuation-review-observer.mjs');
const { requestDaemon } = await import('./termfleetctl.mjs');
const { readExclusiveLaunchResult } = await import('../termcontrol/bridge/owner-exclusive-launch.mjs');
const id = '92e6640f5c55', root = '/tmp/p'; fs.mkdirSync(root, { mode: 0o700 });
const step = (name, ok, detail) => { if (!ok) throw Error(`FAILED: ${name} ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 1200)}`); console.log(`ok   ${name}`); };
const b = await movedBotBridge({ root, id, automatic: false });
fs.cpSync(`${copy}/bot`, b.folder, { recursive: true });
for (const [from, to] of [['ledger.jsonl', `${b.req}/ledger.jsonl`], ['owner-words.jsonl', `${b.config}/owner-words.jsonl`]]) fs.copyFileSync(`${copy}/${from}`, to);
fs.chmodSync(`${b.req}/ledger.jsonl`, 0o600);
fs.writeFileSync(`${b.config}/bots/provider-state.json`, JSON.stringify({ version: 1, bots: { [id]: { provider: 'codex', active: 'codex', fallback: null, model: null, sessions: { codex: null, claude: null } } } }), { mode: 0o600 });
// Only in the copy: where it works, and what waits, so that the request below is the one current request.
updateBotState(b.folder, (bot) => { bot.cwd = b.home; delete bot.queued; return bot; });
fs.rmSync(path.join(b.folder, 'steer'), { recursive: true, force: true });
for (const d of [root, b.config, path.join(b.config, 'bots'), b.folder]) fs.chmodSync(d, 0o700);

// The keeper: its own home, socket and data; its "codex" is a stand-in that records how it was started and stays.
const kbin = path.join(root, 'keeper-bin'), run = path.join(root, 'keeper-run'), data = b.env.XDG_DATA_HOME, project = path.join(root, 'project'), seen = path.join(root, 'helper.jsonl');
for (const d of [kbin, run, project, path.join(data, 'terminal-workspace/child-requests')]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
fs.chmodSync(path.join(data, 'terminal-workspace'), 0o700);
fs.writeFileSync(path.join(kbin, 'codex'), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(seen)},JSON.stringify({pid:process.pid,cwd:process.cwd(),args:process.argv.slice(2),pane:process.env.TERMFLEET_PANE_ID||null})+'\\n');console.log('stand-in helper ready');setInterval(()=>{},1000);\n`, { mode: 0o700 });
const workspacePath = path.join(data, 'terminal-workspace/workspace.json'), requests = path.join(data, 'terminal-workspace/child-requests');
const saveWorkspace = (w) => fs.writeFileSync(workspacePath, JSON.stringify(w), { mode: 0o600 });
saveWorkspace({ groups: [{ id: 'private-project', name: 'Private project', projectRoot: project }], tabs: [], canvasState: { nodes: [] } });
const keeperConfig = path.join(root, 'keeper-config.json');
fs.writeFileSync(keeperConfig, JSON.stringify({ helperOwnerSource: { version: 1, kind: 'termcontrol', callerReceiptsDir: path.join(userHome, '.termfleet-bot-callers'), botRecordsDir: path.join(b.config, 'bots'),
  ownerReportLaunch: { version: 1, kind: 'owner-report-exclusive-launch-v1', requirementsLedgerPath: path.join(b.req, 'ledger.jsonl'), workspacePath, providerStatePath: path.join(b.config, 'bots/provider-state.json') } } }), { mode: 0o600 });
fs.mkdirSync(path.join(userHome, '.termfleet-bot-callers'), { mode: 0o700 }); fs.chmodSync(userHome, 0o700);
const keeperEnv = { PATH: `${kbin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: userHome, SHELL: '/bin/bash', LANG: 'C.UTF-8', XDG_RUNTIME_DIR: run, XDG_DATA_HOME: data, XDG_STATE_HOME: path.join(root, 'state'), TERMFLEET_CONFIG_FILE: keeperConfig, TMPDIR: root };
let keeperOut = '', keeper;
const socket = path.join(run, 'terminal-workspace/daemon.sock');
b.env.TERMFLEET_DAEMON_SOCKET = socket;
let heartbeat;
try {
  keeper = spawn(keeperBin, keeperBin.endsWith('-daemon') ? [] : ['--terminal-workspace-daemon'], { env: keeperEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  keeper.stdout.on('data', (d) => { keeperOut += d; }); keeper.stderr.on('data', (d) => { keeperOut += d; });
  await until('keeper up', () => { if (keeper.exitCode !== null) throw Error(`keeper exited: ${keeperOut}`); return fs.existsSync(socket); }, 20000);
  const status = await requestDaemon({ type: 'status' }, socket);
  step(`a private keeper answers on its own socket (pid ${keeper.pid})`, status?.ok !== false, status);
  for (const q of pendingChatQuestions(parseLines(chatStore(b.folder).text()))) chatStore(b.folder).append({ id: `r-${q}`, at: Date.now(), role: 'question-resolution', questionId: q, resolution: 'dismissed' });
  if (store === 'record') { await moveToRecord(b.folder, { approved: true }); fs.writeFileSync(path.join(b.folder, 'chat.jsonl'), '{"id":"decoy","role":"operator","text":"DECOY"}\n', { mode: 0o600 }); }
  step(`the coach copy is on ${store === 'record' ? 'the record (an old file is left as a decoy)' : 'the old file'}: ${parseLines(chatStore(b.folder).text()).length} rows`, onRecord(b.folder) === (store === 'record'));
  // The app's side: its listener mark, and its own launch code (bundled from src/lib), with a plain saved workspace in place of the window.
  const { build } = await import(pathToFileURL(path.join(repo, 'node_modules/esbuild/lib/main.js')).href);
  await build({ entryPoints: [path.join(repo, 'src/lib/exclusiveOwnerChild.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(root, 'app.mjs'), logLevel: 'error' });
  const app = await import(path.join(root, 'app.mjs'));
  const beat = () => { const now = Date.now(); fs.writeFileSync(path.join(requests, '.listener'), String(now), { mode: 0o600 }); fs.writeFileSync(path.join(requests, '.project-launch'), JSON.stringify({ version: 2, updatedAt: now, ownerExclusiveLaunchVersion: 1 }), { mode: 0o600 }); };
  beat(); heartbeat = setInterval(beat, 1000);
  await b.start();
  const sent = await b.send('STARTHELPER now for this request'); step('his request is accepted', sent.status === 200, sent);
  // The app takes the request while the turn runs, exactly once.
  const files = () => fs.readdirSync(requests).filter((f) => f.endsWith('.request.json'));
  await until('the bridge answered the start', () => fs.existsSync(path.join(root, 'start.json')) || files().length, 40000);
  if (!files().length) {
    await sleep(300); const start = JSON.parse(fs.readFileSync(path.join(root, 'start.json'), 'utf8'));
    if (!refused) throw Error(`FAILED: the bridge did not reserve the start: ${JSON.stringify(start).slice(0, 900)}`);
    step('the start was refused before anything was started, with a plain reason', start.status !== 0 && !fs.existsSync(seen), start); console.log(`     reason: ${(start.err || start.out).replace(/\s+/g, ' ').slice(0, 300)}`);
  } else {
    const raw = fs.readFileSync(path.join(requests, files()[0]), 'utf8'), parsed = app.parseExclusiveOwnerChild(raw);
    step('the bridge reserved one visible start', parsed.kind === 'owner' && files().length === 1, parsed);
    const request = parsed.request, w = () => JSON.parse(fs.readFileSync(workspacePath, 'utf8')), view = () => { const s = w(); return { tabs: s.tabs, groups: s.groups, nodes: s.canvasState.nodes }; };
    const leaf = request.paneId.slice(`terminal-${request.tabId}-`.length);
    const result = await app.createExclusiveOwnerChild(request, { workspace: view, checkpoint: async () => {},
      publishPending: async (r) => { const s = w(); s.tabs.push({ id: r.tabId, activePaneId: leaf, splitLayout: { id: leaf, type: 'terminal' }, title: 'Starting work on your request', emoji: '>', color: '#888888', initialCwd: r.cwd, projectCwd: r.cwd, groupId: r.projectId, launchRequestId: r.requestId, unstarted: true, scopedRuntime: app.pendingOwnerBinding(r), terminals: [] });
        s.canvasState.nodes.push({ id: `terminal-map-${r.tabId}`, type: 'terminal', terminalTabId: r.tabId, x: 0, y: 0, width: 1180, height: 720 }); saveWorkspace(s); },
      invoke: async (_name, { request: r }) => { const answer = await requestDaemon({ type: 'exclusiveOwnerLaunch', ...r }, socket); const v = answer?.value ?? answer; if (v?.type === 'error' || v?.message) throw Error(v.message); return v.receipt; },
      publishReady: async (r, binding) => { const s = w(); const t = s.tabs.find((x) => x.id === r.tabId); t.scopedRuntime = binding; t.unstarted = false; saveWorkspace(s); } });
    fs.writeFileSync(path.join(requests, `${request.requestId}.result.json`), JSON.stringify({ requestId: request.requestId, completedAt: Date.now(), ...result }), { mode: 0o600 });
    fs.writeFileSync(path.join(root, 'started'), '');
    if (refused) { await sleep(1500); step('the keeper refused and started nothing', result.ok === false && !fs.existsSync(seen), result); console.log(`     reason: ${result.detail}`); }
    else {
      step('the keeper read the same chat itself and started the helper', result.ok === true && result.launchReceipt.argvSubmitted === true, result);
      await until('the helper runs', () => fs.existsSync(seen), 15000); await sleep(1000);
      const helpers = fs.readFileSync(seen, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), envelope = JSON.parse(readBotState(b.folder).ownerAssignments[request.assignmentId].reportIntent.core.launchEnvelopeJson);
      step('exactly one helper runs, in the chosen project, with the exact task the bridge saved', helpers.length === 1 && helpers[0].cwd === project && helpers[0].args.includes(envelope.task), [helpers, envelope.task.slice(0, 200)]);
      const sessions = await requestDaemon({ type: 'listSessions' }, socket), all = (sessions?.value ?? sessions).sessions;
      step('the keeper holds it as that exact terminal', all.filter((s) => s.id === request.paneId && s.runtimeRunId === result.launchReceipt.runtimeRunId).length === 1, all);
      step('the bridge accepts the keeper\'s receipt for its own saved start', readExclusiveLaunchResult(readBotState(b.folder).ownerAssignments[request.assignmentId].reportIntent, workspacePath)?.runtimeRunId === result.launchReceipt.runtimeRunId);
      const again = await requestDaemon({ type: 'exclusiveOwnerLaunch', version: 1, botId: request.botId, assignmentId: request.assignmentId, callerReceiptRef: request.callerReceiptRef, coreSha256: request.coreSha256 }, socket);
      await sleep(800); step('the same start asked again starts nothing', (again?.value ?? again)?.type === 'error' && fs.readFileSync(seen, 'utf8').trim().split('\n').length === 1, again);
    }
  }
  await until('the turn ends', async () => (await b.view()).bot.state !== 'working', 40000);
  const text = chatStore(b.folder).text();
  step('his request and the answer are in the chat the coach lives on, the decoy nowhere', text.includes('STARTHELPER now for this request') && (store !== 'record' || (!text.includes('DECOY') && fs.readFileSync(path.join(b.folder, 'chat.jsonl'), 'utf8').includes('DECOY'))));
  console.log(`JOINED PROOF PASSED (${store}${refused ? ', refusal expected' : ''}; copied data, stand-in providers; not a real chat)`);
} catch (error) { console.error(String(error.stack || error).slice(0, 2200)); console.error('keeper:', keeperOut.slice(-800)); console.error('bridge:', b.state.out.slice(-600)); try { console.error('start:', fs.readFileSync(path.join(root, 'start.json'), 'utf8').slice(0, 900)); } catch { /* none */ } process.exitCode = 1; }
finally {
  clearInterval(heartbeat); await b.stop('SIGKILL').catch(() => {});
  if (keeper?.exitCode === null) { const gone = new Promise((r) => keeper.once('close', r)); keeper.kill('SIGTERM'); await Promise.race([gone, sleep(4000)]); if (keeper.exitCode === null && keeper.signalCode === null) { keeper.kill('SIGKILL'); await gone; } }
  spawnSync('pkill', ['-9', '-f', path.join(kbin, 'codex')]); await sleep(300);
  const left = spawnSync('ps', ['-eo', 'pid,args'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l.includes(keeperBin) && !l.includes('coach-keeper-proof'));
  console.log(left.length ? `KEEPER STILL THERE: ${left}` : 'the private keeper and its helper are gone');
  if (left.length) process.exitCode = 1;
  setTimeout(() => process.exit(), 200);
}

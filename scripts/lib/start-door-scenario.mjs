#!/usr/bin/env node
// Private scenario: a stand-in bot runs one start command in its own turn, against a stand-in app. Prints what happened as JSON.
// Nothing real is started: own folders, own port, no keeper, no provider. Usage: start-door-scenario.mjs '<json options>'
import fs from 'node:fs';
import path from 'node:path';
import { movedBotBridge, until, sleep } from './moved-bot-bridge.mjs';
import { updateBotState } from '../../termcontrol/bridge/bot-stores.mjs';
import { moveToRecord } from '../../termcontrol/bridge/chat-record.mjs';
import { chatStore, parseLines } from '../../termcontrol/bridge/chat-store.mjs';
import { assignmentDigest } from './owner-assignment.mjs';

const o = JSON.parse(process.argv[2] || '{}'), id = '92e6640f5c55';
const root = fs.mkdtempSync('/tmp/tc-sd-');
const b = await movedBotBridge({ root, id, automatic: true });
const project = path.join(b.home, 'project'), data = path.join(root, 'data/terminal-workspace'), requests = path.join(data, 'child-requests');
let app = null;
try {
  fs.mkdirSync(b.folder, { recursive: true, mode: 0o700 }); fs.mkdirSync(project, { recursive: true }); fs.writeFileSync(path.join(project, 'package.json'), '{}');
  fs.mkdirSync(requests, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(data, 'workspace.json'), JSON.stringify({ groups: [{ id: 'private-project', name: 'Private project', projectRoot: project }], tabs: [] }));
  fs.writeFileSync(path.join(b.folder, 'bot.json'), JSON.stringify({ id, name: 'Start door', generationId: '11111111-1111-4111-8111-111111111112', cwd: project, createdAt: Date.now(), ...(o.bot || {}) }));
  fs.writeFileSync(path.join(b.folder, 'chat.jsonl'), [{ id: 'first', at: 1, role: 'note', text: 'start' }, ...(o.rows || [])].map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
  fs.writeFileSync(`${b.config}/bots/provider-state.json`, JSON.stringify({ version: 1, bots: { [id]: { provider: 'codex', active: 'codex', fallback: null, model: null, sessions: { codex: null, claude: { id: '11111111-1111-4111-8111-111111111113', started: false } } } } }));
  if (o.helpers) fs.writeFileSync(path.join(b.folder, 'helpers.json'), JSON.stringify(o.helpers), { mode: 0o600 });
  if (o.moved) await moveToRecord(b.folder, { approved: true });
  // The coach's shape: a saved row that is never run, because its old intake was cancelled.
  if (o.leftover) updateBotState(b.folder, (bot) => { const old = 'an old message from 2 Nov', brainSha256 = assignmentDigest(old); bot.queued = [old]; bot.ownerTaskIntake = { version: 1, state: 'cancelled', messageId: 'old', brainSha256, origins: [{ messageId: 'old', brainSha256 }] }; return bot; });
  fs.writeFileSync(path.join(root, 'command.json'), JSON.stringify({ script: 'termfleet-team.mjs', cwd: project, args: [], ...o.command }, (k, v) => (v === '$PROJECT' ? project : v)));
  // A stand-in app: it listens, takes a request, and says what the real one says.
  const taken = [], tasks = new Map(), read = (t) => tasks.get(t) || '';
  if (o.app !== false) app = setInterval(() => {
    fs.writeFileSync(path.join(requests, '.listener'), String(Date.now()));
    for (const name of fs.readdirSync(requests).filter((n) => n.endsWith('.request.json'))) {
      const request = JSON.parse(fs.readFileSync(path.join(requests, name), 'utf8')); taken.push(request); try { tasks.set(request.task, fs.readFileSync(/Read (\S+\.md)/.exec(request.task)[1], 'utf8')); } catch { /* short task */ } fs.rmSync(path.join(requests, name));
      fs.writeFileSync(path.join(requests, `${request.requestId}.result.json`), JSON.stringify(o.refuse ? { requestId: request.requestId, ok: false, detail: o.refuse } : { requestId: request.requestId, ok: true, childPaneId: 'terminal-standin', childTabId: 'tab', provider: request.provider }));
    }
  }, 200);
  await b.start();
  await b.send('RUNCMD now');
  const file = path.join(root, 'command-result.json');
  const result = await until('the command ran', () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }, 60000);
  await until('turn over', async () => { const v = await b.view(); return v.bot.state !== 'working' && v.messages.some((m) => m.role === 'bot'); }, 30000); await sleep(300);
  const view = await b.view(), rows = parseLines(chatStore(b.folder).text());
  const list = (await b.http('GET', '/api/bots')).body.bots.find((x) => x.id === id);
  let helpers = []; try { helpers = JSON.parse(fs.readFileSync(path.join(b.folder, 'helpers.json'), 'utf8')); } catch { /* none */ }
  console.log(JSON.stringify({ status: result.status, out: result.out, err: result.err, entries: rows.filter((r) => r.role === 'start-request'), shown: view.messages.filter((m) => m.role === 'start-request').length,
    handoffs: rows.filter((r) => r.role === 'handoff').map((r) => r.text), helpers: helpers.filter((h) => h.paneId === 'terminal-standin').length, requests: taken.map((r) => ({ provider: r.provider, cwd: r.cwd === project ? 'project' : r.cwd, near: r.near === project, task: r.task + read(r.task) })),
    prompt: b.launches().at(-1)?.prompt || '', last: list?.lastText ?? list?.last ?? null, queued: (() => { try { return JSON.parse(fs.readFileSync(path.join(b.folder, 'queue.json'), 'utf8')).data.queued; } catch { return []; } })() }));
} finally { clearInterval(app); await b.stop().catch(() => {}); await sleep(200); fs.rmSync(root, { recursive: true, force: true }); }
process.exit(0);

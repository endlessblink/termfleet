// One start door: a bot's start request is one stored entry (asked, then started or refused with a reason), whatever the bot has
// left over in its saved queue, on the old file and on the record. Stand-in app and stand-in bot only; no real terminal.
// Each case runs in a process of its own (this same file): own folders, own port, no keeper, no provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (process.env.START_DOOR_CASE) await scenario();
async function scenario() {
  const { movedBotBridge, until, sleep } = await import('../../scripts/lib/moved-bot-bridge.mjs');
  const { updateBotState } = await import('../bridge/bot-stores.mjs');
  const { moveToRecord } = await import('../bridge/chat-record.mjs');
  const { chatStore, parseLines } = await import('../bridge/chat-store.mjs');
  const { assignmentDigest } = await import('../../scripts/lib/owner-assignment.mjs');
  const o = JSON.parse(process.env.START_DOOR_CASE), id = '92e6640f5c55';
const root = fs.mkdtempSync('/tmp/tc-sd-');
const b = await movedBotBridge({ root, id, automatic: true });
const codexHome = path.join(b.home, '.codex'), shim = path.join(root, 'fixture-home.mjs');
fs.mkdirSync(codexHome, { recursive: true });
fs.writeFileSync(path.join(codexHome, 'models_cache.json'), JSON.stringify({ client_version: 'fixture', fetched_at: new Date().toISOString(), models: [{ slug: 'fixture-small', visibility: 'list', priority: 1, default_reasoning_level: 'low', supported_reasoning_levels: [{ effort: 'low' }] }] }));
fs.writeFileSync(shim, `import os from 'node:os';const original=os.userInfo;os.userInfo=()=>({...original(),homedir:${JSON.stringify(b.home)}});`);
// Inject an ordinary routine at the existing send boundary; no owner claim is
// forged or removed. Owner-request cases below still exercise their protected path.
if (o.routine) fs.appendFileSync(shim, `import {Bots} from ${JSON.stringify(new URL('../bridge/bots.mjs', import.meta.url).href)};const send=Bots.prototype.send;Bots.prototype.send=function(id,text,options){return send.call(this,id,text,text==='RUNCMD now'?{...options,owner:false}:options);};`);
if (o.rejectIntent) fs.appendFileSync(shim, `Bots.prototype.prepareStart=()=>({ok:false,reason:'Private injected intent persistence failure.'});`);
b.env.CODEX_HOME = codexHome;
b.env.NODE_OPTIONS = `${b.env.NODE_OPTIONS || ''} --import ${shim}`.trim();
  // Its own stand-in bot: the turn runs the one command of this case and says how it ended.
  fs.writeFileSync(path.join(root, 'bin/codex'), `#!${process.execPath}
if(process.argv.includes('--version')){console.log('codex-cli fixture');process.exit(0);}const fs=require('node:fs');(async()=>{let stdin='';if(process.argv.at(-1)==='-')for await(const p of process.stdin)stdin+=p;const say=o=>console.log(JSON.stringify(o));
fs.appendFileSync(${JSON.stringify(path.join(root, 'launches'))},JSON.stringify({prompt:stdin||process.argv.at(-1)})+'\\n');say({type:'thread.started',thread_id:require('node:crypto').randomUUID()});
const c=JSON.parse(fs.readFileSync(${JSON.stringify(path.join(root, 'command.json'))},'utf8')),r=require('node:child_process').spawnSync(process.execPath,[${JSON.stringify(path.join(repo, 'scripts'))}+'/'+c.script,...c.args],{encoding:'utf8',cwd:c.cwd});
fs.writeFileSync(${JSON.stringify(path.join(root, 'command-result.json'))},JSON.stringify({status:r.status,out:r.stdout,err:r.stderr}));
say({type:'item.completed',item:{type:'agent_message',text:'About: the command. Exit '+r.status+'.'}});say({type:'turn.completed'});})();`, { mode: 0o700 });
const project = path.join(b.home, 'project'), data = path.join(root, 'data/terminal-workspace'), requests = path.join(data, 'child-requests');
let app = null;
try {
  fs.mkdirSync(b.folder, { recursive: true, mode: 0o700 }); fs.mkdirSync(project, { recursive: true }); fs.writeFileSync(path.join(project, 'package.json'), '{}');
  fs.mkdirSync(requests, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(data, 'workspace.json'), JSON.stringify({ groups: [{ id: 'private-project', name: 'Private project', projectRoot: project }], tabs: [] }));
  fs.writeFileSync(path.join(b.folder, 'bot.json'), JSON.stringify({ id, name: 'Start door', generationId: '11111111-1111-4111-8111-111111111112', cwd: project, createdAt: Date.now(), ...(o.bot || {}) }));
  fs.writeFileSync(path.join(b.folder, 'chat.jsonl'), [{ id: 'first', at: 1, role: 'note', text: 'start' }, ...(o.leftover ? [{ id: 'old', at: 2, role: 'operator', origin: 'owner', text: 'an old message from 2 Nov' }, { id: 'oldb', at: 3, role: 'bot', text: 'I answered that.' }] : []), ...(o.rows || [])].map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
  fs.writeFileSync(`${b.config}/bots/provider-state.json`, JSON.stringify({ version: 1, bots: { [id]: { provider: 'codex', active: 'codex', fallback: null, model: null, sessions: { codex: null, claude: { id: '11111111-1111-4111-8111-111111111113', started: false } } } } }));
  if (o.helpers) fs.writeFileSync(path.join(b.folder, 'helpers.json'), JSON.stringify(o.helpers), { mode: 0o600 });
  if (o.moved) await moveToRecord(b.folder, { approved: true });
  // The coach's shape: a saved row of the old queue, answered long ago.
  if (o.leftover) updateBotState(b.folder, (bot) => { const old = 'an old message from 2 Nov', brainSha256 = assignmentDigest(old); bot.queued = [old]; bot.ownerTaskIntake = { version: 1, state: 'cancelled', messageId: 'old', brainSha256, origins: [{ messageId: 'old', brainSha256 }] }; return bot; });
  fs.writeFileSync(path.join(root, 'command.json'), JSON.stringify({ script: 'termfleet-team.mjs', cwd: project, args: [], ...o.command }, (k, v) => (v === '$PROJECT' ? project : v)));
  // A stand-in app: it listens, takes a request, and says what the real one says.
  const taken = [], tasks = new Map(), intentsBeforeDispatch = [], intentChecks = [], read = (t) => tasks.get(t) || '';
  if (o.app !== false) app = setInterval(() => {
    fs.writeFileSync(path.join(requests, '.listener'), String(Date.now()));
    for (const name of fs.readdirSync(requests).filter((n) => n.endsWith('.request.json'))) {
      const request = JSON.parse(fs.readFileSync(path.join(requests, name), 'utf8')); taken.push(request); try { tasks.set(request.task, fs.readFileSync(/Read (\S+\.md)/.exec(request.task)[1], 'utf8')); } catch { /* short task */ } fs.rmSync(path.join(requests, name));
      const intent = parseLines(chatStore(b.folder).strictText()).find(row => row.launchIntent?.launchId === request.requestId)?.launchIntent;
      intentsBeforeDispatch.push(Boolean(intent && JSON.stringify(intent.request) === JSON.stringify(request)
        && intent.task === (read(request.task) || request.task) && intent.authority.turnId));
      intentChecks.push({ present: Boolean(intent), request: intent && JSON.stringify(intent.request) === JSON.stringify(request), task: intent && intent.task === (read(request.task) || request.task), authority: Boolean(intent?.authority.turnId) });
      fs.writeFileSync(path.join(requests, `${request.requestId}.result.json`), JSON.stringify(o.refuse ? { requestId: request.requestId, ok: false, detail: o.refuse } : { requestId: request.requestId, ok: true, childPaneId: 'terminal-standin', childTabId: 'tab', provider: request.provider, model: request.model, effort: request.effort }));
    }
  }, 200);
  await b.start();
  for (const destination of [b.config, b.req, b.folder, b.env.TC_CONFIG_DIR, path.dirname(b.folder)]) {
    const relative = path.relative(fs.realpathSync(root), path.resolve(destination));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Private owner receipt storage required before send.');
  }
  await b.send('RUNCMD now');
  const file = path.join(root, 'command-result.json');
  const result = await until('the command ran', () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }, 60000);
  await until('turn over', async () => { const v = await b.view(); return v.bot.state !== 'working' && v.messages.some((m) => m.role === 'bot'); }, 30000); await sleep(300);
  const view = await b.view(), rows = parseLines(chatStore(b.folder).text());
  const list = (await b.http('GET', '/api/bots')).body.bots.find((x) => x.id === id);
  let helpers = []; try { helpers = JSON.parse(fs.readFileSync(path.join(b.folder, 'helpers.json'), 'utf8')); } catch { /* none */ }
  console.log(JSON.stringify({ status: result.status, out: result.out, err: result.err, intentsBeforeDispatch, intentChecks, entries: rows.filter((r) => r.role === 'start-request' && !r.entry), shown: view.messages.filter((m) => m.role === 'start-request').length,
    handoffs: rows.filter((r) => r.role === 'handoff').map((r) => r.text), helpers: helpers.filter((h) => h.paneId === 'terminal-standin').length, requests: taken.map((r) => ({ provider: r.provider, cwd: r.cwd === project ? 'project' : r.cwd, near: r.near === project, task: r.task + read(r.task) })),
    prompt: b.launches().at(-1)?.prompt || '', last: list?.lastText ?? list?.last ?? null, queued: rows.filter((r) => r.entry === 'waiting' && r.oldRow === 0) }));
} finally { clearInterval(app); await b.stop().catch(() => {}); await sleep(200); fs.rmSync(root, { recursive: true, force: true }); }
  process.exit(0);
}

const run = (o) => new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_TEST_CONTEXT: '', START_DOOR_CASE: JSON.stringify(o) } }); let out = '', err = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
  c.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').at(-1))); } catch { reject(Error(`scenario: ${err.slice(-800)} ${out.slice(-300)}`)); } });
});
const start = (...extra) => ({ command: { args: ['start', '--provider', 'codex', '--model', 'fixture-small', '--effort', 'low', '--why', 'a small well specified check', '--task', 'Look at the project and report one line', '--cwd', '$PROJECT', '--no-req', 'a private check', '--no-wait', ...extra] } });
const answer = (r) => ({ status: r.status, started: r.requests.length, helpers: r.helpers, handoffs: r.handoffs, entries: r.entries.map((e) => [e.state, e.reason ?? null, e.pane ?? null]), shown: r.shown });
const question = { id: 'q1', at: 2, role: 'bot', text: '', question: { text: 'May I publish it?', options: ['Approve', 'Decline'] } };

test('the same start, with and without a leftover saved row, on the old file and on the record: one identical answer', { timeout: 240000 }, async () => {
  const all = []; for (const o of [{}, { leftover: true }, { moved: true }, { moved: true, leftover: true }]) all.push(await run({ ...start(), ...o }));
  for (const r of all) assert.deepEqual(answer(r), answer(all[0]));
  assert.deepEqual(all.map(r => r.intentsBeforeDispatch), [[false], [true], [false], [true]],
    'New protected owner turns retain their contract; previously queued ordinary turns retain exact intent.');
  assert.deepEqual(answer(all[0]), { status: 0, started: 1, helpers: 1, handoffs: ['Look at the project and report one line'], entries: [['started', null, 'terminal-standin']], shown: 0 }, all[0].err);
  assert.deepEqual([all[1], all[3]].map((r) => r.queued.map((e) => [e.state, e.reason])), [[['not-owed', 'The bot answered after this message.']], [['not-owed', 'The bot answered after this message.']]], 'the leftover row is closed by the rule, and nothing is asked');
  for (const r of all) assert.doesNotMatch(r.prompt, /termfleet-team start --provider codex --project-id/, 'no second command is taught');
});

test('a refused start is stored with its plain reason, and the reason reaches the bot', { timeout: 240000 }, async () => {
  for (const o of [{}, { moved: true, leftover: true }]) {
    const app = await run({ ...start(), ...o, refuse: 'Codex launch denied: the plan limit is reached' });
    assert.equal(app.status, 3); assert.equal(app.entries.length, 1); assert.equal(app.entries[0].state, 'refused'); assert.match(app.entries[0].reason, /plan limit is reached/); assert.match(app.err, /plan limit is reached/);
    const why = await run({ ...o, command: { args: ['start', '--provider', 'codex', '--model', 'fixture-small', '--effort', 'low', '--task', 'x', '--cwd', '$PROJECT', '--no-req', 'private', '--no-wait'] } });
    assert.notEqual(why.status, 0); assert.equal(why.requests.length, 0); assert.deepEqual(why.entries.map((e) => e.state), ['refused']); assert.ok(why.entries[0].reason.length > 10);
    const folder = await run({ ...o, command: { args: ['start', '--provider', 'codex', '--model', 'fixture-small', '--effort', 'low', '--why', 'a small well specified check', '--task', 'x', '--cwd', '/nowhere-at-all', '--no-req', 'private', '--no-wait'] } });
    assert.deepEqual(folder.entries.map((e) => e.state), ['refused']); assert.match(folder.entries[0].reason, /does not exist/);
  }
});

test('a start by project uses his own request words, through the same door, and waits for an open approval', { timeout: 240000 }, async () => {
  const command = { args: ['start', '--provider', 'codex', '--model', 'fixture-small', '--effort', 'low', '--project-id', 'private-project', '--why', 'a small well specified check', '--json', '--no-wait'] };
  for (const o of [{}, { leftover: true, moved: true }]) {
    const r = await run({ ...o, command });
    assert.equal(r.status, 0, r.err); assert.equal(r.requests.length, 1); assert.deepEqual([r.requests[0].cwd, r.requests[0].near], ['project', true]); assert.match(r.requests[0].task, /RUNCMD now/);
    assert.deepEqual(r.entries.map((e) => [e.state, e.pane]), [['started', 'terminal-standin']]);
    const held = await run({ ...o, command, rows: [question] });
    assert.notEqual(held.status, 0); assert.equal(held.requests.length, 0); assert.equal(held.entries[0].state, 'refused'); assert.match(held.entries[0].reason, /question|approval/);
  }
});

test('the child command goes through the same door', { timeout: 120000 }, async () => {
  for (const o of [{}, { leftover: true }]) {
    const r = await run({ ...o, command: { script: 'termfleet-child.mjs', args: ['spawn', '--provider', 'codex', '--model', 'fixture-small', '--effort', 'low', '--why', 'a small well specified check', '--task', 'Look at it', '--cwd', '$PROJECT'] } });
    assert.equal(r.status, 0, r.err); assert.deepEqual(r.entries.map((e) => [e.state, e.pane]), [['started', 'terminal-standin']]);
    assert.deepEqual(r.intentsBeforeDispatch, [Boolean(o.leftover)], 'Only ordinary turns retain intent.');
  }
});

test('a long staged task is saved in full before the child request is published', { timeout: 120000 }, async () => {
  const words = '# Private long task\n' + 'Keep every private instruction exactly.\n'.repeat(300) + 'Last instruction.';
  for (const moved of [false, true]) {
    const r = await run({ ...start('--task', words), moved, routine: true });
    assert.equal(r.status, 0, r.err);
    assert.deepEqual(r.intentsBeforeDispatch, [true], JSON.stringify(r.intentChecks));
    assert.ok(r.entries[0].launchIntent.task.includes(words));
    assert.deepEqual([r.entries[0].launchIntent.request.model, r.entries[0].launchIntent.request.effort], ['fixture-small', 'low']);
  }
});

test('ordinary routine starts retain exact intent through both command entry points', { timeout: 120000 }, async () => {
  for (const moved of [false, true]) for (const script of ['termfleet-team.mjs', 'termfleet-child.mjs']) {
    const command = script === 'termfleet-team.mjs' ? start().command : { script, args: ['spawn', '--provider', 'codex', '--model', 'fixture-small', '--effort', 'low', '--why', 'a small well specified check', '--task', 'Look at it', '--cwd', '$PROJECT'] };
    const r = await run({ command, moved, routine: true });
    assert.equal(r.status, 0, r.err);
    assert.deepEqual(r.intentsBeforeDispatch, [true], JSON.stringify(r.intentChecks));
    assert.equal(r.entries[0].launchIntent.authority.cause.kind, 'routine');
  }
});

test('an unconfirmed intent prevents native request publication', { timeout: 30000 }, async () => {
  const r = await run({ ...start(), routine: true, rejectIntent: true });
  assert.notEqual(r.status, 0);
  assert.deepEqual(r.requests, []);
  assert.match(r.err, /intent persistence failure/);
});

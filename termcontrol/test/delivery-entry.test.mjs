// One message a bot sends to an agent, one delivery entry, one state: received only from the receiver's OWN record, and every one
// ends received, refused or lost within one bound. Same on the old file and on the record, for Claude and for Codex receivers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Bots, brokenHandoff } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { confirmReceipt } from '../bridge/delivery.mjs';
import { moveToRecord, RecordKeeper } from '../bridge/chat-record.mjs';

const M = 60_000, SID = '01a1a80c-0470-7a10-ad80-5daf648906ab';
async function setup(t, { moved = false, provider = 'claude', helpers = [], rows = [] } = {}) {
  const dir = fs.mkdtempSync('/tmp/tc-de-'), home = path.join(dir, 'home');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}'); fs.writeFileSync(path.join(home, '.claude/.credentials.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const turns = [], clock = { now: Date.now() }, record = path.join(dir, 'receiver.jsonl');
  const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, checks: { home, socket: path.join(home, 'daemon.sock') }, notify: () => {}, now: () => clock.now, run: async (...args) => { turns.push(JSON.stringify(args)); return { text: 'בדקתי.' }; } });
  bots.requirementsDir = path.join(dir, 'req');
  bots.receiverRecords = { transcriptPath: (p) => (p.sessionId === SID && fs.existsSync(record) ? record : null), fresh: () => null };
  const { bot } = bots.create({ name: 'Hands', cwd: os.tmpdir() }), folder = bots.folder(bot.id);
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), [{ id: 'o1', at: clock.now - 1000, role: 'operator', origin: 'owner', text: 'תבדוק' }, ...rows].map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
  if (helpers.length) fs.writeFileSync(path.join(folder, 'helpers.json'), JSON.stringify(helpers), { mode: 0o600 });
  let keeper = null;
  if (moved) { await moveToRecord(folder, { approved: true }); keeper = new RecordKeeper({ retryMs: 50 }); keeper.keep(folder); }
  t.after(async () => { keeper?.close(); await new Promise((r) => setTimeout(r, 80)); fs.rmSync(dir, { recursive: true, force: true }); });
  const idle = async () => { for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await new Promise((r) => setTimeout(r, 5)); };
  const seen = new Map();
  const look = async (panes, { forward = M, available = true, n = 1 } = {}) => { for (let i = 0; i < n; i++) { clock.now += forward; await checkBotEvents({ bots, seen, now: clock.now, available, panes, readAsk: async () => null, notify: () => {}, closeCheck: () => [] }); await idle(); } };
  const note = (body) => bots.noteDelivery?.(bot.id, body) || {};
  const ask = (delivery = 'D-000000aa', extra = {}) => note({ state: 'asked', delivery, pane: 'terminal-a', provider, sessionId: SID, to: 'Maya', words: 'run the tests', kind: 'ask', owes: true, task: 'the tests', ...extra });
  // What each agent writes when it READ the message. `typed` is what it holds before that, or text that only mentions the mark.
  const stamp = () => new Date(Math.max(clock.now, Date.now())).toISOString();
  const read = (delivery = 'D-000000aa') => fs.appendFileSync(record, JSON.stringify(provider === 'codex'
    ? { timestamp: stamp(), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `run the tests [delivery ${delivery}]` }] } }
    : { timestamp: stamp(), type: 'user', sessionId: SID, message: { role: 'user', content: `run the tests [delivery ${delivery}]` } }) + '\n');
  const mention = (delivery = 'D-000000aa') => fs.appendFileSync(record, [{ timestamp: stamp(), type: 'queue-operation', operation: 'enqueue', sessionId: SID, content: `[delivery ${delivery}]` },
    { timestamp: stamp(), type: 'assistant', sessionId: SID, message: { role: 'assistant', content: `[delivery ${delivery}]` } }, { timestamp: stamp(), type: 'response_item', payload: { type: 'function_call_output', output: `[delivery ${delivery}]` } }].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const all = () => bots.messages(bot.id);
  return { bots, id: bot.id, folder, clock, turns, look, note, ask, read, mention, record, all, entry: (d = 'D-000000aa') => all().filter((m) => m.entry === 'delivery' && m.delivery === d).at(-1) || {}, drawn: () => all().filter((m) => m.role === 'handoff'), work: () => all().filter((m) => m.entry === 'hand-off') };
}
const pane = (turn, provider = 'claude', id = 'terminal-a') => ({ id, provider, sessionId: SID, turn, alive: true });

for (const moved of [false, true]) for (const provider of ['claude', 'codex']) {
  const where = `${provider}, ${moved ? 'on the record' : 'on the old file'}`;
  test(`typed is not received; received is the receiver's own record, once, and the hand-off starts with it (${where})`, async (t) => {
    const f = await setup(t, { moved, provider });
    f.ask(); f.note({ state: 'typed', delivery: 'D-000000aa' });
    f.mention(); // in its queue, in what it said, in a tool's output: not read
    f.note({ state: 'received', delivery: 'D-000000aa' }); // a command may not claim it
    await f.look([pane('working', provider)], { n: 3 });
    assert.equal(f.entry().state, 'typed'); assert.equal(f.drawn().length, 0, 'no "Handed to"'); assert.equal(f.work()[0]?.state, 'asked', 'its running turn is not this work');
    f.read(); f.read();
    await f.look([pane('working', provider)], { n: 4 });
    assert.equal(f.entry().state, 'received'); assert.ok(f.entry().proof?.sessionId === SID);
    assert.deepEqual(f.drawn().map((m) => [m.pane, m.to, m.text]), [['terminal-a', 'Maya', 'run the tests']], 'seen again and again, one change, one row');
    assert.notEqual(f.work()[0].state, 'asked');
    f.note({ state: 'refused', delivery: 'D-000000aa', reason: 'too late' }); assert.equal(f.entry().state, 'received');
    assert.equal(f.bots.view(f.id).messages.some((m) => m.entry), false, 'entries are never drawn');
  });

  test(`a held message is not handed over, and one that is never read is lost at the bound with a reason; the bot is told once (${where})`, async (t) => {
    const f = await setup(t, { moved, provider });
    f.ask(); f.note({ state: 'held', delivery: 'D-000000aa' });
    await f.look([pane('idle', provider)], { n: 29 });
    assert.equal(f.entry().state, 'held'); assert.equal(f.drawn().length, 0); assert.equal(f.work()[0]?.state, 'asked'); assert.equal(f.all().some((m) => m.system === 'finished'), false);
    assert.ok(brokenHandoff("I'll send it to the agent.", f.all(), 0), 'a held message is no hand-off');
    await f.look([pane('idle', provider)], { n: 30 });
    assert.equal(f.entry().state, 'lost'); assert.ok(f.entry().reason);
    assert.deepEqual([f.work()[0].state, f.work()[0].reason], ['refused', f.entry().reason]);
    assert.equal(f.turns.filter((x) => x.includes('was not received')).length, 1, 'the bot knows, once');
    assert.equal(f.all().some((m) => m.handOffId || m.role === 'event'), false, 'nothing new is drawn');
    f.read(); await f.look([pane('idle', provider)]); assert.equal(f.entry().state, 'received', 'found late still counts');
  });
}

test('refused keeps its reason and is final; a closed terminal loses the message; while the terminal service is away the clock waits', async (t) => {
  const f = await setup(t);
  f.ask(); f.note({ state: 'refused', delivery: 'D-000000aa', reason: 'It is waiting for a trust question.', told: true });
  f.read(); await f.look([pane('idle')], { n: 2 });
  assert.deepEqual([f.entry().state, f.entry().reason, f.work()[0]?.state], ['refused', 'It is waiting for a trust question.', 'refused']);
  f.ask('D-000000bb'); f.note({ state: 'typed', delivery: 'D-000000bb' });
  await f.look([], { n: 90, available: false }); assert.equal(f.entry('D-000000bb').state, 'typed');
  await f.look([], { n: 3 }); assert.equal(f.entry('D-000000bb').state, 'lost'); assert.match(f.entry('D-000000bb').reason, /closed/);
  f.ask('D-000000cc'); f.note({ state: 'typed', delivery: 'D-000000cc', told: true });
  const before = f.turns.length; await f.look([pane('idle')], { n: 40 });
  assert.equal(f.entry('D-000000cc').state, 'lost'); assert.equal(f.turns.length, before, 'what the bot was told already is not told again');
});

test('an agent that keeps no record ends as unverified, never as lost: the bot is told exactly that, once; a begun turn still shows "Handed to"', async (t) => {
  const f = await setup(t, { provider: 'opencode' });
  f.ask(); f.note({ state: 'typed', delivery: 'D-000000aa' }); f.read();
  await f.look([pane('idle', 'opencode')], { n: 40 });
  assert.equal(f.entry().state, 'unverified'); assert.match(f.entry().reason, /cannot be checked/); assert.equal(f.drawn().length, 0);
  assert.equal(f.turns.filter((x) => x.includes('cannot be checked')).length, 1); assert.equal(f.turns.some((x) => x.includes('was not received')), false);
  f.ask('D-000000bb'); f.note({ state: 'typed', delivery: 'D-000000bb', turnStarted: true, told: true });
  assert.deepEqual([f.entry('D-000000bb').state, f.entry('D-000000bb').reason === f.entry().reason], ['unverified', true]);
  assert.deepEqual(f.drawn().map((m) => [m.to, m.text, m.unverified]), [['Maya', 'run the tests', true]]); assert.equal(f.work()[1].state, 'started');
  assert.equal(brokenHandoff("I'll send it to the agent.", f.all(), 0), null);
  const before = f.turns.length; await f.look([], { n: 60 });
  assert.equal(f.entry('D-000000bb').state, 'unverified'); assert.equal(f.turns.filter((x) => x.includes('cannot be checked')).length, 1, 'said in the call already');
  const codex = await setup(t, { provider: 'codex' }); codex.ask(); codex.note({ state: 'typed', delivery: 'D-000000aa', turnStarted: true });
  assert.equal(codex.entry().state, 'typed', 'an agent with a record is held to it'); assert.equal(codex.drawn().length, 0);
});

test('nothing is sent when the entry cannot be recorded, and one mark is one entry', async (t) => {
  const f = await setup(t);
  assert.equal(f.ask().ok, true); assert.equal(f.ask().ok, false); assert.equal(f.ask('not a mark').ok, false);
  assert.equal(f.all().filter((m) => m.entry === 'delivery').length, 1);
});

test('a started turn or raw text in a record is not receipt; the message an agent took from its queue mid-turn is', async (t) => {
  const f = await setup(t), p = pane('working');
  const deps = { panes: async () => [p], screen: async () => '', transcript: () => (fs.existsSync(f.record) ? f.record : null), write: async () => {}, pending: () => [], fresh: () => null };
  const started = await confirmReceipt({ ...p, turn: 'idle' }, { token: '[delivery D-000000aa]', timeoutMs: 60, pollMs: 10, deps });
  assert.equal(started.received, false, 'it began some turn'); assert.equal(started.queued, true);
  f.mention();
  assert.equal((await confirmReceipt(p, { token: '[delivery D-000000aa]', wasBusy: true, timeoutMs: 60, pollMs: 10, deps })).received, false, 'the mark elsewhere in the record');
  fs.appendFileSync(f.record, JSON.stringify({ timestamp: new Date().toISOString(), type: 'attachment', session_id: SID, attachment: { type: 'queued_command', prompt: 'run the tests [delivery D-000000aa]' } }) + '\n');
  assert.equal((await confirmReceipt(p, { token: '[delivery D-000000aa]', wasBusy: true, timeoutMs: 300, pollMs: 10, deps })).received, true);
});

test('what was sent before the rule ends quietly, once, with nothing said and nothing edited', async (t) => {
  const at = Date.now() - 20 * 24 * 60 * M;
  const rows = [...Array.from({ length: 9 }, (_, i) => ({ id: `h${i}`, at: at + i, role: 'handoff', pane: `terminal-${i}`, to: 'Maya', text: `old ${i}` })), { id: 'n', at, role: 'handoff', pane: 'terminal-n', to: 'Maya', text: 'NOT delivered: it was stuck' }];
  const f = await setup(t, { rows, helpers: [{ paneId: 'terminal-r', provider: 'codex', followed: true, at, reserved: { delivery: 'D-000000dd', at } }] });
  await f.look([pane('idle', 'codex', 'terminal-r')], { n: 40 });
  const e = f.all().filter((m) => m.entry === 'delivery');
  assert.deepEqual(e.map((x) => [x.state, x.settles?.length || x.delivery]), [['lost', 9], ['refused', 1], ['lost', 'D-000000dd']]); assert.ok(e.every((x) => x.quiet && x.reason)); assert.deepEqual(e[1].settles, ['n']);
  assert.deepEqual(f.drawn(), rows); assert.equal(f.turns.length, 0); assert.equal(f.all().some((m) => m.handOffId || m.role === 'event'), false);
});

test('no other place decides delivery', () => {
  const src = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.doesNotMatch(src('../bridge/bot-events.mjs'), /role === 'handoff'|reservationDelivered|settleReservations/);
  assert.doesNotMatch(src('../bridge/bots.mjs'), /settleReservations|role === 'handoff' && Number\(x\.at\)/);
  assert.doesNotMatch(src('../../scripts/termfleet-team.mjs'), /reserved: |settleOwnReservation|role: 'handoff', pane: pane\.id, to: name, text: text/);
  assert.doesNotMatch(src('../../scripts/lib/contract-send.mjs'), /role === 'handoff'/);
});

// Copies of real bots, given by path and never stored here: TF_DELIVERY_BOTS=<folder of bot folders>.
test('every send of copied bots has a final state, and nothing is said', async (t) => {
  const given = process.env.TF_DELIVERY_BOTS; if (!given) return;
  const dir = fs.mkdtempSync('/tmp/tc-dec-'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(given, path.join(dir, 'bots'), { recursive: true });
  const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, notify: () => {}, checks: { home: dir, socket: '/nonexistent' }, run: async () => { throw Error('no turn may run'); } }); bots.requirementsDir = path.join(dir, 'req'); bots.drain = () => {};
  const rows = (id) => JSON.stringify(bots.messages(id).filter((m) => !m.entry)), was = Object.fromEntries(bots.list().map((b) => [b.id, rows(b.id)])), count = {};
  for (let i = 0; i < 2; i++) await checkBotEvents({ bots, seen: new Map(), panes: [], readAsk: async () => null, notify: () => { throw Error('no notification'); }, closeCheck: () => [] });
  for (const b of bots.list()) { const e = bots.messages(b.id).filter((m) => m.entry === 'delivery'), sent = bots.messages(b.id).filter((m) => m.role === 'handoff'); count[b.name] = sent.length; assert.ok(sent.every((s) => e.some((x) => x.settles?.includes(s.id) && ['received', 'refused', 'lost'].includes(x.state) && x.quiet)), b.name); assert.equal(rows(b.id), was[b.id], `${b.name}: nothing was said or edited`); }
  console.log('settled quietly', JSON.stringify(count), Object.values(count).reduce((a, n) => a + n, 0));
});

// The real command, with a stand-in bridge and a stand-in agent: nothing is typed anywhere.
const CLI_LOADER = `
export async function load(url, context, next) {
 let code;
 if(url.endsWith('/scripts/termfleet-child.mjs')) code='export * from '+JSON.stringify(url+'?actual')+';export const resolveCaller=()=>({kind:"bot",botId:"aaaaaaaaaaaa",name:"Audit"});';
 if(url.endsWith('/scripts/lib/bot-caller.mjs')) code='export * from '+JSON.stringify(url+'?actual')+';export const resolveBotCaller=()=>({botId:"aaaaaaaaaaaa",botFolder:process.env.AUDIT_BOT_FOLDER});';
 if(url.endsWith('/termcontrol/bridge/orchestrate.mjs')) code=\`
  import fs from 'node:fs';
  export * from '\${url}?actual';
  const pane={id:'worker',provider:'opencode',sessionId:'session',turn:'idle',project:'test',alive:true};
  export const fleetPanes=async()=>[pane];
  export const resolvePane=()=>({pane});
  export const delegate=async()=>{fs.writeFileSync(process.env.AUDIT_SENT,'typed');return process.env.AUDIT_HELD==='1'?{ok:true,held:true}:process.env.AUDIT_ERROR==='1'?{error:'It is gone.',notSent:true}:{ok:true};};
 \`;
 if(url.endsWith('/termcontrol/bridge/delivery.mjs')) code=\`
  export * from '\${url}?actual';
  export const confirmReceipt=async()=>({received:process.env.AUDIT_RECEIVED==='1',queued:process.env.AUDIT_RECEIVED!=='1',notes:[],message:'not read yet'});
 \`;
 return code ? {format:'module',shortCircuit:true,source:code} : next(url,context);
}
`;
async function cli(t, env = {}, { record = true, confirms = true } = {}) {
  const dir = fs.mkdtempSync('/tmp/tc-dcl-'), calls = []; t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { const body = JSON.parse(b || '{}'); calls.push({ url: req.url, sentBefore: fs.existsSync(path.join(dir, 'sent')), ...body });
    res.end(JSON.stringify(body.op === 'delivery' && body.state === 'asked' ? { ok: record, state: 'asked' } : { ok: true, state: body.state === 'received' && !confirms ? 'typed' : body.state })); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  fs.writeFileSync(path.join(dir, 'loader.mjs'), CLI_LOADER); fs.mkdirSync(path.join(dir, 'req'));
  const child = spawn(process.execPath, ['--experimental-loader', path.join(dir, 'loader.mjs'), fileURLToPath(new URL('../../scripts/termfleet-team.mjs', import.meta.url)), 'send', 'worker', 'run the tests', '--no-req', 'a plain question', '--json'],
    { env: { PATH: process.env.PATH, HOME: dir, TC_CONFIG_DIR: dir, TERMFLEET_REQ_DIR: path.join(dir, 'req'), XDG_DATA_HOME: path.join(dir, 'data'), TERMFLEET_DAEMON_SOCKET: path.join(dir, 'absent.sock'), AUDIT_BOT_FOLDER: dir, AUDIT_SENT: path.join(dir, 'sent'), TERMFLEET_BOT_ID: 'aaaaaaaaaaaa', TERMFLEET_BOT_CALLER_TOKEN: 'a'.repeat(64), TERMFLEET_BOT_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, ...env } });
  let out = '', err = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (err += d));
  const status = await new Promise((r) => child.on('close', r));
  const helpers = fs.existsSync(path.join(dir, 'helpers.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'helpers.json'), 'utf8')) : [];
  return { status, out, err, helpers, typed: fs.existsSync(path.join(dir, 'sent')), calls, states: calls.filter((c) => c.op === 'delivery').map((c) => c.state), rows: calls.filter((c) => c.role === 'handoff') };
}
test('the send command records before it types, says only what it did, and draws no "Handed to" itself', async (t) => {
  const held = await cli(t, { AUDIT_HELD: '1' });
  assert.deepEqual([held.states, held.status === 0 ? '' : held.err], [['asked', 'held'], '']); assert.equal(held.calls[0].sentBefore, false); assert.equal(held.rows.length, 0);
  assert.equal(JSON.parse(held.out).received, false); assert.equal(held.helpers[0]?.sentAs, held.calls[0].delivery);
  const typed = await cli(t, {}); assert.deepEqual(typed.states, ['asked', 'typed']); assert.equal(typed.rows.length, 0);
  const got = await cli(t, { AUDIT_RECEIVED: '1' }); assert.deepEqual(got.states, ['asked', 'typed', 'received']); assert.equal(got.rows.length, 0); assert.equal(JSON.parse(got.out).received, true);
  const claimed = await cli(t, { AUDIT_RECEIVED: '1' }, { confirms: false }); assert.equal(JSON.parse(claimed.out).received, false, 'the entry decides, not the command');
  const gone = await cli(t, { AUDIT_ERROR: '1' }); assert.deepEqual(gone.states, ['asked', 'refused']); assert.notEqual(gone.status, 0); assert.equal(gone.calls.find((c) => c.state === 'refused').reason, 'It is gone.');
  const unrecorded = await cli(t, {}, { record: false }); assert.equal(unrecorded.typed, false, 'not recorded, not sent'); assert.notEqual(unrecorded.status, 0);
});

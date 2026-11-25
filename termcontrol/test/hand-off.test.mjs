// One hand-off, one entry, one state: every started hand-off ends as reported (the bot told him) or as lost (with a reason, said
// once), and what was handed off before the rule is settled quietly. Same on the old file and on the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents, helperState } from '../bridge/bot-events.mjs';
import { moveToRecord, RecordKeeper } from '../bridge/chat-record.mjs';

const M = 60_000, BOUND = 30 * M;
async function setup(t, { moved = false, helpers = [], events = null, rows = [], run } = {}) {
  const dir = fs.mkdtempSync('/tmp/tc-ho-'), home = path.join(dir, 'home');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}'); fs.writeFileSync(path.join(home, '.claude/.credentials.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const turns = [], clock = { now: Date.now() };
  const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, checks: { home, socket: path.join(home, 'daemon.sock') }, notify: () => {}, now: () => clock.now, run: async (...args) => { turns.push(JSON.stringify(args)); return run ? run(turns.length) : { text: 'הסוכן סיים, בדקתי והכול תקין.' }; } });
  bots.requirementsDir = path.join(dir, 'req');
  const { bot } = bots.create({ name: 'Hands', cwd: os.tmpdir() }), folder = bots.folder(bot.id);
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), [{ id: 'o1', at: clock.now - 1000, role: 'operator', origin: 'owner', text: 'תבדוק לי את הפרויקט' }, ...rows].map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
  if (helpers.length) fs.writeFileSync(path.join(folder, 'helpers.json'), JSON.stringify(helpers), { mode: 0o600 });
  if (events) { const b = bots.read(bot.id); b.helperEvents = events(bot.id); bots.writeHelperState(b); }
  let keeper = null;
  if (moved) { await moveToRecord(folder, { approved: true }); keeper = new RecordKeeper({ retryMs: 50 }); keeper.keep(folder); }
  t.after(async () => { keeper?.close(); await new Promise((r) => setTimeout(r, 80)); fs.rmSync(dir, { recursive: true, force: true }); });
  const seen = new Map(), idle = async () => { for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await new Promise((r) => setTimeout(r, 5)); };
  const look = async (panes, { forward = M, available = true } = {}) => { clock.now += forward; await checkBotEvents({ bots, seen, now: clock.now, available, panes, readAsk: async () => null, notify: () => {}, closeCheck: () => [] }); await idle(); };
  const caller = { botId: bot.id };
  const start = (pane = 'terminal-a', task = 'בדיקת הפרויקט') => {
    const asked = bots.askStart(caller, { form: 'task', provider: 'claude', task }); bots.settleStart(bot.id, { id: asked.id, state: 'started', pane });
    const list = helpers.concat(JSON.parse(fs.existsSync(path.join(folder, 'helpers.json')) ? fs.readFileSync(path.join(folder, 'helpers.json'), 'utf8') : '[]'));
    fs.writeFileSync(path.join(folder, 'helpers.json'), JSON.stringify([...list, { paneId: pane, provider: 'claude', task, at: clock.now }]), { mode: 0o600 });
  };
  return { bots, id: bot.id, clock, turns, look, start, idle, seen, entries: () => bots.messages(bot.id).filter((m) => m.role === 'hand-off'), entry: (i) => bots.messages(bot.id).filter((m) => m.role === 'hand-off')[i] || {}, said: () => bots.messages(bot.id).filter((m) => m.role === 'bot' && m.handOffId) };
}
const pane = (turn, id = 'terminal-a') => ({ id, provider: 'claude', turn, alive: true });

for (const moved of [false, true]) {
  const where = moved ? 'on the record' : 'on the old file';
  test(`a started hand-off that finishes is reported, and the entry names the message that told him (${where})`, async (t) => {
    const f = await setup(t, { moved }); f.start();
    assert.deepEqual(f.entries().map((e) => [e.state, e.pane, Boolean(e.startId)]), [['started', 'terminal-a', true]]);
    await f.look([pane('working')]); assert.equal(f.entry(0).state, 'working');
    await f.look([pane('idle')]);
    const [e] = f.entries(); assert.equal(e.state, 'reported');
    assert.equal(f.bots.messages(f.id).find((m) => m.id === e.reportId)?.text.includes('הכול תקין'), true);
    assert.equal(f.bots.view(f.id).messages.some((m) => m.role === 'hand-off'), false, 'never drawn');
    for (let i = 0; i < 40; i++) await f.look([]); // long after, its terminal gone
    assert.equal(f.said().length, 0); assert.equal(f.turns.length, 1);
  });

  test(`a terminal that disappears mid-work becomes lost within the bound, and the bot says so once (${where})`, async (t) => {
    const f = await setup(t, { moved }); f.start();
    await f.look([pane('working')]);
    for (let i = 0; i < 29; i++) await f.look([]);
    assert.equal(f.entry(0).state, 'working', 'not before the bound');
    for (let i = 0; i < 3; i++) await f.look([]);
    assert.equal(f.entry(0).state, 'lost'); assert.ok(f.entry(0).reason);
    for (let i = 0; i < 60; i++) await f.look([]);
    assert.deepEqual(f.said().map((m) => m.text), ['איבדתי את הסוכן שעבד על "בדיקת הפרויקט" לפני שקיבלתי תוצאה: הטרמינל שלו נסגר. אני לא מחכה לו יותר. אם זה עדיין נחוץ, כתוב לי ואתחיל מחדש.']);
    assert.equal(f.said()[0].id, f.entry(0).reportId);
  });

  test(`what was handed off before the rule ends quietly: no open work, no message, nothing woken (${where})`, async (t) => {
    const old = Date.now() - 20 * 24 * 60 * M;
    const helpers = Array.from({ length: 12 }, (_, i) => ({ paneId: `terminal-old-${i}`, provider: 'codex', task: `old ${i}`, at: old + i, ...(i % 3 ? {} : { followed: true }) }));
    const events = (botId) => Object.fromEntries(['a', 'b', 'c'].map((k, i) => [k, { identity: { botId, paneId: `terminal-old-${i}`, incarnation: '1', provider: 'codex', sessionId: 's', turnId: `t${i}`, kind: 'completion' }, text: 'x', queueText: `q${i}`, state: 'observed', at: old, parentIdentity: { generationId: 'g', provider: 'codex', ownerMessageId: 'o1', stopId: null }, wakeVerdict: { failed: 'no-observation', since: old, shownAt: old } }]));
    const f = await setup(t, { moved, helpers, events }), before = f.bots.messages(f.id).length;
    for (let i = 0; i < 90; i++) await f.look([pane('idle', 'terminal-old-1')]);
    const e = f.entries();
    assert.equal(e.length, 15); assert.ok(e.every((x) => x.state === 'lost' && x.quiet && x.reason === "settled at the rule's start"));
    assert.equal(f.bots.messages(f.id).length - before, 15, 'only the entries themselves'); assert.equal(f.turns.length, 0);
    assert.equal(helperState(f.bots.summary(f.id), [pane('working', 'terminal-old-1')], f.clock.now, { bots: f.bots }).waitingOn, 0);
  });
}

test('a finish seen by more than one detector is one report', async (t) => {
  const f = await setup(t); f.start();
  f.bots.noteHandOff?.(f.id, { pane: 'terminal-a', kind: 'follow', state: 'started', task: 'the same terminal, followed' });
  await f.look([pane('working')]); await f.look([pane('idle')]);
  for (let i = 0; i < 6; i++) await f.look([pane('idle')]);   // idle again and again, and a new process with no memory
  f.seen.clear(); await f.look([pane('idle')]); await f.look([pane('idle')]);
  assert.equal(f.turns.length, 1); assert.deepEqual(f.entries().map((e) => e.state), ['reported', 'reported']);
  assert.equal(f.bots.messages(f.id).filter((m) => m.system === 'finished').length, 1);
});

test('idle without ever being seen working ends too: two minutes, whatever this process remembers', async (t) => {
  const f = await setup(t); f.start();
  for (let i = 0; i < 4; i++) await f.look([pane('idle')]);
  assert.equal(f.entry(0).state, 'reported');
});

test('finished but not reported is said once, and a later report still counts', async (t) => {
  const f = await setup(t, { run: () => ({ error: 'the model is away' }) }); f.start();
  await f.look([pane('working')]); await f.look([pane('idle')]);
  assert.equal(f.entry(0).state, 'finished');
  for (let i = 0; i < 40; i++) await f.look([pane('idle')]);
  assert.equal(f.entry(0).state, 'lost'); assert.equal(f.said().length, 1); assert.match(f.said()[0].text, /סיים, אבל לא הצלחתי לבדוק את התוצאה/);
});

test('while the terminal service is away nothing is called lost; a refused start and Stop say nothing', async (t) => {
  const f = await setup(t); f.start();
  await f.look([pane('working')]);
  for (let i = 0; i < 80; i++) await f.look([], { available: false });
  assert.equal(f.entry(0).state, 'working'); await f.look([pane('working')]); assert.equal(f.entry(0).state, 'working');
  const asked = f.bots.askStart({ botId: f.id }, { form: 'task', task: 'x' }); f.bots.settleStart(f.id, { id: asked.id, state: 'refused', reason: 'the plan limit is reached' });
  assert.deepEqual([f.entry(1).state, f.entry(1).reason], ['refused', 'the plan limit is reached']);
  f.bots.stop(f.id);
  for (let i = 0; i < 80; i++) await f.look([]);
  assert.equal(f.entry(0).state, 'lost'); assert.equal(f.said().length, 0);
});

test('list, chat cards and panel read the same entry', async (t) => {
  const f = await setup(t); f.start(); await f.look([pane('working')]);
  assert.equal(helperState(f.bots.summary(f.id), [pane('working')], f.clock.now, { bots: f.bots }).waitingOn, 1);
  await f.look([pane('idle')]);
  // He uses that terminal for something else now: the bot waits for nobody.
  assert.equal(helperState(f.bots.summary(f.id), [pane('working')], f.clock.now, { bots: f.bots }).waitingOn, 0);
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.equal(server.match(/const openWork = new Set\(bots\.handOffs\.open\(/g)?.length, 2, 'the page cards and the work panel');
});

// Copies of real bots, given by path and never stored here: TF_HANDOFF_BOTS=<folder of bot folders>.
test('every hand-off of copied bots ends reported or lost, and nothing is said', async (t) => {
  const given = process.env.TF_HANDOFF_BOTS; if (!given) return;
  const dir = fs.mkdtempSync('/tmp/tc-hoc-'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(given, path.join(dir, 'bots'), { recursive: true });
  const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, notify: () => {}, checks: { home: dir, socket: '/nonexistent' }, run: async () => { throw Error('no turn may run'); } }); bots.requirementsDir = path.join(dir, 'req'); bots.drain = () => {};
  const count = {}, rows = (id) => bots.messages(id).filter((m) => !['hand-off'].includes(m.role)).length, was = Object.fromEntries(bots.list().map((b) => [b.id, rows(b.id)]));
  for (let i = 0; i < 2; i++) await checkBotEvents({ bots, seen: new Map(), panes: [], readAsk: async () => null, notify: () => { throw Error('no notification'); }, closeCheck: () => [] });
  for (const b of bots.list()) { const e = bots.messages(b.id).filter((m) => m.role === 'hand-off'); count[b.name] = e.length; assert.ok(e.every((x) => x.state === 'lost' && x.quiet), b.name); assert.equal(rows(b.id), was[b.id], `${b.name}: nothing was said`); }
  assert.ok(Object.values(count).reduce((a, n) => a + n, 0) > 0, 'the old open ones have an end');
  console.log('settled quietly', JSON.stringify(count), Object.values(count).reduce((a, n) => a + n, 0));
});

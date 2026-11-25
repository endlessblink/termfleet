import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents, gitHead, helperState } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';
import { Routines } from '../bridge/routines.mjs';

// TF-096 part 7: "Bots wake on schedules and on events. Approvals nobody answers
// expire after 10 minutes".
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-events-'));
function setup() {
  const bots = new Bots({ dir: tmp(), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'run phone tests' }]));
  const woke = [];
  bots.wake = (id, text) => { woke.push(text); return { ok: true }; };
  return { bots, bot, woke };
}

test('a bot wakes when a terminal agent it started finishes', async () => {
  const { bots, woke } = setup();
  const seen = new Map();
  await checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'working' }], readAsk: async () => null, answer: async () => ({}) });
  assert.equal(woke.length, 0);
  await checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'idle' }], readAsk: async () => null, answer: async () => ({}) });
  assert.match(woke[0], /terminal agent you started for "run phone tests" has finished/);
});

// 2026-10-26: a dead Codex helper read "working" for two hours; its bot was never told.
test('a bot is told once when its terminal agent stops making progress, and again only after it recovered', async () => {
  const { bots, bot, woke } = setup();
  const seen = new Map();
  const look = (pane) => checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'working', ...pane }], readAsk: async () => null, notify: () => {} });
  await look({ stalledForMs: 0 });
  assert.equal(woke.length, 0);
  await look({ stalledForMs: 25 * 60_000 });
  await look({ stalledForMs: 26 * 60_000 });
  assert.equal(woke.length, 1, 'told once, not every check');
  assert.match(woke[0], /"run phone tests" has no recorded activity for 25 minutes.*state is unconfirmed.*termfleet-team read terminal-h/);
  assert.doesNotMatch(woke[0], /crashed|termfleet-team close/, 'silence alone never orders a close');
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'stuck').length, 1, 'one line in the chat');
  assert.ok(!woke.some((w) => /has finished/.test(w)), 'a crash is not reported as finished');
  await look({ stalledForMs: 0 });
  await look({ stalledForMs: 21 * 60_000 });
  assert.equal(woke.length, 2, 'a new stall after real progress is told again');
});

// 2026-10-26: 162 of 206 dropped bot requests were left 'partial' on a terminal nobody looked at again.
test("a finished terminal's unfinished requests are a historical snapshot requiring a fresh assignment check", async () => {
  const { bots, woke } = setup();
  bots.openWork = () => [{ id: 'R-9', status: 'partial', words: 'fix the title menu', where: 'terminal-h' }, { id: 'R-10', status: 'new', words: 'other', where: 'terminal-x' }];
  const seen = new Map();
  await checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'working' }], readAsk: async () => null, notify: () => {} });
  await checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'idle' }], readAsk: async () => null, notify: () => {} });
  assert.match(woke[0], /has finished[\s\S]*Historical snapshot recorded .*: 1 unfinished request was assigned to this terminal: R-9 \(partial\): "fix the title menu"/);
  assert.match(woke[0], /check its current assignments with termfleet-asks items/);
  assert.doesNotMatch(woke[0], /still holds/);
  assert.doesNotMatch(woke[0], /R-10/);
});

test('a stalled terminal with a question open is waiting on Noam, never reported as crashed', async () => {
  const { bots, woke } = setup();
  const seen = new Map();
  await checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'working', stalledForMs: 40 * 60_000, attention: { kind: 'permission' } }], readAsk: async () => null, notify: () => {} });
  assert.ok(!woke.some((w) => /crashed/.test(w)));
});

test('a helper already handled by recovery is not also told to close and replace its conversation', async () => {
  const { bots, woke } = setup();
  await checkBotEvents({ bots, seen: new Map(), panes: [{ id: 'terminal-h', turn: 'working', stalledForMs: 10 * 60_000 }],
    recoveryHandled: () => true, readAsk: async () => null, notify: () => {} });
  assert.equal(woke.length, 0);
});

// Noam 2026-10-20: a prompt in a terminal a bot runs is shown to him in the bot's chat
// with the terminal's own choices; it is never answered for him, not even after a wait.
test('a prompt in a bot\'s terminal is posted once in its chat with its choices, the bot is told, nothing is answered', async () => {
  const { bots, bot, woke } = setup();
  const seen = new Map();
  const ask = { id: 'ask-1', kind: 'permission', title: 'Do you want to proceed?', detail: 'This starts an export/render. Noam must approve it.', options: [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }] };
  const run = (now, a = ask) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', turn: 'waiting' }], readAsk: async () => a });
  await run(0);
  await run(60 * 60 * 1000);
  const posted = bots.messages(bot.id).filter((m) => m.role === 'terminal-ask');
  assert.equal(posted.length, 1, 'posted once while the same prompt waits');
  assert.deepEqual({ pane: posted[0].pane, askId: posted[0].askId, text: posted[0].text, detail: posted[0].detail, options: posted[0].options },
    { pane: 'terminal-h', askId: 'ask-1', text: 'Do you want to proceed?', detail: 'This starts an export/render. Noam must approve it.', options: ask.options });
  assert.match(woke.at(-1), /waiting for Noam: "Do you want to proceed\?".*Never answer it yourself/);
  await run(2, { ...ask, id: 'ask-2', title: 'Allow the next step?' });
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'terminal-ask').length, 2, 'a new prompt is posted again');
});

test('new code in a watched folder wakes the bot once per change', async () => {
  const { bots, bot, woke } = setup();
  let head = 'aaaa1111';
  bots.setWatch(bot.id, { path: '/repo' });
  const go = () => checkBotEvents({ bots, seen: new Map(), panes: [], readAsk: async () => null, answer: async () => ({}), head: () => head });
  await go();
  assert.equal(woke.length, 0, 'the first look only records where it is');
  head = 'bbbb2222';
  await go();
  assert.match(woke[0], /New code landed in \/repo \(commit bbbb2222\)/);
  await go();
  assert.equal(woke.length, 1);
});

test('the real git reader follows a branch and packed refs', () => {
  const repo = tmp();
  fs.mkdirSync(path.join(repo, '.git', 'refs', 'heads'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(repo, '.git', 'packed-refs'), 'abc123 refs/heads/main\n');
  assert.equal(gitHead(repo), 'abc123');
  fs.writeFileSync(path.join(repo, '.git', 'refs', 'heads', 'main'), 'def456\n');
  assert.equal(gitHead(repo), 'def456');
  assert.equal(gitHead('/no/such'), null);
});

test('a bot\'s own schedule sends to the bot when due', async () => {
  const { bots, bot } = setup();
  let now = new Date('2026-10-19T08:59:00').getTime();
  const sent = [];
  const store = new Routines({ file: path.join(tmp(), 'routines.json'), now: () => now, send: async (pane, text) => { sent.push([pane.id, text]); return { ok: true }; } });
  assert.equal(store.create({ pane: `bot:${bot.id}`, text: 'Give me the morning summary', days: [1], time: '09:00' }).ok, true);
  now = new Date('2026-10-19T09:00:30').getTime();
  await store.tick([{ id: `bot:${bot.id}`, turn: 'idle' }]);
  assert.deepEqual(sent, [[`bot:${bot.id}`, 'Give me the morning summary']]);
  assert.ok(bots);
});

test('a bot that follows an agent it did not start is woken when it finishes, and never refuses that agent\'s approvals', async () => {
  const { bots, bot, woke } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-n', task: 'paper bot fix', followed: true }]));
  const seen = new Map();
  const answered = [];
  const tick = (now, turn) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-n', turn }], readAsk: async () => ({ kind: 'approval', title: 'Run it?' }), answer: async () => { answered.push(1); return { ok: true }; } });
  await tick(0, 'waiting');
  await tick(30 * 60 * 1000, 'waiting');
  assert.equal(answered.length, 0, 'Noam\'s own agent is never auto-denied');
  await tick(30 * 60 * 1000 + 1, 'working');
  await tick(30 * 60 * 1000 + 2, 'idle');
  assert.match(woke.at(-1), /you followed \("paper bot fix"\) has finished its turn, and the follow has now ended/);
});

// Noam 2026-10-20: a bot waiting on terminal agents it handed work to shows that
// on its row, distinct from idle, working and needs-you, and it updates as they finish.
test('a bot row counts its busy terminal agents, once each, and only recent hand-offs', () => {
  const now = 1_800_000_000_000, hour = 3600_000;
  const bot = { helpers: [
    { paneId: 'a', at: now - hour }, { paneId: 'a', at: now - 10 }, // same terminal twice
    { paneId: 'b', at: now - 2 * hour },
    { paneId: 'c', at: now - 5 * hour },
    { paneId: 'old', at: now - 13 * hour }, // handed off yesterday, Noam now uses it
    { paneId: 'gone', at: now - 10 },
  ] };
  const panes = [
    { id: 'a', turn: 'working', task: 'Fixing the login page' }, { id: 'b', turn: 'idle', producing: true },
    { id: 'c', turn: 'waiting' }, { id: 'old', turn: 'working' },
  ];
  const { helperProgress, ...state } = helperState(bot, panes, now);
  assert.deepEqual(state, { waitingOn: 2, helpersAsking: 0, helperNow: 'Fixing the login page', helperSince: now - 10 }, 'says what the busy agent is doing (#24)');
  assert.equal(helperProgress?.state, 'working', 'and carries its progress record (S2.64)');
  panes[0].turn = 'idle'; panes[1].producing = false;
  assert.deepEqual(helperState(bot, panes, now), { waitingOn: 0, helpersAsking: 0, helperNow: '', helperSince: 0, helperProgress: null }, 'drops as they finish; waiting alone is not a card');
  assert.deepEqual(helperState({}, panes, now), { waitingOn: 0, helpersAsking: 0, helperNow: '', helperSince: 0, helperProgress: null });
});

// Noam 2026-10-22: "אין צורך בהודעות כפולות עם שאלות כפולות. פשוט להשאיר את אותה אחת עד שאני אענה".
// The same unanswered prompt, seen again with a new id (re-detection), after a restart (a fresh
// `seen`) or after a short flicker out of "waiting", keeps its one card: no new card, note or wake.
test('the same unanswered terminal prompt keeps one card across re-detection, restart and flicker', async () => {
  const { bots, bot, woke } = setup();
  const ask = { id: 'ask-1', kind: 'question', title: "Should I push the fix online so tomorrow's nightly check uses it?", options: [{ key: '1', label: 'Push it now (Recommended)' }, { key: '2', label: 'Keep it local' }] };
  const at = (turn, a = ask, seen) => checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn }], readAsk: async () => a });
  const seen = new Map();
  await at('waiting', ask, seen);
  await at('waiting', { ...ask, id: 'ask-1b' }, seen);           // re-detected with a new id
  await at('waiting', { ...ask, id: 'ask-1c' }, new Map());      // the bridge restarted
  await at('working', ask, seen);                                // one-check flicker
  await at('waiting', { ...ask, id: 'ask-1d' }, seen);
  const cards = bots.messages(bot.id).filter((m) => m.role === 'terminal-ask');
  assert.equal(cards.length, 1, 'one card while the same prompt waits');
  assert.equal(cards[0].askId, 'ask-1d', 'the kept card answers the prompt as it is now, so its buttons still work');
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'event').length, 0, 'no repeated event note');
  assert.equal(woke.length, 1, 'the bot is woken once');
  await at('waiting', { ...ask, id: 'ask-2', title: 'Allow the next step?' }, seen);
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'terminal-ask').length, 2, 'a different prompt still shows');
  assert.equal(woke.length, 2);
});

test('once the prompt was answered (the terminal moved on), the same question asked again is a new card', async () => {
  const { bots, bot } = setup();
  const ask = { id: 'a', kind: 'question', title: 'Push it?', options: [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }] };
  const seen = new Map();
  const at = (turn, id = 'a') => checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn }], readAsk: async () => ({ ...ask, id }) });
  await at('waiting');
  await at('working'); await at('working');                     // answered: the terminal worked on
  await at('waiting', 'b');
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'terminal-ask').length, 2);
});

// politic bot 2026-10-23: two finished terminals that could not be closed (unsaved files in a
// shared folder) woke the bot "finished, close it" ~15 times each, every time all terminals
// briefly read as busy at once. Now: once per job, plus one reminder when closing becomes possible.
test('"finished, close it" is sent once per job, then only once more when closing becomes possible', async () => {
  const { bots, bot, woke } = setup();
  const seen = new Map();
  let unsaved = ['src/strip.ts'];
  let t = 1000;
  const tick = (pane) => checkBotEvents({ bots, seen, now: (t += 30_000), panes: [{ id: 'terminal-h', ...pane }], readAsk: async () => null, closeCheck: () => unsaved });
  await tick({ turn: 'working' }); await tick({ turn: 'working' });
  await tick({ turn: 'idle' });
  assert.equal(woke.length, 1);
  assert.match(woke[0], /has finished[\s\S]*cannot be closed yet: it has unsaved work \(src\/strip\.ts\)[\s\S]*you will be told once, when it can be closed/);
  // The old storm: the screen flickers busy (or the status reads working for one look) and back, again and again.
  for (let i = 0; i < 15; i++) { await tick({ turn: 'idle', producing: true }); await tick({ turn: 'idle' }); await tick({ turn: 'working' }); await tick({ turn: 'idle' }); }
  assert.equal(woke.length, 1, 'no repeats while nothing changed');
  // The other agent commits: the folder is clean, so one reminder that it can be closed now.
  unsaved = [];
  await tick({ turn: 'idle' });
  assert.equal(woke.length, 2);
  assert.match(woke[1], /can be closed now: termfleet-team close terminal-h/);
  await tick({ turn: 'idle' }); await tick({ turn: 'idle', producing: true }); await tick({ turn: 'idle' });
  assert.equal(woke.length, 2, 'and never again for this job');
  // A real new job (its own status says working on two looks) finishing is reported again.
  await tick({ turn: 'working' }); await tick({ turn: 'working' }); await tick({ turn: 'idle' });
  assert.equal(woke.length, 3);
  assert.match(woke[2], /has finished\. [\s\S]*Then close it \(termfleet-team close terminal-h\)/);
  // So is one after the bot hands it more work, even if its status never said working twice.
  bots.append(bot.id, { role: 'handoff', pane: 'terminal-h', to: 'x', text: 'one more thing' }); bots.noteHandOff(bot.id, { pane: 'terminal-h', state: 'started', task: 'one more thing' });
  t = Date.now() + 60_000;
  await tick({ turn: 'idle', producing: true }); await tick({ turn: 'idle' });
  assert.equal(woke.length, 4);
});

// S2.25 proof: the bridge dies after the finish row is saved and before the wake. A fresh process (empty memory) still sends the wake, once.
test('kill between the finish row and the wake: a restarted sweep still wakes the follower, exactly once', async () => {
  const { bots, bot, woke } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-n', task: 'paper bot fix', followed: true, at: Date.now() }]));
  const sweep = (seen, turn) => checkBotEvents({ bots, seen, now: Date.now(), panes: [{ id: 'terminal-n', turn }], readAsk: async () => null, answer: async () => ({}) });
  const wake = bots.wake;
  bots.wake = () => { throw new Error('bridge killed before the wake'); };
  await sweep(new Map(), 'working');
  await sweep(new Map(), 'idle').catch(() => {});
  assert.ok(bots.messages(bot.id).some(m => m.role === 'event' && m.system === 'finished' && m.pane === 'terminal-n'), 'the finish row was saved before the kill');
  assert.equal(woke.length, 0);
  bots.wake = wake;
  await sweep(new Map(), 'idle'); // restart: no memory of the earlier look
  assert.equal(woke.length, 1, 'the wake arrives after restart');
  assert.match(woke[0], /has finished its turn, and the follow has now ended/);
  await sweep(new Map(), 'idle');
  assert.equal(woke.length, 1, 'and only once');
});

// S2.39: the follow is reserved BEFORE an ask sends input. A reservation is inert until the receiver's own record proves the message arrived.
import { settleReserved, followActive } from '../bridge/follows.mjs';
import { reservationDelivered } from '../bridge/bot-events.mjs';

test('a reserved follow is inert; a stale one is promoted only on receiver proof, and ended when the message never arrived', () => {
  const now = 10 * 60_000, row = (at, delivery = 'D-0000000a') => ({ paneId: 'terminal-n', followed: true, at, reserved: { delivery, at } });
  assert.equal(followActive(row(now)), false, 'reserved rows never wake or make an idle agent owed');
  assert.equal(settleReserved([row(now - 1000)], { now, delivered: () => true }).count, 0, 'a live sender settles its own row first');
  const promoted = settleReserved([row(0)], { now, delivered: () => true });
  assert.equal(promoted.count, 1); assert.equal(followActive(promoted.list[0]), true); assert.equal(promoted.list[0].reserved, undefined);
  const ended = settleReserved([row(0)], { now, delivered: () => false });
  assert.equal(ended.list[0].endedReason, 'not-delivered'); assert.equal(followActive(ended.list[0]), false);
  assert.equal(settleReserved([row(0)], { now, delivered: () => null }).count, 0, 'unreadable evidence stays unknown');
  assert.equal(settleReserved([row(0)], { now, delivered: () => { throw Error('x'); } }).count, 0);
});

test('reservationDelivered reads only the receiver record for the exact marker', () => {
  const panes = [{ id: 'terminal-n', provider: 'claude', sessionId: 's1' }], h = { paneId: 'terminal-n', reserved: { delivery: 'D-0000000a', at: 5 } };
  const calls = [];
  const scan = (a) => { calls.push(a); return a.delivery === 'D-0000000a' ? { offset: 1 } : null; };
  assert.equal(reservationDelivered(panes, { scan, transcriptPath: () => '/f' })(h), true);
  assert.equal(calls[0].since, 5); assert.equal(calls[0].sessionId, 's1');
  assert.equal(reservationDelivered(panes, { scan: () => null, transcriptPath: () => '/f' })(h), false);
  assert.equal(reservationDelivered(panes, { scan, transcriptPath: () => null })(h), null);
  assert.equal(reservationDelivered([], { scan, transcriptPath: () => '/f' })(h), false, 'the terminal is gone: nothing to follow');
  assert.equal(reservationDelivered(panes, { scan, transcriptPath: () => '/f' })({ paneId: 'terminal-n', reserved: { delivery: 'bad' } }), null);
});

test('end to end in the sweep: a sender killed after reserving and sending is recovered; one killed before sending leaves no follow', async () => {
  const { bots, bot, woke } = setup();
  const file = path.join(bots.folder(bot.id), 'helpers.json');
  const old = Date.now() - 10 * 60_000;
  fs.writeFileSync(file, JSON.stringify([
    { paneId: 'terminal-a', task: 'sent then killed', followed: true, at: old, reserved: { delivery: 'D-0000000a', at: old, sessionId: 's-a', provider: 'claude' } },
    { paneId: 'terminal-b', task: 'killed before send', followed: true, at: old, reserved: { delivery: 'D-0000000b', at: old, sessionId: 's-b', provider: 'claude' } },
  ]));
  const proven = new Set(['D-0000000a']);
  const panes = [{ id: 'terminal-a', provider: 'claude', sessionId: 's-a', turn: 'idle' }, { id: 'terminal-b', provider: 'claude', sessionId: 's-b', turn: 'idle' }];
  const original = bots.settleReservations.bind(bots);
  bots.settleReservations = (id, options) => original(id, { ...options, delivered: (h) => proven.has(h.reserved.delivery) });
  const seen = new Map();
  await checkBotEvents({ bots, seen, panes, readAsk: async () => null, answer: async () => ({}) });
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(rows.find((r) => r.paneId === 'terminal-b').endedReason, 'not-delivered');
  assert.equal(rows.find((r) => r.paneId === 'terminal-a').reserved, undefined);
  assert.equal(woke.length, 0, 'nothing wakes in the same look that promotes');
  await checkBotEvents({ bots, seen, panes, readAsk: async () => null, answer: async () => ({}) });
  assert.ok(bots.messages(bot.id).some((m) => m.system === 'finished' && m.pane === 'terminal-a'), 'the finished agent is reported');
  assert.ok(!bots.messages(bot.id).some((m) => m.pane === 'terminal-b'), 'the never-sent one is not');
  assert.equal(woke.length, 1);
});

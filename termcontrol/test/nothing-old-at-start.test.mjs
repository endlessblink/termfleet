// E-27, his words (R-36380, R-36387): "ממשיך לקבל על זה נוטיפיקציות ללא הפסקה" and "הנוטיפיקציות האלו לגבי סשנים ישנים לא צריכים לקרות".
// Every ship restarted the bridge, and each start pushed the same three-week-old order and helper result to his phone again.
// The rule: a notice only for a change seen now, once. Anything already in that state before the bridge started is baseline and
// sends nothing, however old; "cannot tell" never clears a told mark; an open order or a settled-lost helper result ends in its own
// record, and an end reached before this start ends silently (no push, no chat row).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { invariantSweep } from '../bridge/invariants.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { dueQuestionNags } from '../bridge/question-nag.mjs';
import * as pauseAlarm from '../bridge/pause-alarm.mjs';
import { Bots } from '../bridge/bots.mjs';
import { helperEventId } from '../bridge/helper-completions.mjs';
import { settle } from '../../scripts/lib/health-watch.mjs';
import { checkBot } from '../../scripts/link-check.mjs';

const M = 60_000, DAY = 24 * 60 * M;
const START = 2_000_000_000_000;   // the bridge process started here
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const quietAutomatic = { paused: false, status: () => ({}) };

function botsAt(clock) {
  const bots = new Bots({ dir: tmp('tf-old-'), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() }, now: () => clock.t });
  bots.wake = () => ({ ok: true });
  return bots;
}

test('the bridge sweep sends nothing at start for facts that were already true before it started', () => {
  const clock = { t: START - 30 * DAY };
  const bots = botsAt(clock);
  const { bot } = bots.create({ name: 'Blich', cwd: os.tmpdir() });
  // An order confirmed weeks ago, idle since; a followed agent idle since then with no finish row; a reply with a leaked tag and
  // a reply with a promised check time, both written just before the start; a pause and a silent outside watcher, both older.
  const b = bots.read(bot.id); b.workOrder = { state: 'confirmed', auto: true, words: 'x', confirmedAt: START - 25 * DAY, checks: [{ text: 'the full path is shown', met: false }] }; bots.write(b);
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-old', task: 'scan', at: START - 20 * DAY, followed: true }]));
  clock.t = START - 3 * M; bots.append(bot.id, { role: 'bot', text: 'All met. [order-done] and also [met: 2]' });
  clock.t = START - 2 * M; bots.append(bot.id, { role: 'bot', text: 'Done for now; I have scheduled another check for 09:50.' });
  const hdir = tmp('tf-old-hb-');
  fs.writeFileSync(path.join(hdir, 'watcher-heartbeat.json'), JSON.stringify({ at: START - 40 * M }));
  const alerts = [], state = { heartbeatDir: hdir };
  const panes = [{ id: 'terminal-old', provider: 'codex', turn: 'idle', alive: true }];
  const paused = { paused: true, status: () => ({ paused: true, reason: 'maintenance marker' }) };
  for (const at of [START + 5_000, START + 4 * M, START + 20 * M, START + 2 * 60 * M]) {
    clock.t = at;
    invariantSweep({ bots, panes, automatic: paused, now: at, startedAt: START, state, notify: (n) => alerts.push(n) });
  }
  assert.deepEqual(alerts.map((a) => a.title), [], 'nothing that was already true before the start reaches his phone');
  // A change seen now is still news, once.
  clock.t = START + 3 * 60 * M;
  bots.append(bot.id, { role: 'bot', text: 'Leaked [order-done] again' });
  invariantSweep({ bots, panes, automatic: paused, now: clock.t, startedAt: START, state, notify: (n) => alerts.push(n) });
  invariantSweep({ bots, panes, automatic: paused, now: clock.t + M, startedAt: START, state, notify: (n) => alerts.push(n) });
  assert.equal(alerts.filter((a) => /control tag/.test(a.title)).length, 1, 'a new leaked tag after the start is told once');
});

test('an order idle for weeks is not news: the sweep never sends "your order has sat idle"', () => {
  const clock = { t: START - DAY };
  const bots = botsAt(clock);
  const { bot } = bots.create({ name: 'Idle order', cwd: os.tmpdir() });
  const b = bots.read(bot.id); b.workOrder = { state: 'confirmed', words: 'x', checks: [{ text: 'scan done', met: false }] }; bots.write(b);
  bots.append(bot.id, { role: 'bot', text: 'Working on it.' });
  const alerts = [], state = { heartbeatDir: null };
  for (const at of [START + M, START + 16 * M, START + 60 * M]) invariantSweep({ bots, panes: [], automatic: quietAutomatic, now: at, startedAt: START, state, notify: (n) => alerts.push(n) });
  assert.equal(alerts.filter((a) => /order/i.test(a.title)).length, 0);
});

test('a question that was already waiting before the start is not reminded at start; one asked after it still is', () => {
  const seen = new Map();
  const old = { id: 'q-old', at: START - 2 * 60 * M, text: 'which file?' };
  assert.deepEqual(dueQuestionNags([old], seen, START + 30_000, { startedAt: START }), [], 'no reminder at start for an old question');
  assert.deepEqual(dueQuestionNags([old], seen, START + 4 * M, { startedAt: START }), []);
  const fresh = { id: 'q-new', at: START + 5 * M, text: 'which branch?' };
  assert.equal(dueQuestionNags([old, fresh], seen, START + 9 * M, { startedAt: START }).filter((q) => q.id === 'q-new').length, 1, 'a question asked after the start is still reminded');
});

test('a pause that was already on before the start is not announced as news', () => {
  assert.equal(typeof pauseAlarm.pauseAlarmStart, 'function', 'the alarm takes the state at start as its baseline');
  let state = pauseAlarm.pauseAlarmStart({ paused: true, reason: 'maintenance marker' }, START);
  for (const at of [START + 11 * M, START + 60 * M, START + 5 * 60 * M]) {
    const step = pauseAlarm.pauseAlarmStep({ paused: true, reason: 'maintenance marker' }, at, state);
    assert.equal(step.notify, null, 'an old pause sends nothing at start');
    state = step.state;
  }
  const fresh = pauseAlarm.pauseAlarmStart({ paused: false }, START);
  const first = pauseAlarm.pauseAlarmStep({ paused: true, reason: 'maintenance marker' }, START + M, fresh);
  assert.equal(first.notify, null);
  assert.ok(pauseAlarm.pauseAlarmStep({ paused: true, reason: 'maintenance marker' }, START + 12 * M, first.state).notify, 'a pause that began after the start is still announced');
});

test('a terminal already stopped on an error before the start adds no row and no push at start', async () => {
  const clock = { t: START + 10_000 };
  const bots = botsAt(clock);
  const { bot } = bots.create({ name: 'Old terminal', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'build', at: START - 3 * DAY }]));
  const pushed = [];
  const rows = () => bots.messages(bot.id).filter((m) => m.role === 'stuck').length;
  const seen = new Map();
  const look = (screen, turn = 'idle') => checkBotEvents({ bots, seen, now: clock.t, startedAt: START, notify: (n) => pushed.push(n), panes: [{ id: 'terminal-h', provider: 'claude', turn }], readAsk: async () => null, readScreen: async () => screen });
  await look("You've hit your usage limit · resets 7pm");
  clock.t += M; await look("You've hit your usage limit · resets 7pm");
  assert.equal(pushed.filter((p) => /stuck/.test(p.title)).length, 0, 'no push for an error that was on screen before the start');
  assert.equal(rows(), 0, 'no new chat row for it either');
  // It works again and stops on a new error after the start: a change seen now, told once.
  clock.t += M; await look('Running the build…', 'working');
  clock.t += M; await look('PreToolUse:Bash hook error: Blocked by security policy');
  assert.equal(pushed.filter((p) => /stuck/.test(p.title)).length, 1);
});

test('an order whose watchdog already told him ends silently at start: no push, no chat row, not confirmed any more', async () => {
  const clock = { t: START - 25 * DAY };
  const bots = botsAt(clock);
  const { bot } = bots.create({ name: 'Blich', cwd: os.tmpdir() });
  bots.append(bot.id, { role: 'operator', text: 'where is the deck?' });
  bots.append(bot.id, { role: 'bot', text: 'Here is the full path: /x/COLOR THEORY.pptx' });
  const b = bots.read(bot.id);
  b.workOrder = { state: 'confirmed', auto: true, words: 'where is the deck?', confirmedAt: START - 25 * DAY, checks: [{ text: 'the full path is shown', met: false }], watch: { count: 3, at: START - 20 * DAY, told: true } };
  bots.write(b);
  const before = bots.messages(bot.id).length, pushed = [];
  for (const at of [START + 10_000, START + 15 * M]) { clock.t = at; await checkBotEvents({ bots, seen: new Map(), now: at, startedAt: START, notify: (n) => pushed.push(n), panes: [], readAsk: async () => null }); }
  assert.equal(bots.read(bot.id).workOrder.state, 'withdrawn', 'an order is never open forever');
  assert.equal(bots.messages(bot.id).length, before, 'no row drawn today in a chat that was quiet for weeks');
  assert.deepEqual(pushed, []);
});

test('an order that reaches its end after the start is ended with one row and one notice, at that moment', async () => {
  const clock = { t: START + M };
  const bots = botsAt(clock);
  const { bot } = bots.create({ name: 'Live order', cwd: os.tmpdir() });
  bots.append(bot.id, { role: 'operator', text: 'scan it' });
  const b = bots.read(bot.id);
  b.workOrder = { state: 'confirmed', words: 'scan it', confirmedAt: START + M, checks: [{ text: 'scan done', met: false }], watch: { count: 2, at: START + 2 * M, told: false } };
  bots.write(b);
  const pushed = [], look = async (at) => { clock.t = at; await checkBotEvents({ bots, seen: new Map(), now: at, startedAt: START, notify: (n) => pushed.push(n), panes: [], readAsk: async () => null }); };
  await look(START + 20 * M);   // third wake
  await look(START + 40 * M);   // the end: told once
  await look(START + 60 * M);
  assert.equal(bots.read(bot.id).workOrder.state, 'withdrawn');
  assert.equal(pushed.length, 1, 'one notice');
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'stuck' && m.order).length, 1, 'one row in his chat');
});

test('a helper result whose hand-off was settled lost ends in its own record, so the outside watcher stops calling it lost', () => {
  const clock = { t: START - 21 * DAY };
  const bots = botsAt(clock);
  const { bot } = bots.create({ name: 'fine-tuned', cwd: os.tmpdir() });
  const owner = bots.append(bot.id, { role: 'operator', text: 'check the terminal' });
  const identity = { botId: bot.id, paneId: 'terminal-x', incarnation: '1', provider: 'codex', sessionId: 's', turnId: 't', kind: 'completion' };
  const key = helperEventId(identity);
  const b = bots.read(bot.id);
  b.helperEvents = { [key]: { identity, at: clock.t, state: 'pending', queueText: 'result', text: 'result', parentIdentity: { generationId: b.generationId, provider: 'claude', ownerMessageId: owner.id, stopId: null } } };
  bots.writeHelperState(b);
  clock.t = START + M;
  bots.handOffs.settleOld(bot.id);   // the hand-off rule's own first pass (it writes its own internal marker row)
  const rows = bots.messages(bot.id).length;
  bots.handOffs.sweep(bot.id, { panes: [], available: true, now: clock.t, stateOf: () => 'closed' });
  assert.equal(bots.handOffs.all(bot.id).find((e) => e.eventId === key)?.state, 'lost', 'fixture: the hand-off rule settled it as lost');
  bots.reconcileHelperEvents(bot.id);
  const ev = bots.read(bot.id).helperEvents[key];
  assert.notEqual(ev.state, 'pending', 'a settled-lost result is not pending forever');
  assert.equal(bots.messages(bot.id).length, rows, 'it ends silently');
  assert.deepEqual(checkBot(bots.read(bot.id), bots.messages(bot.id), { now: clock.t, host: { version: 1, observedAt: clock.t, paused: false, draining: false } }).lost, []);
});

test('the outside watcher keeps a told mark when a run cannot tell (a bridge restart), so it never tells him twice', () => {
  const p = [{ key: 'helper-result:["bot","e1"]', title: 't', body: 'b' }];
  let r = settle({ pending: [], announced: [] }, p);
  r = settle(r.state, p); assert.equal(r.notify.length, 1);
  r = settle(r.state, [], { unsure: ['helper-result:'] });
  assert.ok(r.state.announced.includes(p[0].key), 'cannot tell is not fixed');
  r = settle(r.state, p); r = settle(r.state, p);
  assert.equal(r.notify.length, 0, 'the same fact coming back into view is not news');
  r = settle(r.state, []); assert.deepEqual(r.state.announced, [], 'a run that can tell and sees it gone clears it');
});

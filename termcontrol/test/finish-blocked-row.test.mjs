// Noam 2026-11-02 (R-21927, R-21941): a finished or blocked terminal agent must reach him and its bot without a model turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents, blockedLine } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';
const M = 60_000;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-fb-'));
function setup() {
  const bots = new Bots({ dir: tmp(), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  const t0 = Date.now();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'Home storage view', at: t0, name: 'Codex' }]));
  const woke = [];
  bots.wake = (id, text, why) => { woke.push({ text, why }); return { ok: true }; };
  // These are looks by a bridge that has been running since long before the helper started (E-27: a sweep's first run is a start).
  return { bots, bot, woke, t0, seen: Object.assign(new Map(), { startedAt: 1 }) };
}
const rows = (bots, bot) => bots.messages(bot.id).filter((m) => m.role === 'event' && m.system);
test('blockedLine reads the agent\'s own plain "blocked on" sentence', () => {
  assert.match(blockedLine('Blocked on a config file outside my writable roots'), /outside my writable roots/);
  assert.equal(blockedLine('Timing the scan'), null);
});
test('a finished agent gets one system row with its own last line, and its bot is woken with that text', async () => {
  const { bots, bot, woke, t0, seen } = setup();
  const look = (now, turn, task) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', provider: 'claude', turn, statedTask: task }], readAsk: async () => null });
  await look(t0 + M, 'working', 'Scanning the disk'); await look(t0 + 2 * M, 'idle', 'Accessible scan finished in 16m, saved results');
  await look(t0 + 3 * M, 'idle', 'Accessible scan finished in 16m, saved results');
  const r = rows(bots, bot);
  assert.equal(r.length, 1);
  assert.match(r[0].text, /finished · Accessible scan finished in 16m/);
  assert.match(woke.find((w) => w.why === 'helper-finished').text, /Accessible scan finished in 16m/);
});
test('an agent that says it is blocked gets a blocked row and its bot is told the exact text, once', async () => {
  const { bots, bot, woke, t0, seen } = setup();
  const look = (now, task) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', provider: 'codex', turn: 'working', statedTask: task }], readAsk: async () => null });
  await look(t0 + M, 'Blocked on a config file outside my writable roots'); await look(t0 + 2 * M, 'Blocked on a config file outside my writable roots');
  const r = rows(bots, bot);
  assert.equal(r.length, 1);
  assert.match(r[0].text, /blocked · Blocked on a config file outside my writable roots/);
  const w = woke.filter((x) => x.why === 'helper-blocked');
  assert.equal(w.length, 1);
  assert.match(w[0].text, /outside my writable roots/);
  assert.match(w[0].text, /way around/i);
});
// Noam 2026-11-02 01:28: "in the terminal it says dust finished but the agent never updates". The real shape: a FOLLOWED Codex helper whose lifecycle hook never reports the finish.
test('a followed Codex agent that finishes still gets its row, and its bot is woken when the hook stays silent for 2 minutes', async () => {
  const { bots, bot, woke, t0, seen } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'pc-helper', at: t0, followed: true, provider: 'codex', name: 'Codex' }]));
  const fresh = bots.read(bot.id); fresh.helperEnrollments = { '["terminal-h","1","codex","s"]': { cursor: 5, source: 'x' } }; bots.write(fresh);
  const look = (now, turn, task) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', provider: 'codex', turn, statedTask: task }], readAsk: async () => null });
  await look(t0 + M, 'working', 'Running dust'); await look(t0 + 2 * M, 'idle', 'Dust finished and saved its results in 10 seconds');
  assert.equal(rows(bots, bot).length, 1);
  assert.match(rows(bots, bot)[0].text, /finished · Dust finished/);
  assert.equal(woke.filter((w) => w.why === 'helper-finished').length, 0, 'not yet: the hook may still report it');
  await look(t0 + 5 * M, 'idle', 'Dust finished and saved its results in 10 seconds');
  const w = woke.filter((x) => x.why === 'helper-finished');
  assert.equal(w.length, 1);
  assert.match(w[0].text, /Dust finished and saved its results/);
  await look(t0 + 9 * M, 'idle', 'Dust finished and saved its results in 10 seconds');
  assert.equal(woke.filter((x) => x.why === 'helper-finished').length, 1, 'once');
});
test('after a restart (no memory of it working) a followed agent that is idle with no finish record is still reported, once', async () => {
  const { bots, bot, woke, t0 } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'pc-helper', at: t0, followed: true, provider: 'codex', name: 'Codex' }]));
  const fresh = bots.read(bot.id); fresh.helperEnrollments = { '["terminal-h","1","codex","s"]': { cursor: 5, source: 'x' } }; bots.write(fresh);
  for (const [i, now] of [t0 + 10 * M, t0 + 11 * M, t0 + 14 * M, t0 + 20 * M].entries()) await checkBotEvents({ bots, seen: i === 0 ? new Map() : (globalThis.__seen ||= new Map()), now, panes: [{ id: 'terminal-h', provider: 'codex', turn: 'idle', statedTask: 'Dust finished in 10 seconds' }], readAsk: async () => null });
  assert.equal(rows(bots, bot).length, 1);
  assert.equal(woke.filter((w) => w.why === 'helper-finished').length, 1);
});
test('an old finished agent that is not followed is never re-reported on first sight (no false positive)', async () => {
  const { bots, bot, woke, t0 } = setup();
  await checkBotEvents({ bots, seen: new Map(), now: t0 + 30 * M, panes: [{ id: 'terminal-h', provider: 'claude', turn: 'idle', statedTask: 'done long ago' }], readAsk: async () => null });
  assert.equal(rows(bots, bot).length, 0); assert.equal(woke.length, 0);
});
test('what the sweep sees for a followed agent is traced, so a missing report can be explained', async () => {
  const { bots, bot, t0 } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'x', at: t0, followed: true }]));
  await checkBotEvents({ bots, seen: new Map(), now: t0 + M, panes: [{ id: 'terminal-h', provider: 'codex', turn: 'working', producing: true }], readAsk: async () => null });
  const trace = fs.readFileSync(path.join(path.dirname(bots.folder(bot.id)), '..', 'followed-trace.jsonl'), 'utf8');
  assert.match(trace, /"state":"working"[\s\S]*"producing":true/);
});
test('the sweep is traced even when the daemon looks unreachable, and says so', async () => {
  const { bots, bot, t0 } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'x', at: t0, followed: true }]));
  await checkBotEvents({ bots, seen: new Map(), now: t0 + 9 * M, available: false, panes: [], readAsk: async () => null });
  const trace = fs.readFileSync(path.join(path.dirname(bots.folder(bot.id)), '..', 'followed-trace.jsonl'), 'utf8');
  assert.match(trace, /"available":false/);
});
// Noam 2026-11-02: "why did you just stop here and didn't try to run it properly?" A finished agent with an open check is never the end of the work.
test('when an agent finishes and a confirmed check is still open, the bot is told to continue the work, not to report and stop', async () => {
  const { bots, bot, woke, t0, seen } = setup();
  const b = bots.read(bot.id); b.workOrder = { state: 'confirmed', words: 'fast full scan', checks: [{ text: 'full scan with hidden folders done', met: false }, { text: 'biggest folders listed', met: true }] }; bots.write(b);
  const look = (now, turn) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', provider: 'claude', turn, statedTask: 'Dust ran on cached data' }], readAsk: async () => null });
  await look(t0 + M, 'working'); await look(t0 + 2 * M, 'idle');
  const w = woke.find((x) => x.why === 'helper-finished').text;
  assert.match(w, /not met yet[\s\S]*full scan with hidden folders done/i);
  assert.match(w, /do not stop|continue the work/i);
  assert.match(w, /termfleet-team send/);
});
// Noam 2026-11-02 (systemic, asked many times): an open Work Order never sits idle. If nothing works on it and no question waits for Noam, the system wakes the bot again, then tells Noam.
test('order watchdog: an open order with nobody working on it wakes the bot, throttled, and after 3 tries tells Noam', async () => {
  const { bots, bot, woke, t0 } = setup();
  const b = bots.read(bot.id); b.workOrder = { state: 'confirmed', words: 'fast full scan', checks: [{ text: 'full scan with hidden folders done', met: false }] }; bots.write(b);
  const alerts = []; const seen = new Map();
  const look = (now) => checkBotEvents({ bots, seen, now, notify: (n) => alerts.push(n), panes: [{ id: 'terminal-h', provider: 'claude', turn: 'idle', statedTask: 'Access denied on the protected database' }], readAsk: async () => null });
  await look(t0 + M); assert.equal(woke.filter((w) => w.why === 'order-open').length, 0, 'not before the order has sat idle 3 minutes');
  bots.append(bot.id, { role: 'bot', text: 'Blocked by access denial.' });
  const quiet = (Date.now() + 4 * M);
  await look(quiet); await look(quiet + 2 * M);
  let w = woke.filter((x) => x.why === 'order-open');
  assert.equal(w.length, 1);
  assert.match(w[0].text, /full scan with hidden folders done/); assert.match(w[0].text, /access denial|Access denied/i); assert.match(w[0].text, /concrete action/i);
  await look(quiet + 12 * M); await look(quiet + 24 * M); await look(quiet + 36 * M);
  w = woke.filter((x) => x.why === 'order-open'); assert.equal(w.length, 3, 'three tries, no more');
  assert.equal(alerts.filter((a) => /order/i.test(a.title || '')).length, 1, 'then Noam is told once');
});
test('every sweep kicks each bot, so queued work cannot sit waiting for a new event', async () => {
  const { bots, bot, t0, seen } = setup();
  const kicked = []; bots.kick = (id) => { kicked.push(id); return false; };
  await checkBotEvents({ bots, seen, now: t0, panes: [], readAsk: async () => null });
  assert.deepEqual(kicked, [bot.id]);
});
// S2.25 (Noam chose: the chat record decides, no separate log): kill the bridge in the middle of a finish, after the row is saved but before the bot is woken.
test('S2.25: killed between the finish row and the wake, the restarted bridge still wakes the bot, once', async () => {
  const { bots, bot, woke, t0 } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'pc-helper', at: t0, followed: true, provider: 'codex', name: 'Codex' }]));
  const fresh = bots.read(bot.id); fresh.helperEnrollments = { '["terminal-h","1","codex","s"]': { cursor: 5, source: 'x' } }; bots.write(fresh);
  // The first process saved the finish row, then died before waking the bot.
  bots.append(bot.id, { role: 'event', system: 'finish', pane: 'terminal-h', text: 'Codex finished: saved its results', at: t0 + 5 * M });
  const restarted = new Bots({ dir: path.dirname(bots.folder(bot.id)), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const woke2 = []; restarted.wake = (id, text, why) => { woke2.push({ text, why }); return { ok: true }; };
  const seen = new Map();
  for (const now of [t0 + 10 * M, t0 + 11 * M, t0 + 20 * M]) await checkBotEvents({ bots: restarted, seen, now, panes: [{ id: 'terminal-h', provider: 'codex', turn: 'idle', statedTask: 'saved its results' }], readAsk: async () => null });
  assert.equal(woke2.filter((w) => w.why === 'helper-finished').length, 1, 'the bot is woken once after the restart');
  assert.equal(restarted.messages(bot.id).filter((m) => m.role === 'event' && m.system === 'finish' && m.pane === 'terminal-h').length, 1, 'no second finish row');
});
test('S2.25: same kill for a Claude-screen agent (no hook): the restarted bridge still wakes the bot, once', async () => {
  const { bots, bot, t0 } = setup();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'pc-helper', at: t0, followed: true, provider: 'claude', name: 'Claude' }]));
  bots.append(bot.id, { role: 'event', system: 'finished', pane: 'terminal-h', text: 'Claude · finished · saved its results', at: t0 + 5 * M });
  const restarted = new Bots({ dir: path.dirname(bots.folder(bot.id)), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const woke2 = []; restarted.wake = (id, text, why) => { woke2.push({ text, why }); return { ok: true }; };
  const seen = new Map();
  for (const now of [t0 + 10 * M, t0 + 11 * M, t0 + 20 * M]) await checkBotEvents({ bots: restarted, seen, now, panes: [{ id: 'terminal-h', provider: 'claude', turn: 'idle', statedTask: 'saved its results' }], readAsk: async () => null });
  assert.equal(woke2.filter((w) => w.why === 'helper-finished').length, 1);
});

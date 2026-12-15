import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { invariantSweep } from '../../termcontrol/bridge/invariants.mjs';
import { checkBotEvents } from '../../termcontrol/bridge/bot-events.mjs';
import { Bots } from '../../termcontrol/bridge/bots.mjs';
import { Push } from '../../termcontrol/bridge/push.mjs';
import { judge, settle } from './health-watch.mjs';
import { contractGate } from './contract-send.mjs';

const M = 60_000;
/** A fake bot world with exactly one fault, so each alarm is shown to fire (and stay quiet when nothing is wrong). Never touches live data. */
function world({ messages = [], helpers = [], order = null } = {}) {
  const bot = { id: 'drill-bot', name: 'Drill', workOrder: order };
  return { list: () => [bot], read: () => bot, messages: () => messages, helpers: () => helpers, running: new Map(), pendingQuestionsFor: () => [] };
}
const run = (bots, { paused = false, panes = [], times = [0], heartbeatDir = null }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-drill-'));
  const push = new Push({ dir });
  const state = { heartbeatDir };
  const raised = [];
  for (const t of times) invariantSweep({ bots, panes, automatic: { paused, status: () => ({ reason: 'drill' }) }, now: 5_000_000_000_000 + t, state, notify: (n) => { raised.push(n); push.notify(n).catch(() => {}); } });
  return { raised, queue: push.read().queue || [] };
};
const T = 5_000_000_000_000;
/** A real bot in a throwaway folder whose order ran out of tries after this start: the watchdog ends it and tells him once. */
const orderDrill = async () => {
  const clock = { t: T };
  const bots = new Bots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-drill-order-')), run: async () => ({ text: '' }), fill: () => null, checks: { home: os.tmpdir() }, now: () => clock.t });
  bots.wake = () => ({ ok: true });
  const { bot } = bots.create({ name: 'Drill', cwd: os.tmpdir() });
  bots.append(bot.id, { role: 'operator', text: 'scan it' });
  const b = bots.read(bot.id); b.workOrder = { state: 'confirmed', words: 'scan it', checks: [{ text: 'scan done', met: false }], watch: { count: 3, at: T, told: false } }; bots.write(b);
  const raised = [];
  for (const t of [20 * M, 40 * M]) { clock.t = T + t; await checkBotEvents({ bots, seen: new Map(), now: clock.t, startedAt: T - M, notify: (n) => raised.push(n), panes: [], readAsk: async () => null }); }
  return { raised, state: bots.read(bot.id).workOrder?.state };
};
const scenarios = [
  ['automation paused', () => run(world(), { paused: true, times: [0, 1 * M, 3 * M] }), (r) => r.raised.some((n) => /paused/i.test(n.title))],
  ['finish never reported', () => run(world({ helpers: [{ paneId: 'p', at: T - 30 * M, followed: true }] }), { panes: [{ id: 'p', provider: 'codex', turn: 'idle', alive: true }], times: [0, 4 * M] }), (r) => r.raised.some((n) => /finished/i.test(n.title))],
  // E-27: an idle order is the order watchdog's alarm now (it wakes the bot, then ends the order and tells him once), not the sweep's.
  ['order ends not done (order watchdog)', () => orderDrill(), (r) => r.raised.filter((n) => /order ended not done/i.test(n.title)).length === 1 && r.state === 'withdrawn'],
  ['promised time', () => run(world({ messages: [{ at: T - 1000, role: 'bot', id: 'm1', text: 'I have scheduled another check for 09:50.' }] }), { times: [0] }), (r) => r.raised.some((n) => /promised/i.test(n.title))],
  ['leaked tag', () => run(world({ messages: [{ at: T - 1000, role: 'bot', id: 'm2', text: 'Done. [order-done]' }] }), { times: [0] }), (r) => r.raised.some((n) => /control tag/i.test(n.title))],
  ['alarm reaches the push queue', () => run(world(), { paused: true, times: [0, 3 * M] }), (r) => r.queue.some((q) => /בהפסקה/.test(q.title) && q.kind === 'stopped')], // the phone's Hebrew wording (design ג), a stop of its own
  ['bridge down (outside watcher)', () => ({ judged: judge({ now: T, bridgeActive: false, bridgeHeartbeatAt: T }) }), (r) => r.judged.some((p) => p.key === 'bridge-down')],
  ['bridge silent (outside watcher)', () => ({ judged: judge({ now: T, bridgeActive: true, bridgeHeartbeatAt: T - 5 * M }) }), (r) => r.judged.some((p) => p.key === 'bridge-silent')],
  ['stuck operation (outside watcher)', () => ({ judged: judge({ now: T, bridgeActive: true, bridgeHeartbeatAt: T, pendingOps: [{ id: 'x', at: T - 9 * M }] }) }), (r) => r.judged.some((p) => p.key === 'stuck-operation')],
  ['browser build-up (outside watcher)', () => ({ judged: judge({ now: T, bridgeActive: true, bridgeHeartbeatAt: T, browserUnits: 4, browserProcs: 300 }) }), (r) => r.judged.some((p) => p.key === 'browser-buildup')],
  ['plan file edited by hand (outside watcher)', () => ({ judged: judge({ now: T, bridgeActive: true, bridgeHeartbeatAt: T, planDrift: { drift: true, firstDifference: 'line 3' } }) }), (r) => r.judged.some((p) => p.key === 'plan-drift')],
  ['ledger and database out of step (outside watcher)', () => ({ judged: judge({ now: T, bridgeActive: true, bridgeHeartbeatAt: T, ledgerShadow: { ledger: 9000, db: 100 } }) }), (r) => r.judged.some((p) => p.key === 'ledger-shadow-drift')],
  ['watcher announces after two sightings', () => { const p = [{ key: 'k', title: 't', body: 'b' }]; const a = settle({ pending: [], announced: [] }, p); return { second: settle(a.state, p) }; }, (r) => r.second.notify.length === 1],
  ['new behaviour stays off without a rollout table', () => ({ gate: contractGate({ caller: { kind: 'bot', botId: 'drill' }, pane: { id: 'p', turn: 'working' }, chat: [{ entry: 'delivery', state: 'received', pane: 'p', words: 'x', at: T - 1000 }], text: 'status?', reqIds: [], flags: {}, now: T, table: {} }) }), (r) => r.gate.action === 'send'],
  ['contract refuses a status ping to a busy agent for a listed bot', () => ({ gate: contractGate({ caller: { kind: 'bot', botId: 'drill' }, pane: { id: 'p', turn: 'working', statedTask: 'doing X' }, chat: [{ entry: 'delivery', state: 'received', pane: 'p', words: 'x', at: T - 1000 }], text: 'status?', reqIds: [], flags: {}, now: T, table: { assignmentContract: { canary: ['drill'], promoted: false } } }) }), (r) => r.gate.action === 'refuse'],
  ['quiet when healthy', () => run(world({ messages: [{ at: T - 1000, role: 'bot', id: 'm3', text: 'All good.' }] }), { times: [0, 3 * M] }), (r) => r.raised.length === 0],
];

/** Runs every scenario. `sabotage: 'deaf-paused'` makes the paused detector deaf, to prove the drill itself notices a detector that never fires. */
export async function drill({ sabotage = null } = {}) {
  const results = await Promise.all(scenarios.map(async ([name, make, expect]) => {
    let ok = false, error = null;
    try { let r = await make(); if (sabotage === 'deaf-paused' && name === 'automation paused') r = { raised: [], queue: [] }; ok = Boolean(expect(r)); } catch (e) { error = String(e.message || e); }
    return { name, ok, error };
  }));
  return { results, failed: results.filter((r) => !r.ok) };
}

// Noam 2026-11-02 (structural plan step 0a, S2.18): the system tells HIM when it breaks. Runs outside the automatic-actions barrier, so a pause cannot silence it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { invariantSweep } from '../bridge/invariants.mjs';
import { Bots } from '../bridge/bots.mjs';
const M = 60_000;
test('host heartbeat supplies explicit pause and drain observations without guessing missing facts',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-host-observation-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bots={list:()=>[]};
  for(const automatic of [{paused:false,draining:false},{paused:true,draining:true},{}]) {
    invariantSweep({bots,automatic,now:1_000_000,state:{heartbeatDir:dir},notify:()=>assert.fail('no alert expected')});
    const host=JSON.parse(fs.readFileSync(path.join(dir,'bridge-heartbeat.json'),'utf8')).helperLinks;
    assert.deepEqual(host,{version:1,observedAt:1_000_000,...automatic});
  }
});
function setup() {
  const bots = new Bots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-inv-')), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Watched', cwd: os.tmpdir() });
  const alerts = []; const state = { heartbeatDir: null };
  return { bots, bot, alerts, state, notify: (n) => alerts.push(n) };
}
test('automatic actions paused for over 2 minutes: one red notice naming the cause, once, and again only after it clears', () => {
  const { bots, alerts, state, notify } = setup();
  const automatic = { paused: true, status: () => ({ paused: true, reason: 'unsettled automatic operations' }) };
  const run = (now, paused = true) => invariantSweep({ bots, panes: [], automatic: { ...automatic, paused, status: () => ({ paused, reason: 'unsettled automatic operations' }) }, now, state, notify });
  run(1_000_000); run(1_000_000 + 1 * M); assert.equal(alerts.length, 0, 'not yet 2 minutes');
  run(1_000_000 + 3 * M); run(1_000_000 + 9 * M); assert.equal(alerts.length, 1);
  assert.match(alerts[0].title + alerts[0].body, /paused/i); assert.match(alerts[0].body, /unsettled automatic operations/);
  run(1_000_000 + 10 * M, false); run(1_000_000 + 20 * M); run(1_000_000 + 24 * M); assert.equal(alerts.length, 2, 'a second pause is a second notice');
});
test('an agent that is idle for 3 minutes with no finish row and a bot that was told nothing raises a notice', () => {
  const { bots, bot, alerts, state, notify } = setup();
  const t0 = 2_000_000_000_000;
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'scan', at: t0 - 30 * M, followed: true }]));
  const panes = [{ id: 'terminal-h', provider: 'codex', turn: 'idle', alive: true }];
  const look = (now) => invariantSweep({ bots, panes, automatic: { paused: false, status: () => ({}) }, now, state, notify });
  look(t0); look(t0 + 2 * M); assert.equal(alerts.length, 0);
  look(t0 + 4 * M); look(t0 + 8 * M); assert.equal(alerts.filter((a) => /finished/i.test(a.title + a.body)).length, 1);
});
// E-27 (R-36387): the sweep no longer tells him about an idle order. Its in-memory duplicate re-sent a weeks-old order after every
// restart; the order watchdog (bot-events.mjs) wakes the bot, tells him once (stored) and ends the order (nothing-old-at-start.test.mjs).
test('an open order that nobody works on is not this sweep\'s notice', () => {
  const { bots, bot, alerts, state, notify } = setup();
  const b = bots.read(bot.id); b.workOrder = { state: 'confirmed', words: 'x', checks: [{ text: 'scan done', met: false }] }; bots.write(b);
  bots.append(bot.id, { role: 'bot', text: 'Working on it.' });
  const base = Date.now();
  const look = (now) => invariantSweep({ bots, panes: [], automatic: { paused: false, status: () => ({}) }, now, state, notify });
  look(base + 5 * M); look(base + 16 * M); look(base + 20 * M);
  assert.equal(alerts.filter((a) => /order/i.test(a.title + a.body)).length, 0);
});
test('a bot reply that promises a check time raises a notice once', () => {
  const { bots, bot, alerts, state, notify } = setup();
  bots.append(bot.id, { role: 'bot', text: 'Done for now; I have scheduled another check for 09:50.' });
  const now = Date.now() + 1000;
  const look = (n) => invariantSweep({ bots, panes: [], automatic: { paused: false, status: () => ({}) }, now: n, state, notify });
  look(now); look(now + M);
  assert.equal(alerts.filter((a) => /promis/i.test(a.title + a.body)).length, 1);
});
// Step 3 (S2.23), re-scoped by data: of 2,407 stored real replies none carries a leftover control tag, so the real risk is a tag that slips through unparsed. If one ever does, Noam is told once (a loud error, never a silent one).
test('a bot reply that still contains a control tag raises a notice once', () => {
  const { bots, bot, alerts, state, notify } = setup();
  bots.append(bot.id, { role: 'bot', text: 'All met. [order-done] and also [met: 2]' });
  const now = Date.now() + 1000;
  const look = (n) => invariantSweep({ bots, panes: [], automatic: { paused: false, status: () => ({}) }, now: n, state, notify });
  look(now); look(now + M);
  assert.equal(alerts.filter((a) => /control tag|unparsed/i.test(a.title + a.body)).length, 1);
  const clean = setup(); clean.bots.append(clean.bot.id, { role: 'bot', text: 'Dust finished; [see the report](http://x) and a [normal] note.' });
  invariantSweep({ bots: clean.bots, panes: [], automatic: { paused: false, status: () => ({}) }, now: Date.now() + 1000, state: clean.state, notify: clean.notify });
  assert.equal(clean.alerts.length, 0, 'ordinary brackets and links are not control tags');
});

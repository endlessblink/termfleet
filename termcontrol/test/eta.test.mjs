// Noam 2026-11-01 (R-21788): "a failure. I want an eta".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { timingLine, durationsFromBots, usualMinutes } from '../bridge/eta.mjs';
import { Bots } from '../bridge/bots.mjs';
import { brainBrief as standingBrief } from '../bridge/bots.mjs';
import { handoffHtml } from '../app/handoff-view.mjs';
const M = 60_000;

test('with enough past runs the line gives minutes left as an estimate with a range', () => {
  const past = [10, 12, 15, 18, 20, 25, 30, 40].map((m) => m * M);
  const line = timingLine(5 * M, past);
  assert.match(line, /running 5 min; from 8 past runs \(usually \d+ min/);
  assert.match(line, /about \d+ min left \(between \d+ and \d+\)/);
  assert.match(line, /estimate/);
});
test('an agent slower than most past runs gets no promise and a check-back time', () => {
  assert.match(timingLine(90 * M, [10, 12, 15, 18].map((m) => m * M)), /longer than usual, give no promise[\s\S]*check again/);
});
test('too little history says so plainly and still names a check-back time', () => {
  assert.match(timingLine(4 * M, [10 * M]), /too few finished runs[\s\S]*10 minutes/);
});
test('durations come from helper start to completion event, and silly values are dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-eta-'));
  fs.mkdirSync(path.join(dir, 'b1'));
  fs.writeFileSync(path.join(dir, 'b1', 'helpers.json'), JSON.stringify([{ paneId: 'p1', at: 1_000_000 }, { paneId: 'p2', at: 1_000_000 }]));
  fs.writeFileSync(path.join(dir, 'b1', 'bot.json'), JSON.stringify({ helperEvents: { a: { identity: { kind: 'completion', paneId: 'p1' }, at: 1_000_000 + 12 * M }, b: { identity: { kind: 'completion', paneId: 'p2' }, at: 1_000_000 + 5_000 } } }));
  assert.deepEqual(durationsFromBots(dir), [12 * M]);
});
test('a bot\'s terminal digest carries the timing line and the standing rules demand an estimate', () => {
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.match(src, /timingLine\(/);
  assert.match(fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8'), /never answer that you have no ETA/i);
});

test('a hand-off row carries the usual duration from past runs, and the screen shows it', () => {
  assert.deepEqual(usualMinutes([10, 20, 30].map((m) => m * M)), { minutes: 20, runs: 3 });
  assert.equal(usualMinutes([10 * M]), null);
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /handoffHtml\(/);
  const render = usual => handoffHtml({ role: 'handoff', to: 'Agent', pane: 'p1', usual }, { ui: en => en, esc: String });
  assert.match(render({ minutes: 20, runs: 3 }), /bot-handoff-usual[^>]*>· usually about 20 min/);
  assert.doesNotMatch(render(null), /usually about/);
  const bots = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.match(bots, /message\.role === 'handoff' && !message\.usual/);
  // The rule is checked where it acts: in the brief a bot is actually given.
  assert.match(standingBrief({ id: 'aaaaaaaaaaaa', name: 'Fixture', provider: 'claude', cwd: '/tmp' }), /hand work to a terminal agent, tell Noam in the same reply[^\n]*how long it usually takes/);
});

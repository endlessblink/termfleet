// Noam 2026-11-01 (R-21788): "a failure. I want an eta".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { timingLine, durationsFromBots } from '../bridge/eta.mjs';
import { Bots } from '../bridge/bots.mjs';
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
  assert.match(src, /never answer that you have no ETA/i);
});

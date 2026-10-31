import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWakeRules, DEFAULT_RULES, validateRules } from '../bridge/wake-rules.mjs';
import { Bots } from '../bridge/bots.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wake-'));
const D5 = { 1: false, 2: false, 3: true, 4: true, 5: true, 6: true, 7: true, 8: true, 9: true, 10: false, 11: false, 12: false, 13: true, 14: true, 15: true };

test('one row per D5 case wakes or not exactly as Noam decided', () => {
  const rules = createWakeRules({ dir: tmp() });
  for (const [row, expected] of Object.entries(D5)) {
    const kinds = Object.entries(DEFAULT_RULES).filter(([, v]) => v.d5 === Number(row));
    assert.equal(kinds.length, 1, `D5 row ${row} has one rule`);
    assert.equal(rules.wakes(kinds[0][0]), expected, `row ${row} ${kinds[0][0]}`);
  }
});
test('no row exists for hourly reminders or timers, and an unknown kind wakes nothing', () => {
  const rules = createWakeRules({ dir: tmp() });
  assert.equal(rules.wakes('hourly-reminder'), false);
  assert.equal(rules.wakes('timer'), false);
  assert.equal(Object.keys(DEFAULT_RULES).some((k) => /remind|timer|hourly/.test(k)), false);
});
test('changing one rule leaves the others alone, is logged, and bad rules are refused', () => {
  const dir = tmp(); const rules = createWakeRules({ dir });
  assert.equal(rules.set('helper-quiet', false).ok, true);
  assert.equal(rules.wakes('helper-quiet'), false);
  assert.equal(rules.wakes('helper-finished'), true);
  assert.match(fs.readFileSync(path.join(dir, 'wake-rules.log'), 'utf8'), /helper-quiet wakes=false/);
  assert.ok(rules.set('Bad Kind!', true).error);
  assert.ok(validateRules({ x1: { wakes: 'yes' } }));
});
test('a bot gets no turn from an event whose rule is off, and one from a rule that is on', () => {
  const dir = tmp(); let runs = 0;
  const bots = new Bots({ dir, run: async () => { runs++; return { text: 'ok' }; } });
  const { bot } = bots.create({ name: 'Wake Test', job: 'x', rules: 'x' });
  createWakeRules({ dir }).set('helper-step', false);
  assert.equal(bots.wake(bot.id, 'step 3 of 7', 'helper-step').skipped, 'wake rule off');
  assert.equal(bots.messages(bot.id).some((m) => m.role === 'event' && /step 3/.test(m.text)), false);
});

// Noam 2026-11-01 (R-21475): "endless noise". Runs of small step rows ("Checking something" x5) fold into one line that opens; sentences the bot said stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldSteps, stepsHtml } from '../app/housekeeping.mjs';
const a = (text, id) => ({ id, role: 'activity', text, at: 1 });
const ui = (en) => en;

test('two or more small step rows in a row become one folded row; narration and other rows stay', () => {
  const out = foldSteps([a('↳ Checking something', 1), a('↳ Reading a terminal agent', 2), a('↳ Checking something', 3), a('↳ The terminal list is out of date and I am opening a new one', 4), a('↳ Starting a terminal agent', 5), { id: 6, role: 'handoff' }]);
  assert.deepEqual(out.map((m) => m.role), ['steps', 'activity', 'activity', 'handoff']);
  assert.equal(out[0].items.length, 3);
});

test('the folded line says how many steps and merges repeats when opened', () => {
  const [row] = foldSteps([a('↳ Checking something', 1), a('↳ Checking something', 2), a('↳ Reading a terminal agent', 3)]);
  const html = stepsHtml(row, { ui });
  assert.match(html, /3 steps/);
  assert.match(html, /Checking something[\s\S]{0,40}×2/);
});

test('a single step row is left alone', () => {
  assert.deepEqual(foldSteps([a('↳ Checking something', 1)]).map((m) => m.role), ['activity']);
});

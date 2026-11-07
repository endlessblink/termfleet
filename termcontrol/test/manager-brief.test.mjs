import test from 'node:test';
import assert from 'node:assert/strict';
import { brainBrief } from '../bridge/bots.mjs';

// Noam 2026-11-07 (R-25063): the agent is the manager and gate to all work; it must update him, say what we wait for and about how long.
const brief = brainBrief({ name: 'Q', job: 'x' });
test('the bot brief carries the manager rules', () => {
  assert.match(brief, /manager and the gate to all the work/);
  assert.match(brief, /what we wait for, whether it is the machine or him, about how long/);
  assert.match(brief, /When an estimate slips, say so/);
  assert.match(brief, /one concrete question with the choices, your default/);
});
test('the brief no longer tells the bot to name a report-back time the reply gate would rewrite', () => {
  assert.doesNotMatch(brief, /when you will report back/);
  assert.match(brief, /never name a clock time to check back/);
});

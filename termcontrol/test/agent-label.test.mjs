// Noam 2026-11-01 (R-21618): "↪ Handed to Noams full request is attached word for" - the agent was named by its prompt text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { agentLabel } from '../app/housekeeping.mjs';
import { handoffHtml } from '../app/handoff-view.mjs';
test('a short name stays, a prompt-like name becomes "a terminal agent"', () => {
  assert.equal(agentLabel('Desk Gmail drafts'), 'Desk Gmail drafts');
  assert.equal(agentLabel('politic-fighter'), 'politic-fighter');
  assert.equal(agentLabel('Noams full request is attached word for'), 'a terminal agent');
  assert.equal(agentLabel("Noam's full request is attached word for word - follow every numbered requirement"), 'a terminal agent');
  assert.equal(agentLabel(''), 'a terminal agent');
});
test('both the writer and the screen use it', () => {
  assert.match(fs.readFileSync(new URL('../../scripts/termfleet-team.mjs', import.meta.url), 'utf8'), /agentLabel\(/);
  assert.match(fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), /handoffHtml\(/);
  const rendered = handoffHtml({ role: 'handoff', to: "Noam's full request is attached word for word", pane: 'p1' }, { ui: en => en, esc: String });
  assert.match(rendered, /Handed to a terminal agent/);
  assert.doesNotMatch(rendered, /full request/);
});

import { plainNote } from '../app/housekeeping.mjs';
test('the "Closed the terminal" note names the agent shortly and speaks his language (R-21626)', () => {
  const ui = (en, he) => he;
  const raw = 'Closed the "Noam\'s full request is attached word for word - follow every numbered requirement" terminal; its work was finished.';
  assert.equal(plainNote(raw, ui), 'סגרתי את סוכן המסוף, העבודה שלו הסתיימה.');
  assert.equal(plainNote('Closed the "Desk Gmail drafts" terminal; its work was finished.', ui), 'סגרתי את Desk Gmail drafts, העבודה שלו הסתיימה.');
  assert.equal(plainNote('anything else', ui), 'anything else');
});

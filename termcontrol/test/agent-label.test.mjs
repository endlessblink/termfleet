// Noam 2026-11-01 (R-21618): "↪ Handed to Noams full request is attached word for" - the agent was named by its prompt text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { agentLabel } from '../app/housekeeping.mjs';
test('a short name stays, a prompt-like name becomes "a terminal agent"', () => {
  assert.equal(agentLabel('Desk Gmail drafts'), 'Desk Gmail drafts');
  assert.equal(agentLabel('politic-fighter'), 'politic-fighter');
  assert.equal(agentLabel('Noams full request is attached word for'), 'a terminal agent');
  assert.equal(agentLabel("Noam's full request is attached word for word - follow every numbered requirement"), 'a terminal agent');
  assert.equal(agentLabel(''), 'a terminal agent');
});
test('both the writer and the screen use it', () => {
  assert.match(fs.readFileSync(new URL('../../scripts/termfleet-team.mjs', import.meta.url), 'utf8'), /agentLabel\(/);
  assert.match(fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), /agentLabel\(m\.to\)/);
});

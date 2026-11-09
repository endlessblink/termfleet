import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// S2.67 — source-level proof that the false "finished but not answered" note is gated by the rule.
const bots = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');

test('the note is gated by the unwoken-note rule, not by any failing verdict', () => {
  assert.match(bots, /if \(unwokenNoteDue\(event, this\.now\(\), 60000, bot\.helperEvents\)\)/);
  assert.doesNotMatch(bots, /event\.wakeVerdict && !event\.wakeVerdict\.shownAt && \['observed', 'pending'\]/);
});

test('the rule only answers for completion results', () => {
  const rule = fs.existsSync(new URL('../bridge/unwoken-note.mjs', import.meta.url))
    ? fs.readFileSync(new URL('../bridge/unwoken-note.mjs', import.meta.url), 'utf8') : '';
  assert.match(rule, /kind !== 'completion'/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// S2.86: the wake text for a finished helper tells the bot to turn the helper's blocker into a real question.
const src = fs.readFileSync(new URL('../bridge/helper-completions.mjs', import.meta.url), 'utf8');
test('a blocked helper result carries an instruction to ask Noam one question with options and a default', () => {
  assert.match(src, /blockedLine\(/);
  assert.match(src, /Turn the blocker into ONE question to Noam with the question tool/);
  assert.match(src, /recommended default/);
});

// S2.99 proof test (Noam 10 Nov): a bot sent him to "the questions above" and a box at the bottom repeated the question.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the chat draws open questions under the latest answer and no longer repeats the question in a bottom box', () => {
  const app = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(app, /const openQuestionsHtml=moveDown\?/);
  assert.match(app, /currentAttention\?\.kind==='question'\)\{help\.hidden=true/);
  assert.match(app, /questions waiting for you/);
});

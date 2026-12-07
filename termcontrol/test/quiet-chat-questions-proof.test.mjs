// S2.99 proof test (Noam 10 Nov): a bot sent him to "the questions above" and a box at the bottom repeated the question.
// S2.161 C (decision A, 7 Dec) keeps both rules and moves the place: open questions wait in the one sheet above the message box,
// one at a time, and nothing repeats a question in a second box at the bottom.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the chat draws open questions under the latest answer and no longer repeats the question in a bottom box', () => {
  const app = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const home = fs.readFileSync(new URL('../app/waiting-matters.mjs', import.meta.url), 'utf8');
  assert.match(app, /waitingMatters\(withPending/, 'open questions are counted and drawn in the one home, below the conversation');
  assert.match(app, /currentAttention\?\.kind==='question'\)\{help\.hidden=true/, 'no box repeats the question at the bottom');
  assert.match(home, /waiting for you/, 'the thin line says how many wait');
});

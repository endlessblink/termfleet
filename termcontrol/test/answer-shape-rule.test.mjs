// S2.97 proof test (Noam R-26153/R-26154, 10 Nov): "I have no clue what this is about and I must know always".
// An English chat got no answer shape at all; a helper report was only told "4 short plain lines".
import test from 'node:test';
import assert from 'node:assert/strict';
import { replyHint } from '../bridge/reply-contract.mjs';

test('every turn, in English too, is told to open with what the answer is about and to use plain words', () => {
  assert.match(replyHint('please fix this today'), /what this is about/);
  assert.match(replyHint('please fix this today'), /Needs you:/);
  assert.match(replyHint('תתקן את זה היום'), /על מה/);
});

// S2.97 proof test (Noam R-26153/R-26154, 10 Nov): "I have no clue what this is about and I must know always".
// The bots had no answer shape in their standing instructions, and a helper report was only told "4 short plain lines".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the standing instructions and every helper report carry the answer shape: what it is about first, plain words', () => {
  const bots = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  const contract = fs.readFileSync(new URL('../bridge/reply-contract.mjs', import.meta.url), 'utf8');
  assert.match(contract, /Line 1 says what this is about/);
  assert.match(contract, /"Done:", "Not done:", "Needs you:"/);
  assert.match(fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8'), /How every answer to Noam is shaped/);
  assert.match(bots, /Host reporting obligation\][^`]*ANSWER_SHAPE\.en/);
});

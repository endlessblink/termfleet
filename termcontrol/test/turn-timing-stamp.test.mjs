import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// R-25722: a 37-40 s gap between a message or wake and the bot's first sign of work had no record of where it went.
// The drain now stamps its start in the bot folder, so the gap splits into "before the drain" and "after it".
test('the bot drain stamps its start into turn-timing.jsonl', () => {
  const source = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.match(source, /turn-timing\.jsonl[\s\S]{0,200}stage: 'drain-start'|stage: 'drain-start'[\s\S]{0,200}turn-timing\.jsonl/);
  assert.match(source, /stage: 'run-start'[\s\S]{0,160}promptChars/, 'the turn stamps its run start with the prompt size');
  assert.match(source, /current\.activity = 'Getting started on it'/, 'the running turn shows a first label at run start');
  assert.match(source, /stamp\('brain-spawned'\)[\s\S]{0,400}stamp\('brain-first-output'\)/, 'the brain run stamps spawn and first output');
});

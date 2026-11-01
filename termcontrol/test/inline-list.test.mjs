// Noam 2026-11-01 (R-21755): "again structure is bad, its not readable like this..." - a numbered read-back jammed into one paragraph.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readableReply } from '../bridge/readable-replies.mjs';
const text = '1. “showcase huge amounts of data” — starting with `/home/`. 2. “explain the difference between home and root” and whether they are on the same drive. I will hand the storage view to a terminal agent now.';
test('inline numbered items each start on their own line', () => {
  const out = readableReply(text).text.split('\n').filter(Boolean);
  assert.match(out[0], /^1\. /);
  assert.match(out[1], /^2\. /);
  assert.ok(out.length >= 3, 'the closing sentence is its own line');
});
test('ordinary sentences with a number in them are left alone', () => {
  const plain = 'The disk is 2. It has 3 partitions and 1. one is full.';
  assert.equal(readableReply('Version 2.5 is live and 3 files changed.').text, 'Version 2.5 is live and 3 files changed.');
  assert.equal(readableReply(plain).text.includes('\n'), false);
});
test('narration rows get the same repair and keep their line breaks', () => {
  const bots = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.match(bots, /message\.role === 'activity'[\s\S]{0,200}readableReply/);
  const css = fs.readFileSync(new URL('../app/housekeeping.mjs', import.meta.url), 'utf8');
  assert.match(css, /\.bot-narration\{white-space:pre-line\}/);
});

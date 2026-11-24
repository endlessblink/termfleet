import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// S2.85 — the silent start is split into process start, thread start and first message.
const src = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');

test('the brain reader stamps the thread start and the first agent message', () => {
  assert.match(src, /stamp\('brain-thread-started'\)/);
  assert.match(src, /stamp\('brain-first-message'\)/);
});

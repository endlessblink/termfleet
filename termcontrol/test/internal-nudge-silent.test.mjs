import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkStalledBots } from '../bridge/stall-wake.mjs';

// S2.87 — an instruction meant for the model is never printed into Noam's chat.
test('the stalled-requests nudge wakes the bot quietly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-nudge-'));
  const calls = [];
  const bots = {
    list: () => [{ id: 'b1', helpers: [] }],
    running: new Set(), queues: new Map(),
    openWork: () => [{ id: 'R-1', status: 'open', at: 1, words: 'do the thing' }],
    messages: () => [],
    folder: () => dir,
    wake: (...args) => { calls.push(args); return { ok: true }; },
  };
  const woken = checkStalledBots({ bots, panes: [], now: Date.now() + 3_600_000 });
  assert.deepEqual(woken, ['b1']);
  assert.equal(calls.length, 1);
  // Since 2e5b6496 the reminder also yields to a Stop Noam pressed.
  assert.deepEqual(calls[0][3], { quiet: true, respectOwnerStop: true });
});

test('the three self-check nudges in the bot are quiet', () => {
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.equal((src.match(/undefined, \{ quiet: true \}\); \/\/ S2\.87/g) || []).length, 3);
});

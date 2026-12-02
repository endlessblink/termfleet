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

test('the self-checks never ask for a second reply after one was shown: they run before it shows (S1.7, replaces the quiet S2.87 nudges)', () => {
  const src = fs.readFileSync(new URL('../bridge/bot-result-publication.mjs', import.meta.url), 'utf8');
  const coordinator = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.equal(((src + coordinator).match(/undefined, \{ quiet: true \}\); \/\/ S2\.87/g) || []).length, 0, 'no after-showing nudge is left');
  assert.match(src, /replyClaimProblem\(id, asked\.text/, 'the promise, ready, wait and claim checks run on the reply before it shows');
  assert.ok(src.indexOf('replyClaimProblem(id, asked.text') < src.indexOf('else if (bot && !silent) appendExecutionReply'), 'checks precede publication');
});

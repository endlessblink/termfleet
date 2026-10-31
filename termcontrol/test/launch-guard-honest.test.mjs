import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

// Noam 31 Oct: "on Codex (backup) until Claude resets 18:06" was false: Claude was only waiting for his Allow tap.
test('a launch-guard refusal is recorded as needing approval, never as a reset time', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-guard-'));
  const store = new Bots({ dir, run: async () => ({ text: 'x' }) });
  store.markLimited('claude', { text: 'launch guard refused', resetsAt: null });
  assert.equal(store.health().claude.kind, 'launch-guard');
  store.markLimited('codex', { text: 'usage limit', resetsAt: Date.now() + 3600_000 });
  assert.equal(store.health().codex.kind, undefined);
});

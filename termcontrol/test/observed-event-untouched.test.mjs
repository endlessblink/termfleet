import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

// 7 Nov: a retire-with-notice rule for observed results without a helper record was built, then removed: the real stuck case was a
// 'closeability' notice (never owed), and no real event has a key without a record. Reconcile must not rewrite events it cannot prove.
test('reconcile leaves an observed event with a missing helper record exactly as it is and adds no chat row', () => {
  const bots = new Bots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-untouched-')), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  const file = path.join(bots.folder(bot.id), 'bot.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.helperEnrollments = {};
  raw.helperEvents = { gone: { state: 'observed', enrollmentKey: 'gone-key', at: Date.now() - 3 * 3600_000, text: 'finished', identity: { kind: 'completion' } } };
  fs.writeFileSync(file, JSON.stringify(raw));
  const rowsBefore = bots.messages(bot.id).length;
  bots.reconcileHelperEvents(bot.id);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).helperEvents.gone.state, 'observed');
  assert.equal(bots.messages(bot.id).length, rowsBefore);
});

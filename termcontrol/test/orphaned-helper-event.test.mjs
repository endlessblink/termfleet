import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

// S2.24: a finished-helper result whose helper record is gone can never be delivered. It is said out loud once, kept, and no longer counted as stuck.
function setup() {
  const bots = new Bots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-orphan-')), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  const file = path.join(bots.folder(bot.id), 'bot.json');
  const long = Date.now() - 3 * 3600_000;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.helperEnrollments = { 'kept-key': { source: 's', cursor: 1 } };
  raw.helperEvents = {
    orphan: { state: 'observed', enrollmentKey: 'gone-key', at: long, text: 'The migration finished and 12 files changed.', identity: { kind: 'completion' } },
    covered: { state: 'observed', enrollmentKey: 'kept-key', at: long, text: 'still has its record', identity: { kind: 'completion' } },
    young: { state: 'observed', enrollmentKey: 'gone-key', at: Date.now() - 60_000, text: 'just happened', identity: { kind: 'completion' } },
    delivered: { state: 'delivered', enrollmentKey: 'gone-key', at: long, text: 'already delivered', identity: { kind: 'completion' } },
  };
  fs.writeFileSync(file, JSON.stringify(raw));
  return { bots, bot, file };
}
test('an observed result with no helper record is said out loud once and then retired, never deleted', () => {
  const { bots, bot, file } = setup();
  bots.reconcileHelperEvents(bot.id);
  const state = (key) => JSON.parse(fs.readFileSync(file, 'utf8')).helperEvents[key].state;
  assert.equal(state('orphan'), 'orphaned');
  const rows = bots.messages(bot.id).filter(m => m.orphanOf);
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /could not be delivered automatically/);
  assert.match(rows[0].text, /The migration finished and 12 files changed\./, 'the kept result is quoted');
  bots.reconcileHelperEvents(bot.id);
  assert.equal(bots.messages(bot.id).filter(m => m.orphanOf).length, 1, 'said only once');
  assert.deepEqual(['covered', 'young', 'delivered'].map(state), ['observed', 'observed', 'delivered'], 'only the true orphan is touched');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Bots } from '../../bridge/bots.mjs';
import { Routines } from '../../bridge/routines.mjs';
import { legacyAdapter } from '../legacy.mjs';
import { TRIAL_BOT_ID as id } from '../switch.mjs';

test('a restore-stage verification failure leaves the current old directory and routines untouched', async t => {
  const root = mkdtempSync('/tmp/tc-restore-stage-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bots = new Bots({ dir: join(root, 'bots'), panesNow: async () => [] });
  bots.write({ id, name: 'health-coach_dev', watches: [], sessions: {} }, { create: true });
  bots.append(id, { role: 'operator', text: 'Original private bytes' });
  const routines = new Routines({ file: join(root, 'routines.json') });
  routines.create({ pane: `bot:${id}`, text: 'Private routine', days: [1], time: '09:15' });
  const old = legacyAdapter({ bots, routines, blocksOld: () => false, transactionDirectory: join(root, 'transactions') });
  const transaction = old.beginTransfer();
  const botBytes = readFileSync(join(bots.folder(id), 'bot.json'));
  const chatBytes = readFileSync(join(bots.folder(id), 'chat.jsonl'));
  const savedRoutines = structuredClone(routines.forPane(`bot:${id}`));
  symlinkSync(join(root, 'missing'), join(transaction, 'bot', 'unsupported-link'));
  assert.throws(() => old.rollbackTransfer(transaction), /unsupported file/);
  assert.deepEqual(readFileSync(join(bots.folder(id), 'bot.json')), botBytes);
  assert.deepEqual(readFileSync(join(bots.folder(id), 'chat.jsonl')), chatBytes);
  assert.deepEqual(routines.forPane(`bot:${id}`), savedRoutines);
});

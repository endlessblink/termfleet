import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { defaultDir } from '../bridge/bot-run.mjs';
import { findOwnerWords } from '../bridge/owner-words.mjs';
import { ledgerDir } from '../bridge/requirements.mjs';

test('custom bot storage keeps signed owner receipts and requirements inside its private directory', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-storage-isolation-'));
  const original = process.env.TC_CONFIG_DIR;
  process.env.TC_CONFIG_DIR = path.join(root, 'other-account');
  t.after(() => {
    if (original === undefined) delete process.env.TC_CONFIG_DIR;
    else process.env.TC_CONFIG_DIR = original;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = path.join(root, 'private-bots');
  const bots = new Bots({ dir, run: async () => { throw new Error('No provider may run'); } });
  // Assert isolation before writing any owner receipt, including in the RED run.
  assert.equal(bots.ownerWordsBase, dir);
  assert.equal(bots.reqDir(), path.join(dir, 'requirements'));
  bots.closing = true;
  const { bot } = bots.create({ name: 'Private storage probe', cwd: root });
  const receipt = bots.send(bot.id, 'Keep this synthetic request private.', { owner: true });
  assert.equal(receipt.ok, true);
  const message = bots.strictTaskChat(bot.id).find(row => row.role === 'operator');
  assert.equal(findOwnerWords(message.id, { base: dir })?.botId, bot.id);
  assert.equal(fs.existsSync(path.join(process.env.TC_CONFIG_DIR, 'owner-words.jsonl')), false);
});

test('canonical bot storage preserves configured owner and requirements locations', () => {
  const bots = new Bots({ dir: defaultDir() });
  assert.equal(bots.ownerWordsBase, undefined);
  assert.equal(bots.reqDir(), ledgerDir());
});

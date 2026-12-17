// Q.51 (Noam, 17 Dec 2026): he tapped "כן, אני סומך על התיקייה", the terminal service answered
// "startup_menu_not_open; nothing was sent", and every later tap was refused as "Delivery is unconfirmed".
// A refusal that says nothing was written must leave the question answerable; an unknown failure must not.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChoiceReceipts } from '../bridge/choice-receipts.mjs';

test('a refusal that says "nothing was sent" lets the same answer be tapped again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const receipts = new ChoiceReceipts(path.join(dir, 'r.json'));
  const first = await receipts.send('pane', 'claude::prompt:trust', '2', async () => { throw new Error('startup_menu_not_open; nothing was sent'); });
  assert.notEqual(first.ok, true);
  const again = await receipts.send('pane', 'claude::prompt:trust', '2', async () => ({ ok: true }));
  assert.equal(again.ok, true, 'the second tap is delivered');
});

test('an unknown delivery failure still blocks a blind second answer', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const receipts = new ChoiceReceipts(path.join(dir, 'r.json'));
  await receipts.send('pane', 'ask', '2', async () => { throw new Error('socket closed'); });
  const again = await receipts.send('pane', 'ask', '2', async () => ({ ok: true }));
  assert.equal(again.uncertain, true);
});

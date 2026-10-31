// A dismissal in the app closes the request in the ledger, the one record of his requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureMessage, loadLedger, dropDismissedAsk } from '../bridge/requirements.mjs';

test('dismissing #n of a terminal conversation drops exactly its open items, nothing else', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-dismiss-ledger-'));
  const file = '/tmp/session-a.jsonl';
  captureMessage({ text: 'add a stop button', project: 'p', source: file, askN: 1 }, { dir });
  captureMessage({ text: 'make the header calmer', project: 'p', source: file, askN: 2 }, { dir });
  captureMessage({ text: 'add a stop button', project: 'p', source: '/tmp/other.jsonl', askN: 1 }, { dir });
  assert.equal(dropDismissedAsk(file, 1, { dir }), 1);
  const items = [...loadLedger({ dir }).items.values()];
  const by = (src, n) => items.find((it) => it.source === src && it.askN === n).status;
  assert.equal(by(file, 1), 'dropped');
  assert.notEqual(by(file, 2), 'dropped', 'other requests stay open');
  assert.notEqual(by('/tmp/other.jsonl', 1), 'dropped', 'same words in another conversation stay open');
  assert.equal(dropDismissedAsk(file, 1, { dir }), 0, 'already closed');
  fs.rmSync(dir, { recursive: true, force: true });
});

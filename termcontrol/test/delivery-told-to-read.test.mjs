// The send door's closed-card continue (manager, 26 Nov): the app hands the message to the new card as a task file to read. A receipt
// counts only as "told to read the file", and only for the exact file stored when the send was asked: inside TermFleet's own
// child-task store, content unchanged (digest), carrying this delivery's mark. Never any other file, and never a mark elsewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { scanDeliveryReceipt } from '../bridge/delivery-reconciliation.mjs';

const S = '01a21988-2f29-7de3-afd0-f349ab67e462', D = 'D-0a1b2c3d';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-told-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = path.join(root, 'child-tasks'), other = path.join(root, 'elsewhere'); fs.mkdirSync(store); fs.mkdirSync(other);
  const task = path.join(store, 'termfleet-helper-v1-task.md'), body = `[delivery ${D}] Please continue the export.`;
  fs.writeFileSync(task, body); fs.writeFileSync(path.join(other, 'termfleet-helper-v1-task.md'), body);
  const digest = crypto.createHash('sha256').update(body).digest('hex');
  const conv = path.join(root, `rollout-${S}.jsonl`), at = Date.now();
  const say = (message) => fs.writeFileSync(conv, [{ timestamp: new Date(at - 1000).toISOString(), type: 'session_meta', payload: { id: S } },
    { timestamp: new Date(at).toISOString(), type: 'event_msg', payload: { type: 'user_message', message } }].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const scan = (extra) => scanDeliveryReceipt({ file: conv, provider: 'codex', sessionId: S, delivery: D, since: at - 5000, now: at + 5000, ...extra });
  return { root, store, other, task, digest, say, scan };
}

test('a closed card told to read the exact stored task file counts as "told to read the file", not as received in full', (t) => {
  const f = fixture(t);
  f.say(`Goal: continued\nFull instructions: Read ${f.task} and carry out the instructions in it.`);
  const proof = f.scan({ taskFile: f.task, taskDigest: f.digest, taskStore: f.store });
  assert.equal(proof?.toldToRead, true, 'its own record names the exact file, which holds this delivery');
  assert.equal(proof?.session_id, S);
});

test('anything less is no receipt: another file, a changed file, a file outside the store, no stored file, or no mark', (t) => {
  const f = fixture(t);
  const told = (file) => f.say(`Goal: continued\nFull instructions: Read ${file} and carry out the instructions in it.`);
  told(path.join(f.other, 'termfleet-helper-v1-task.md'));
  assert.equal(f.scan({ taskFile: f.task, taskDigest: f.digest, taskStore: f.store }), null, 'a different file with the same mark is not this one');
  assert.equal(f.scan({ taskFile: path.join(f.other, 'termfleet-helper-v1-task.md'), taskDigest: f.digest, taskStore: f.store }), null, 'outside the store');
  told(f.task);
  assert.equal(f.scan({}), null, 'no task file was stored when the send was asked');
  fs.appendFileSync(f.task, ' (edited)');
  assert.equal(f.scan({ taskFile: f.task, taskDigest: f.digest, taskStore: f.store }), null, 'its content changed since it was asked');
  fs.writeFileSync(f.task, 'Please continue the export.');
  const bare = crypto.createHash('sha256').update('Please continue the export.').digest('hex');
  assert.equal(f.scan({ taskFile: f.task, taskDigest: bare, taskStore: f.store }), null, 'the file does not carry this delivery');
});

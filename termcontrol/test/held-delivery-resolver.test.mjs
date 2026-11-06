import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHeldDeliveryResolver, deliverHeldTo } from '../bridge/held-messages.mjs';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';

const ref = { kind: 'held', source_id: 'a:b', row_ids: ['a', 'b'], pane_id: 'terminal-x', provider: 'codex', session_id: 's1',
  deliveries: [{ marker: 'D-0000000a', at: 100 }, { marker: 'D-0000000b', at: 101 }] };
const pending = { kind: 'delivery', reference: ref };

test('a held batch is settled at start-up only when every marker is in the receiver record', () => {
  const seen = new Set(['D-0000000a', 'D-0000000b']);
  const resolve = createHeldDeliveryResolver({ transcriptPath: () => '/f', scan: ({ delivery }) => seen.has(delivery) ? { offset: 1 } : null });
  assert.match(resolve(pending), /^held-receipt:s1:D-0000000a,D-0000000b$/);
  seen.delete('D-0000000b');
  assert.equal(resolve(pending), null, 'one missing marker stays unknown, never absent and never replayed');
});

test('legacy references without markers, bad markers or an unknown provider stay unknown', () => {
  const resolve = createHeldDeliveryResolver({ transcriptPath: () => '/f', scan: () => ({}) });
  const { deliveries, ...legacy } = ref;
  assert.equal(resolve({ kind: 'delivery', reference: legacy }), null);
  assert.equal(resolve({ kind: 'delivery', reference: { ...ref, deliveries: [{ marker: 'nope', at: 1 }] } }), null);
  assert.equal(resolve({ kind: 'delivery', reference: { ...ref, provider: 'other' } }), null);
  assert.equal(createHeldDeliveryResolver({ transcriptPath: () => null, scan: () => ({}) })(pending), null);
  assert.equal(createHeldDeliveryResolver({ transcriptPath: () => { throw Error('x'); }, scan: () => ({}) })(pending), null);
});

test('an interrupted held delivery is settled by the barrier on restart and does not stay retained', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-held-settle-'));
  const row = { version: 1, id: 'op-1', label: 'automatic delivery', kind: 'delivery', state: 'uncertain', receipt: null, at: 5, reference: ref };
  fs.writeFileSync(path.join(dir, 'op-1.pending.json'), JSON.stringify(row));
  const resolve = createHeldDeliveryResolver({ transcriptPath: () => '/f', scan: () => ({ offset: 1 }) });
  const barrier = createAutomaticActionBarrier({ operationsDir: dir, settleDelivery: resolve });
  assert.equal(barrier.paused, false);
  assert.ok(fs.existsSync(path.join(dir, 'op-1.receipt.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'op-1.pending.json')));
  assert.equal(barrier.status().deliveries[0].state, 'settled');
});

test('the held dispatch reference carries the delivery markers of its rows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-held-ref-'));
  const { holdMessage } = await import('../bridge/held-messages.mjs');
  const pane = { id: 'terminal-x', alive: true, provider: 'codex', sessionId: 's1' };
  holdMessage(pane.id, 'hello\n[delivery D-0000000c]', { dir, target: pane });
  let captured;
  await deliverHeldTo(pane, { dir, send: async () => ({ uncertain: true }), resolveTarget: async () => pane,
    account: (reference, action) => { captured = reference; return action(); } });
  assert.deepEqual(captured?.deliveries?.map(d => d.marker), ['D-0000000c']);
});

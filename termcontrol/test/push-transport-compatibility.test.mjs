// Existing-module guard: older transports must preserve additive presentation metadata.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Push } from '../bridge/push.mjs';
import { resolvePushDelivery } from '../bridge/push-delivery.mjs';

const endpoint = 'https://push.invalid/compatibility', ownerId = 'private-owner';
const pickup = { version: 1, epoch: 'private-saved-epoch' };
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function fixture(t) {
  const dir = fs.mkdtempSync('/tmp/tf-push-compatibility-'), posts = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const push = new Push({ dir, fetchImpl: async url => {
    assert.equal(url, endpoint); posts.push(url); return { ok: true, status: 201 };
  } });
  assert.equal(push.file, path.join(dir, 'push.json'));
  push.subscribe({ endpoint }, { ownerId });
  push.mutate(data => { data.subscriptions[0].pickup = structuredClone(pickup); });
  // The already saved future plan contains an additive field in its immutable
  // recipient identity. Do not require future signup or pickup APIs in this guard.
  const plan = push.prepare({ title: 'Saved result', body: 'Private synthetic notice', force: true }, { key: 'private-compatibility' });
  plan.recipients[0].pickupEpoch = pickup.epoch;
  const { digest: ignored, ...body } = plan;
  plan.digest = digest(body);
  push.enqueueOnce(plan);
  return { push, posts, plan };
}
const reference = plan => ({ transport: 'web-push-v1', source_id: `push:${plan.id}`, pane_id: `subscription:${plan.recipients[0].id}`,
  store_id: plan.storeId, plan_digest: plan.digest, recipient_digest: digest(plan.recipients[0]) });

test('an older transport delivers an additive recipient identity without revocation or digest changes', async t => {
  const { push, posts, plan } = fixture(t), before = JSON.stringify(plan), exact = reference(plan);
  assert.equal(resolvePushDelivery({ reference: exact }, push.file), false);
  await push.dispatchPending(); await push.dispatchPending();
  const saved = push.read().queue[0];
  assert.equal(saved.deliveries[0].state, 'provider-accepted', 'additive pickup metadata is not a transport recipient change');
  assert.equal(posts.length, 1);
  assert.equal(JSON.stringify(plan), before); assert.equal(saved.digest, plan.digest);
  assert.deepEqual(saved.recipients, plan.recipients);
  assert.match(resolvePushDelivery({ reference: exact }, push.file), /^push-provider-accepted:/);
});

for (const state of ['claimed', 'acknowledged']) test(`same-binding legacy signup preserves ${state} presentation identity`, t => {
  const { push, plan } = fixture(t), recipient = plan.recipients[0];
  const presentation = { recipientId: recipient.id, epoch: pickup.epoch, claimId: 'private-saved-claim', claimedAt: 1, state,
    ...(state === 'acknowledged' ? { receipt: { claimId: 'private-saved-claim', kind: 'observed-present', at: 2 } } : {}) };
  push.mutate(data => { data.queue[0].presentations = [presentation]; });
  const queue = JSON.stringify(push.read().queue);
  push.subscribe({ endpoint }, { ownerId });
  const saved = push.read();
  assert.deepEqual(saved.subscriptions[0].pickup, pickup, 'legacy registration must not discard the saved presentation epoch');
  assert.equal(saved.subscriptions[0].id, recipient.id);
  assert.equal(JSON.stringify(saved.queue), queue, 'legacy signup preserves both plan and presentation claim/receipt');
  push.subscribe({ endpoint }, { ownerId: 'another-private-owner' });
  assert.notEqual(push.read().subscriptions[0].id, recipient.id);
  assert.equal(push.read().subscriptions[0].pickup, undefined, 'an account change must not inherit another account\'s epoch');
  assert.equal(JSON.stringify(push.read().queue), queue);
});

for (const state of ['claimed', 'acknowledged']) test(`transport writers cannot erase or rewrite ${state} presentation debt`, t => {
  const { push, plan } = fixture(t);
  push.mutate(data => { data.queue[0].presentations = [{ recipientId: plan.recipients[0].id, epoch: pickup.epoch,
    claimId: 'private-saved-claim', claimedAt: 1, state,
    ...(state === 'acknowledged' ? { receipt: { claimId: 'private-saved-claim', kind: 'observed-present', at: 2 } } : {}) }]; });
  const before = fs.readFileSync(push.file, 'utf8');
  assert.throws(() => push.mutate(data => { delete data.queue[0].presentations; }), /reset or replaced/);
  assert.throws(() => push.mutate(data => {
    const row = data.queue[0].presentations[0];
    if (state === 'claimed') row.claimId = 'replacement-claim';
    else row.receipt.kind = 'display-request-resolved';
  }), /reset or replaced/);
  assert.equal(fs.readFileSync(push.file, 'utf8'), before);
});

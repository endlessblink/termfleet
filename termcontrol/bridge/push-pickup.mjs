import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { PICKUP_VERSION, transportRecipient } from './push-presentation-contract.mjs';

export { PICKUP_VERSION };
const nonempty = value => typeof value === 'string' && value.length > 0;
const fail = (message, code = 409) => { throw Object.assign(Error(message), { code }); };
const receiptKinds = new Set(['display-request-resolved', 'observed-present']);
const attempted = delivery => ['submitting', 'provider-accepted', 'unknown'].includes(delivery?.state);
export const snapshotPushRecipient = sub => ({ ...transportRecipient(sub), ...(sub.pickup ? { pickupEpoch: sub.pickup.epoch } : {}) });

/** Opt-in is prospective: neither a saved plan nor its transport reference changes. */
export function pickupSubscription(previous, version, ownerId) {
  if (version !== undefined && version !== PICKUP_VERSION) fail('Unsupported notification pickup version.', 400);
  if (version !== undefined && !nonempty(ownerId)) fail('Notification pickup requires an authenticated account.', 401);
  return previous?.pickup || (version === PICKUP_VERSION ? { version, epoch: randomUUID() } : null);
}

function subscription(data, ownerId, endpoint) {
  if (!nonempty(ownerId)) fail('Sign in before picking up notifications.', 401);
  const sub = data.subscriptions.find(item => item.endpoint === endpoint && item.ownerId === ownerId);
  if (!sub?.pickup || sub.pickup.version !== PICKUP_VERSION) fail('This notification registration does not support pickup.', 409);
  return sub;
}
const identity = (entry, recipient) => ({ storeId: entry.storeId, noticeId: entry.id, planDigest: entry.digest,
  recipientId: recipient.id, epoch: recipient.pickupEpoch });
const matches = (recipient, sub) => recipient?.pickupEpoch === sub.pickup.epoch && isDeepStrictEqual(transportRecipient(recipient), transportRecipient(sub));
function exact(data, ownerId, input) {
  const sub = subscription(data, ownerId, input.endpoint);
  const entry = data.queue.find(item => item.id === input.noticeId && item.version === 1);
  const recipient = entry?.recipients.find(item => item.id === sub.id);
  if (!entry || !matches(recipient, sub) || data.storeId !== input.storeId
    || !isDeepStrictEqual(identity(entry, recipient), {
      storeId: input.storeId, noticeId: input.noticeId, planDigest: input.planDigest, recipientId: input.recipientId, epoch: input.epoch,
    })) fail('Notification pickup identity changed.');
  return { entry, recipient };
}

/** This is also the recovery readback: uncertain claims remain visible here. */
export function pendingPush(push, ownerId, input) {
  const data = push.read({ allowMissing: false }), sub = subscription(data, ownerId, input.endpoint);
  let start = 0;
  if (input.after) {
    const at = data.queue.findIndex(entry => entry.id === input.after);
    if (at < 0) fail('Notification pickup cursor changed.');
    start = at + 1;
  }
  const items = [];
  let legacyUnknown = 0;
  for (const entry of data.queue.slice(start)) {
    if (entry.version !== 1) continue;
    const recipient = entry.recipients.find(item => item.id === sub.id);
    if (!recipient || !isDeepStrictEqual(transportRecipient(recipient), transportRecipient(sub))) continue;
    const delivery = entry.deliveries.find(row => row.recipientId === sub.id);
    if (!matches(recipient, sub)) { if (attempted(delivery)) legacyUnknown++; continue; }
    const presentation = entry.presentations?.find(row => row.recipientId === sub.id);
    if (presentation?.state === 'acknowledged') continue;
    items.push({ ...identity(entry, recipient), state: presentation ? 'uncertain' : attempted(delivery) ? 'pending' : delivery.state,
      ...(presentation ? { claimId: presentation.claimId } : {}) });
  }
  const page = items.slice(0, 50);
  return { version: PICKUP_VERSION, items: page, next: items.length > page.length ? page.at(-1).noticeId : null, legacyUnknown };
}

function displayHold(push, entry, recipient) {
  if (push.automatic?.paused || push.automatic?.draining) return 'notifications paused';
  const delivery = entry.deliveries.find(row => row.recipientId === recipient.id);
  if (!attempted(delivery)) return 'notification transport has not been submitted';
  let policy;
  try { policy = push.policy(entry); } catch { return 'publication readback unavailable'; }
  return policy?.hold || policy?.suppress || (!entry.force && push.now() - push.lastSeenVisible < 60000 ? 'app open' : null);
}

/** One durable grant per immutable recipient/notice. Time never creates another. */
export function claimPush(push, ownerId, input) {
  return push.mutate(data => {
    const { entry, recipient } = exact(data, ownerId, input);
    const previous = entry.presentations?.find(row => row.recipientId === recipient.id);
    if (previous) return { state: previous.state === 'claimed' ? 'uncertain' : 'acknowledged', claimId: previous.claimId };
    const held = displayHold(push, entry, recipient);
    if (held) return { state: 'held', reason: held };
    const presentation = { recipientId: recipient.id, epoch: recipient.pickupEpoch, claimId: randomUUID(), claimedAt: push.now(), state: 'claimed' };
    (entry.presentations ||= []).push(presentation);
    return { state: 'granted', ...identity(entry, recipient), claimId: presentation.claimId,
      note: { title: entry.title, body: entry.body, url: entry.url, ...(entry.kind ? { kind: entry.kind } : {}) } };
  }, { allowMissing: false });
}

/** An authenticated browser observation is not an OS-display or human-read proof. */
export function receiptPush(push, ownerId, input) {
  if (!receiptKinds.has(input.kind)) fail('Unknown notification presentation observation.', 400);
  return push.mutate(data => {
    const { entry, recipient } = exact(data, ownerId, input);
    const row = entry.presentations?.find(item => item.recipientId === recipient.id);
    if (!row || row.claimId !== input.claimId) fail('Notification presentation claim changed.');
    if (!row.receipt) {
      row.receipt = { claimId: row.claimId, kind: input.kind, at: push.now() };
      row.state = 'acknowledged';
    }
    return { state: 'acknowledged', ...identity(entry, recipient), receipt: structuredClone(row.receipt) };
  }, { allowMissing: false });
}

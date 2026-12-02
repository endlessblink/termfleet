import { isDeepStrictEqual } from 'node:util';

export const PICKUP_VERSION = 1;
const nonempty = value => typeof value === 'string' && value.length > 0;
const fail = message => { throw Object.assign(Error(message), { code: 409 }); };
const receiptKinds = new Set(['display-request-resolved', 'observed-present']);
export const transportRecipient = ({ id, endpoint, ownerId }) => ({ id, endpoint, ownerId });

// Older transport writers must preserve optional presentation identity even when
// they do not offer the newer pickup protocol or create presentation epochs.
export function validatePickupStore(data) {
  for (const sub of data.subscriptions) if (sub.pickup && (sub.pickup.version !== PICKUP_VERSION
    || !nonempty(sub.pickup.epoch) || !nonempty(sub.id) || !nonempty(sub.ownerId))) fail('Notification pickup registration is invalid.');
  for (const entry of data.queue) if (entry.version === 1) {
    for (const recipient of entry.recipients) if (Object.hasOwn(recipient, 'pickupEpoch') && !nonempty(recipient.pickupEpoch)) fail('Notification pickup epoch is invalid.');
    if (entry.presentations === undefined) continue;
    if (!Array.isArray(entry.presentations) || new Set(entry.presentations.map(row => row.recipientId)).size !== entry.presentations.length) fail('Notification presentation storage is invalid.');
    for (const row of entry.presentations) {
      const recipient = entry.recipients.find(item => item.id === row.recipientId);
      if (!recipient?.pickupEpoch || recipient.pickupEpoch !== row.epoch || !nonempty(row.claimId)
        || !Number.isSafeInteger(row.claimedAt) || !['claimed', 'acknowledged'].includes(row.state)
        || row.state === 'claimed' && row.receipt !== undefined
        || row.state === 'acknowledged' && (!receiptKinds.has(row.receipt?.kind) || row.receipt.claimId !== row.claimId
          || !Number.isSafeInteger(row.receipt.at))) fail('Notification presentation identity is invalid.');
    }
  }
}

export function validatePickupMutation(before, next) {
  for (const sub of before.subscriptions) if (sub.pickup) {
    const current = next.subscriptions.find(item => item.id === sub.id);
    if (current && (!isDeepStrictEqual(transportRecipient(current), transportRecipient(sub))
      || !isDeepStrictEqual(current.pickup, sub.pickup))) fail('Notification pickup registration cannot be rebound.');
  }
  for (const previous of before.queue) for (const row of previous.presentations || []) {
    const current = next.queue.find(entry => entry.id === previous.id)?.presentations?.find(item => item.recipientId === row.recipientId);
    if (!current || current.claimId !== row.claimId || current.epoch !== row.epoch || current.claimedAt !== row.claimedAt
      || row.state === 'acknowledged' && !isDeepStrictEqual(current, row)) fail('Notification presentation debt cannot be reset or replaced.');
  }
}

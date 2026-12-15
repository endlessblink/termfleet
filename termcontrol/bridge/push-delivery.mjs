import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { snapshotPushRecipient } from './push-pickup.mjs';
import { transportRecipient, validatePickupStore, validatePickupMutation } from './push-presentation-contract.mjs';
import { phoneWords, PHONE_KINDS } from './phone-words.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const states = new Set(['not-submitted', 'submitting', 'provider-accepted', 'revoked', 'suppressed', 'unknown']);
const planBody = plan => ({ version: plan.version, storeId: plan.storeId, id: plan.id, source: plan.source,
  title: plan.title, body: plan.body, url: plan.url, force: plan.force, at: plan.at, recipients: plan.recipients,
  // kind (design ג, Dec 2026) is optional, so plans saved before it keep their exact identity.
  ...(plan.kind === undefined ? {} : { kind: plan.kind }) });
const validEndpoint = value => { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; } };
export { validEndpoint };
/** What the phone sees for a note (design ג): plain Hebrew words and a kind. Plans are prepared from this. */
export function phoneNote(note = {}) {
  const worded = phoneWords(note) || { kind: 'info', title: String(note.title || ''), body: String(note.body || '') };
  return { kind: worded.kind, title: worded.title.slice(0, 80), body: worded.body.slice(0, 240) };
}

export function validatePushPlan(plan) {
  if (!plan || plan.version !== 1 || typeof plan.storeId !== 'string' || !plan.storeId
    || typeof plan.source?.key !== 'string' || !plan.source.key
    || plan.id !== digest(['push-v1', plan.storeId, plan.source.key])
    || typeof plan.title !== 'string' || plan.title.length > 80 || typeof plan.body !== 'string' || plan.body.length > 240
    || typeof plan.url !== 'string' || typeof plan.force !== 'boolean' || !Number.isSafeInteger(plan.at)
    || plan.kind !== undefined && !PHONE_KINDS.has(plan.kind)
    || !Array.isArray(plan.recipients) || new Set(plan.recipients.map(recipient => recipient.id)).size !== plan.recipients.length
    || plan.recipients.some(recipient => typeof recipient.id !== 'string' || !recipient.id || !validEndpoint(recipient.endpoint)
      || !(recipient.ownerId === null || typeof recipient.ownerId === 'string' && recipient.ownerId))
    || plan.digest !== digest(planBody(plan))) throw Error('Notification plan identity is invalid.');
  return plan;
}

/** Missing/corrupt storage is never evidence that a saved plan was not sent. */
export function readPushStore(file, { allowMissing = false } = {}) {
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (allowMissing && error.code === 'ENOENT') return { subscriptions: [], queue: [] }; throw error; }
  return validatePushStore(data);
}

export function validatePushStore(data) {
  if (!data || !Array.isArray(data.subscriptions) || !Array.isArray(data.queue)
    || new Set(data.queue.map(entry => entry.id)).size !== data.queue.length
    || data.subscriptions.some(sub => !sub || !validEndpoint(sub.endpoint))
    || new Set(data.subscriptions.map(sub => sub.endpoint)).size !== data.subscriptions.length
    || new Set(data.subscriptions.filter(sub => sub.id).map(sub => sub.id)).size !== data.subscriptions.filter(sub => sub.id).length)
    throw Error('Notification storage is invalid.');
  for (const entry of data.queue) if (entry.version === 1) {
    validatePushPlan(entry);
    if (entry.storeId !== data.storeId || !Array.isArray(entry.deliveries) || entry.deliveries.length !== entry.recipients.length
      || new Set(entry.deliveries.map(row => row.recipientId)).size !== entry.deliveries.length
      || entry.deliveries.some(row => !states.has(row.state) || !entry.recipients.some(recipient => recipient.id === row.recipientId)
        || row.state === 'not-submitted' && row.attemptId
        || ['submitting', 'provider-accepted', 'unknown'].includes(row.state) && (typeof row.attemptId !== 'string' || !row.attemptId)
        || row.state === 'provider-accepted' && !(row.status >= 200 && row.status < 300)))
      throw Error('Notification delivery record is invalid.');
  }
  validatePickupStore(data);
  return data;
}

/** Every writer preserves accepted plans and can only advance an attempt. */
export function validatePushMutation(before, next) {
  validatePushStore(next);
  validatePickupMutation(before, next);
  if (before.storeId && before.storeId !== next.storeId) throw Error('Notification store identity cannot be replaced.');
  for (const previous of before.queue) {
    const entry = next.queue.find(row => row.id === previous.id);
    if (!entry) throw Error('Notification acceptance receipts cannot be deleted.');
    if (previous.version !== 1) {
      if (!isDeepStrictEqual(previous, entry)) throw Error('Legacy notification identity cannot be rewritten.');
      continue;
    }
    if (!isDeepStrictEqual(planBody(previous), planBody(entry))) throw Error('Notification plans are immutable.');
    for (const old of previous.deliveries) {
      const current = entry.deliveries.find(row => row.recipientId === old.recipientId);
      const allowed = { 'not-submitted': ['not-submitted', 'submitting', 'revoked', 'suppressed'], submitting: ['submitting', 'unknown', 'provider-accepted', 'revoked'],
        unknown: ['unknown', 'provider-accepted', 'revoked'], 'provider-accepted': ['provider-accepted'], revoked: ['revoked'], suppressed: ['suppressed'] };
      if (!allowed[old.state].includes(current.state) || old.attemptId && old.attemptId !== current.attemptId
        || ['provider-accepted', 'revoked', 'suppressed'].includes(old.state) && !isDeepStrictEqual(old, current))
        throw Error('Notification attempts cannot be rolled back or replaced.');
    }
  }
}

export function preparePush(push, note, source = { key: `notice:${randomUUID()}` }) {
  return push.mutate(data => {
    data.storeId ||= randomUUID();
    for (const sub of data.subscriptions) {
      if (!validEndpoint(sub.endpoint)) throw Error('Notification recipient is invalid.');
      sub.id ||= randomUUID();
      // Old endpoints have transport identity only; never invent their human owner.
      if (!Object.hasOwn(sub, 'ownerId')) sub.ownerId = null;
    }
    // The phone only ever sees plain Hebrew (phone-words.mjs). Housekeeping never gets this far (Push.notify).
    const worded = phoneNote(note);
    const plan = { version: 1, storeId: data.storeId, id: digest(['push-v1', data.storeId, source.key]), source: structuredClone(source),
      title: worded.title.slice(0, 80), body: worded.body.slice(0, 240), url: String(note.url || '/'),
      force: note.force === true, at: push.now(), recipients: data.subscriptions.map(snapshotPushRecipient), kind: worded.kind };
    plan.digest = digest(planBody(plan));
    return validatePushPlan(plan);
  });
}

const acceptedReceipt = plan => ({ version: 1, kind: 'push-queue-acceptance', storeId: plan.storeId, noticeId: plan.id,
  planDigest: plan.digest, recipients: plan.recipients.length, queued: true });
function exactEntry(data, plan) {
  validatePushPlan(plan);
  if (data.storeId !== plan.storeId) throw Error('Notification store identity changed.');
  const entry = data.queue.find(row => row.id === plan.id);
  if (entry && !isDeepStrictEqual(planBody(entry), planBody(plan))) throw Error('Notification publication identity changed.');
  return entry;
}
export function pushReceipt(push, plan) {
  const entry = exactEntry(push.read({ allowMissing: false }), plan);
  return entry ? acceptedReceipt(plan) : null;
}
export function enqueuePush(push, plan) {
  push.mutate(data => {
    if (!exactEntry(data, plan)) data.queue.push({ ...structuredClone(plan), deliveries: plan.recipients.map(recipient => ({ recipientId: recipient.id, state: 'not-submitted' })) });
  }, { allowMissing: false });
  const receipt = pushReceipt(push, plan);
  if (!receipt) throw Error('Notification acceptance could not be confirmed.');
  return receipt;
}

const referenceFor = (entry, recipient) => ({ transport: 'web-push-v1', source_id: `push:${entry.id}`, pane_id: `subscription:${recipient.id}`,
  store_id: entry.storeId, plan_digest: entry.digest, recipient_digest: digest(recipient) });
const providerReceipt = (entry, recipient, delivery) => `push-provider-accepted:${digest([referenceFor(entry, recipient), delivery.attemptId, delivery.status])}`;

/** Automatic drain recovery reads the exact queue; it never submits a notification. */
export function resolvePushDelivery(operation, file) {
  try {
    const reference = operation?.reference, data = readPushStore(file);
    const entry = data.queue.find(row => `push:${row.id}` === reference?.source_id);
    if (!entry || entry.version !== 1) return null;
    const recipient = entry.recipients.find(row => `subscription:${row.id}` === reference.pane_id);
    if (!recipient || !isDeepStrictEqual(referenceFor(entry, recipient), reference)) return null;
    const delivery = entry.deliveries.find(row => row.recipientId === recipient.id);
    if (delivery.state === 'not-submitted' || ['suppressed', 'revoked'].includes(delivery.state) && !delivery.attemptId) return false;
    if (delivery.state === 'provider-accepted') return providerReceipt(entry, recipient, delivery);
  } catch { /* Missing identity or storage is unknown, never a permission to resend. */ }
  return null;
}

function changeDelivery(push, plan, recipient, change) {
  return push.mutate(data => {
    const entry = exactEntry(data, plan);
    if (!entry) throw Error('Accepted notification is missing.');
    const delivery = entry.deliveries.find(row => row.recipientId === recipient.id);
    return change(data, entry, delivery);
  }, { allowMissing: false });
}

async function submitRecipient(push, plan, recipient) {
  if (push.automatic?.paused || push.automatic?.draining) return { notSent: true, paused: true };
  let policy;
  try { policy = push.policy(plan); }
  catch { return { notSent: true, reason: 'publication readback unavailable' }; }
  if (policy?.hold) return { notSent: true, reason: policy.hold };
  const attemptId = randomUUID();
  const claimed = changeDelivery(push, plan, recipient, (data, _entry, delivery) => {
    if (delivery.state !== 'not-submitted') return false;
    const current = data.subscriptions.find(sub => sub.id === recipient.id);
    if (!current || !isDeepStrictEqual(transportRecipient(current), transportRecipient(recipient))) {
      delivery.state = 'revoked'; delivery.reason = 'recipient changed'; return false;
    }
    if (policy?.suppress || !plan.force && push.now() - push.lastSeenVisible < 60000) {
      delivery.state = 'suppressed'; delivery.reason = policy?.suppress || 'app open'; return false;
    }
    delivery.state = 'submitting'; delivery.attemptId = attemptId; delivery.startedAt = push.now();
    return true;
  });
  if (!claimed) return { notSent: true };
  // The lock's durable readback precedes any external call. No state rolls back
  // to not-submitted, even when the process or its response disappears here.
  let response;
  try {
    const { jwt, publicKey } = push.token(recipient.endpoint);
    response = await push.fetch(recipient.endpoint, { method: 'POST', headers: { TTL: '3600', Urgency: 'normal',
      Authorization: `vapid t=${jwt}, k=${publicKey}`, 'Content-Length': '0' }, signal: AbortSignal.timeout(10000) });
  } catch { /* The response cannot prove whether the push service accepted it. */ }
  return changeDelivery(push, plan, recipient, (data, entry, delivery) => {
    if (delivery.attemptId !== attemptId || !['submitting', 'unknown'].includes(delivery.state)) throw Error('Notification attempt identity changed.');
    delivery.status = Number(response?.status) || null; delivery.finishedAt = push.now();
    if (response?.ok) {
      delivery.state = 'provider-accepted';
      return { received: true, receipt: providerReceipt(entry, recipient, delivery), sent: 1 };
    }
    if ([404, 410].includes(response?.status)) {
      delivery.state = 'revoked';
      data.subscriptions = data.subscriptions.filter(sub => !(sub.id === recipient.id && sub.endpoint === recipient.endpoint && sub.ownerId === recipient.ownerId));
      return { notSent: true, sent: 0 };
    }
    delivery.state = 'unknown';
    return { uncertain: true, sent: 0 };
  });
}

export async function dispatchPush(push, { id = null } = {}) {
  let sent = 0;
  for (const plan of push.read().queue) {
    if (plan.version !== 1 || id && id !== plan.id) continue;
    for (const recipient of plan.recipients) {
      if (push.automatic?.paused || push.automatic?.draining) return { queued: true, sent, paused: true };
      const latest = exactEntry(push.read({ allowMissing: false }), plan);
      if (latest?.deliveries.find(row => row.recipientId === recipient.id)?.state !== 'not-submitted') continue;
      const action = () => submitRecipient(push, plan, recipient);
      const result = await (push.automatic ? push.automatic.delivery(referenceFor(plan, recipient), action) : action());
      sent += result?.sent || 0;
    }
  }
  return { queued: true, sent };
}

/** The bridge advertises this contract explicitly; partial adapters cannot downgrade. */
export function createPushNotifier(push) {
  const notify = note => {
    const pending = push.notify(note);
    pending.catch(error => console.error('[push]', error.message));
    return pending;
  };
  return Object.assign(notify, { durableVersion: 1,
    prepare: (note, source) => push.prepare(note, source), enqueue: plan => push.enqueueOnce(plan), receipt: plan => push.receipt(plan) });
}

/** Queue acceptance never authorizes a changed, stopped, paused or muted bot. */
export function pushPublicationPolicy(bots, plan) {
  if (!plan.source.botId) return {};
  const bot = bots.read(plan.source.botId);
  if (!bot || bot.generationId !== plan.source.generationId || (bot.coordinationReportStopId ?? null) !== plan.source.stopId)
    return { suppress: 'publication authority changed' };
  if (bot.notify === false) return { suppress: 'notifications muted' };
  if (bots.closing || bot.paused) return { hold: 'bot paused' };
  const rows = bots.strictTaskChat(bot.id);
  const publication = rows.find(row => row.execution?.publicationKey === plan.source.key)?.execution.publication;
  if (!rows.some(row => row.enginePublication === plan.source.key) || !publication?.notice?.plan
    || !isDeepStrictEqual(planBody(publication.notice.plan), planBody(plan))) return { hold: 'publication readback unavailable' };
  return {};
}

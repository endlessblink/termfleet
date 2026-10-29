import { helperEventId } from './helper-completions.mjs';

// Planning decisions only. These helpers neither deliver input nor authorize a
// close, and a completed turn is never evidence that its assignments succeeded.
const LIMIT = 1024;
const terminal = new Set(['ready', 'done', 'answered', 'context', 'dropped']);
const statuses = new Set(['new', 'assigned', 'in_progress', 'partial', 'waiting', ...terminal]);
const fields = ['botId', 'paneId', 'incarnation', 'provider', 'sessionId', 'turnId', 'kind'];
const string = (value, limit = 256) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
const timestamp = value => Number.isSafeInteger(value) && value > 0;
const ownerMessage = value => value === null || string(value);
const completion = value => value && fields.every(key => string(value[key]))
  && /^[a-f0-9]{12}$/.test(value.botId) && value.kind === 'completion'
  && ['codex', 'claude', 'opencode'].includes(value.provider);
const assignment = value => value && string(value.pane) && timestamp(value.at) && string(value.delivery);
const sameAssignment = (a, b) => a.pane === b.pane && a.at === b.at && a.delivery === b.delivery;
const decision = (state, reason) => ({ state, reason });
const unknown = reason => decision('unknown', reason);

function indexItems(items) {
  if (!Array.isArray(items) || items.length > LIMIT) return null;
  const indexed = new Map();
  for (const item of items) {
    if (!item || !/^R-\d+$/.test(item.id) || item.id.length > 128 || indexed.has(item.id) || !string(item.source)) return null;
    indexed.set(item.id, item);
  }
  return indexed;
}

function latestAssignment(item) {
  if (!Array.isArray(item.assigned) || !item.assigned.length || item.assigned.length > LIMIT) return null;
  const latest = item.assigned.at(-1);
  return assignment(latest) ? latest : null;
}

export function captureContinuation(identity, items, ownerMessageId) {
  if (!completion(identity) || !ownerMessage(ownerMessageId)) return null;
  const indexed = indexItems(items);
  if (!indexed) return null;
  const assignments = [];
  for (const item of indexed.values()) {
    if (item.source !== `bot:${identity.botId}`) continue;
    // A genuinely unassigned item is not this helper's obligation. Malformed
    // assignment metadata must not silently disappear from its captured work.
    if (Array.isArray(item.assigned) && !item.assigned.length) continue;
    const latest = latestAssignment(item);
    if (!latest) return null;
    if (latest.pane !== identity.paneId) continue;
    assignments.push({ id: item.id, assignment: { pane: latest.pane, at: latest.at, delivery: latest.delivery } });
  }
  if (!assignments.length) return null;
  assignments.sort((a, b) => a.id.localeCompare(b.id));
  return { version: 1, identityKey: helperEventId(identity), identity: Object.fromEntries(fields.map(key => [key, identity[key]])),
    assignments, ownerMessageId, attempts: 0, state: 'pending' };
}

function currentEvidence(item, assignedAt) {
  if (!timestamp(item.statusAt) || item.statusAt < assignedAt) return false;
  if (item.status === 'answered' && string(item.note, 16_384)
    && item.note.trim().length >= 12
    && !/^(?:see (?:above|earlier|my reply|the reply)|already answered|answered above|in my reply|covered above|discussed above|addressed)[.!]?$/i.test(item.note.trim())) return true;
  return Array.isArray(item.evidence) && item.evidence.length <= LIMIT && item.evidence.some(e => e
    && e.at === item.statusAt && string(e.what, 16_384) && e.what.trim().length >= 12
    && !/^(?:done|works|working|fixed|ok|tested|verified|checked|see above|as discussed|all good)[.!]?$/i.test(e.what.trim()));
}

export function evaluateContinuation(captured, { identity, items, ownerMessageId, pendingQuestionIds, activeTurn } = {}) {
  if (!captured || captured.version !== 1 || !completion(identity) || !completion(captured.identity)
    || captured.identityKey !== helperEventId(identity) || fields.some(key => captured.identity[key] !== identity[key])) return unknown('Exact completion identity is unavailable or changed.');
  if (!Number.isSafeInteger(captured.attempts) || captured.attempts < 0 || captured.attempts > 1) return unknown('The durable review budget is unavailable.');
  if (!ownerMessage(captured.ownerMessageId) || !ownerMessage(ownerMessageId)) return unknown('Owner message identity is unavailable.');
  if (!Array.isArray(captured.assignments) || !captured.assignments.length || captured.assignments.length > LIMIT) return unknown('Captured assignments are unavailable.');
  const capturedIds = new Set();
  for (const entry of captured.assignments) {
    if (!entry || !/^R-\d+$/.test(entry.id) || entry.id.length > 128 || capturedIds.has(entry.id)
      || !assignment(entry.assignment) || entry.assignment.pane !== identity.paneId) return unknown('Captured assignment identity is malformed.');
    capturedIds.add(entry.id);
  }
  const indexed = indexItems(items);
  if (!indexed) return unknown('Current ledger is unavailable or ambiguous.');
  if (!Array.isArray(pendingQuestionIds) || pendingQuestionIds.length > LIMIT
    || pendingQuestionIds.some(id => !string(id)) || new Set(pendingQuestionIds).size !== pendingQuestionIds.length) return unknown('Pending question observation is unavailable.');
  if (activeTurn !== null && !string(activeTurn)) return unknown('Current turn observation is unavailable.');
  if (captured.ownerMessageId !== ownerMessageId) return decision('superseded', 'A newer owner message superseded this review.');
  const assigned = [];
  for (const entry of captured.assignments) {
    const item = indexed.get(entry.id);
    if (!item || item.source !== `bot:${identity.botId}`) return unknown('Captured work is absent from its owning ledger.');
    const latest = latestAssignment(item);
    if (!latest) return unknown('Current assignment metadata is unavailable.');
    if (!sameAssignment(entry.assignment, latest)) return decision('reassigned', 'The assignment changed after this completion.');
    if (!statuses.has(item.status) || !Array.isArray(item.open) || item.open.length > LIMIT
      || item.open.some(part => !string(part, 16_384))) return unknown('Current work disposition is malformed.');
    assigned.push(item);
  }
  if (pendingQuestionIds.length) return decision('blocked', 'An observed question is awaiting an answer.');
  if (assigned.some(item => item.status === 'waiting')) return unknown('Declared waiting work lacks an observed blocker authority.');
  if (activeTurn !== null) return activeTurn !== identity.turnId
    ? decision('continuing', 'A newer turn is continuing this conversation.')
    : unknown('The completed turn is still reported active.');
  // New assignments are not silently covered by an older completion snapshot.
  let additionalWork = false;
  for (const item of indexed.values()) {
    if (item.source !== `bot:${identity.botId}` || capturedIds.has(item.id)) continue;
    if (Array.isArray(item.assigned) && !item.assigned.length) continue;
    const latest = latestAssignment(item);
    if (!latest) return unknown('Additional assignment metadata is unavailable.');
    if (latest.pane === identity.paneId && (!statuses.has(item.status) || !Array.isArray(item.open)
      || item.open.length > LIMIT || item.open.some(part => !string(part, 16_384)))) return unknown('Additional work disposition is malformed.');
    if (latest.pane === identity.paneId && item.status === 'waiting') return unknown('Additional waiting work lacks an observed blocker authority.');
    if (latest.pane === identity.paneId) additionalWork = true;
  }
  if (additionalWork) return decision('owed', 'Additional work was assigned after this review was captured.');
  if (assigned.some(item => item.open.length || !terminal.has(item.status))) return decision('owed', 'Assigned work remains unfinished without an observed blocker.');
  for (const item of assigned) {
    const at = latestAssignment(item).at;
    if (['context', 'dropped'].includes(item.status)) {
      if (!timestamp(item.statusAt) || item.statusAt < at || !string(item.note, 16_384) || item.note.trim().length < 4) return unknown('The terminal disposition lacks a current explicit reason.');
    } else if (!currentEvidence(item, at)) return unknown('The terminal disposition lacks current ledger evidence.');
  }
  return decision('resolved', 'Every captured assignment has a current evidenced terminal disposition.');
}

export function quietDiagnosticReply({ diagnosticOnly, ownerChanged, hasQuestion, hasMedia, error, stopped, text } = {}) {
  if (diagnosticOnly !== true || ownerChanged !== false || hasQuestion !== false || hasMedia !== false
    || error !== false || stopped !== false || typeof text !== 'string' || text.length > 256) return false;
  const reply = text.trim();
  return reply === '' || reply === 'NOTHING_NEW' || /^(?:nothing new|no update|no change|no changes)[.!]?$/i.test(reply);
}

import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pendingChatQuestions } from './question-state.mjs';
import { steerDir, nextTurnText } from './side-reply.mjs';
import { loadStrictRequirementsLedger } from './bot-requirements-command.mjs';
import { questionTaskOrigins } from '../../scripts/lib/question-task-binding.mjs';

const providers = ['claude', 'codex'];
const digest = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const providerSnapshot = bot => ({ configuredProvider: bot.provider, activeProvider: bot.active, fallback: bot.fallback });
const lifetime = 24 * 60 * 60 * 1000;

/** The existing standalone owner intake gate; a queued entry replaces only the empty-queue requirement. */
export function ownerRequestReady(bots, id, bot, { owner, coordination, scopeIntent, pictures, attached, queued = false }) {
  return owner && !coordination && scopeIntent === null && !pictures.length && !attached.length
    && providers.includes(bot.provider) && bot.active === 'codex'
    && (bot.fallback === null || providers.includes(bot.fallback) && bot.fallback !== bot.provider)
    && !bots.closing && !bots.running.has(id) && !bots.verifyingProviders?.has(id)
    && !bot.inflight && !bot.blocked && !bot.retry && !bot.providerSwitch && !bot.failedProviderSwitch
    && (queued || !bots.queues.get(id)?.length) && !bots.sides.get(id)?.busy
    && !bots.sides.get(id)?.pending?.length && !bots.sides.get(id)?.inflight?.length && !bots.echoes.get(id)?.size
    && (!fs.existsSync(steerDir(bots.folder(id))) || !fs.readdirSync(steerDir(bots.folder(id))).length)
    && !pendingChatQuestions(bots.strictTaskChat(id)).length && (!queued || bot.paused !== true);
}

/** One exact host claim, durably read back before any caller can use it. */
export function acceptOwnerRequest(bots, id, bot, msg, requestIds, { entryId = null, entryIds = null, intentDigest = null, expiresAt = bots.now() + lifetime } = {}) {
  const claim = { version: 1, claimId: randomUUID(), messageId: msg.id, generationId: bot.generationId,
    requestIds: [...requestIds], state: 'accepted', taskAssignmentVersion: 1,
    ...(entryId ? { queuedOwner: { entryId, entryIds, intentDigest } } : {}),
    helperReturn: { version: 1, state: 'granted', originMessageId: msg.id, generationId: bot.generationId,
      provider: 'codex', providerSnapshot: providerSnapshot(bot), sessionId: bot.sessions?.codex ?? null, expiresAt } };
  if (!bots.ownerReturnScope(id, claim)) return { accepted: false };
  bots.chat(id).sync();
  bot.ownerTaskReturn = claim; bots.writeHelperState(bot);
  return isDeepStrictEqual(bots.read(id)?.ownerTaskReturn, claim) ? { accepted: true, claim }
    : { accepted: false, held: true };
}

/** Saved intent is not a grant. No current caller or older task capability is copied. */
export function queuedOwnerIntent(bots, id, msg, items, words) {
  const bot = bots.read(id);
  return { version: 1, core: { botId: id, messageId: msg.id, messageDigest: digest(msg), wordsDigest: digest(words),
    requestIds: items.map(item => item.id), generationId: bot.generationId,
    providerSnapshot: providerSnapshot(bot), stopId: bot.coordinationReportStopId ?? null, expiresAt: bots.now() + lifetime } };
}

/** Existing later-turn queue, with an optional prospective intent from this fresh owner intake. */
export function queueForLater(bots, id, entry, reply, ownerIntent = null) {
  const texts = nextTurnText([{ ...entry, reply }]);
  try {
    if (!bots.read(id)) throw Error('bot removed');
    for (const text of texts) if (!(ownerIntent ? bots.queues.entries(id).some(row => row.of === entry.msgId && row.words === text)
      : bots.queues.get(id).includes(text))) bots.queues.add(id, text, {
      of: entry.msgId || null,
      ...(ownerIntent ? { ownerAdmission: queuedOwnerIntent(bots, id, ownerIntent.msg, ownerIntent.items, text) } : {}),
    });
  } catch { return { state: 'failed', reason: 'queue_write_failed', message_id: entry.msgId }; }
  return { state: 'queued', message_id: entry.msgId, request_ids: entry.items || [] };
}

function exactIntent(bots, id, entry) {
  const bot = bots.read(id), core = entry?.ownerAdmission?.core;
  if (!bot || entry?.ownerAdmission?.version !== 1 || !core || core.botId !== id || core.messageId !== entry.of
    || entry.eventId || entry.cause?.kind !== 'message' || entry.cause.of !== entry.of
    || !['open', 'taken', 'running'].includes(entry.state) || digest(entry.words) !== core.wordsDigest
    || core.generationId !== bot.generationId || core.stopId !== (bot.coordinationReportStopId ?? null)
    || !isDeepStrictEqual(core.providerSnapshot, providerSnapshot(bot))
    || !Number.isSafeInteger(core.expiresAt) || core.expiresAt <= bots.now()) return null;
  const canonical = bots.strictTaskChat(id), waiting = canonical.filter(row => row.id === entry.id);
  if (waiting.length !== 1 || !isDeepStrictEqual(waiting[0], entry)) return null;
  const rows = canonical.filter(row => row.id === core.messageId), msg = rows[0];
  if (rows.length !== 1 || msg.role !== 'operator' || msg.origin !== 'owner' || msg.from || msg.deleted
    || msg.scopeRequested || msg.answerTo || msg.replyTo || msg.listTo || msg.attachments?.length
    || digest(msg) !== core.messageDigest || bots.retracted.has(msg.id)) return null;
  const candidate = { messageId: msg.id, generationId: core.generationId, requestIds: core.requestIds,
    helperReturn: { provider: 'codex', providerSnapshot: core.providerSnapshot, sessionId: bot.sessions?.codex ?? null } };
  if (!bots.ownerReturnScope(id, candidate)) return null; // strict signature, ledger, latest-owner and provider checks
  return { bot, core, msg, intentDigest: digest(core) };
}

function hold(bots, id, entry, reason) {
  try {
    const current = bots.strictTaskChat(id).find(row => row.id === entry.id && row.entry === 'waiting' && row.state === 'open');
    if (current && (current.ownerAdmission?.hold || current.ownerAdmissionHold) !== reason) bots.queues.change(id, current, current.state,
      current.ownerAdmission ? { ownerAdmission: { ...current.ownerAdmission, hold: reason } } : { ownerAdmissionHold: reason });
  } catch { /* The existing waiting entry remains the debt when even its annotation cannot be saved. */ }
  return { texts: [], entryId: null };
}

function missingOwnerIntent(bots, id, row) {
  const bot = bots.read(id);
  if (bot?.active !== 'codex' || row.ownerAdmission || row.eventId || row.correctionOf
    || !row.of || row.cause?.kind !== 'message' || row.cause.of !== row.of) return false;
  try {
    const sources = bots.strictTaskChat(id).filter(source => source.id === row.of), source = sources[0];
    if (sources.length !== 1 || source.role !== 'operator' || source.from || source.deleted) return true;
    // Explicit answers/replies keep their existing ordinary-delivery fallback;
    // an invalid workflow transfer must not swallow the genuine answer.
    if (source.answerTo || source.replyTo || source.listTo) return false;
    const claim = bot.ownerTaskReturn;
    if (claim?.state === 'accepted' && claim.generationId === bot.generationId && claim.helperReturn?.state === 'granted'
      && [claim.messageId, ...(questionTaskOrigins(claim) || []).map(origin => origin.messageId)].includes(row.of)
      && bots.ownerReturnScope(id, claim)) return false;
    // A proven conversational message needs no task grant. Missing/corrupt
    // history is not evidence that a saved legacy task had no requirements.
    const handed = bots.handed.get(row.of);
    if (handed?.bot === id && Array.isArray(handed.items) && !handed.items.length) return false;
    const { items } = loadStrictRequirementsLedger(bots.reqDir());
    return [...items.values()].some(item => item.source === `bot:${id}` && item.msgId === row.of);
  } catch { return true; }
}

const sameOwnerRow = (row, entry, core) => row.of === core.messageId && row.cause?.kind === 'message'
  && row.cause.of === core.messageId && digest(row.words) === core.wordsDigest
  && !row.eventId && !row.correctionOf && (row.id === entry.id || !row.ownerAdmission);

/** Select one standalone owner entry, never combine helper/foreign text into its grant. */
export function admitQueuedOwner(bots, id, texts) {
  const waiting = bots.queues.entries(id).filter(row => texts.includes(row.words)), held = new Set();
  for (const row of waiting) if (!waiting.some(leader => leader.ownerAdmission && leader.of === row.of && leader.words === row.words)
    && missingOwnerIntent(bots, id, row)) {
    hold(bots, id, row, 'The saved owner request has no confirmed execution admission; its original authority needs review.'); held.add(row.words);
  }
  const entries = waiting.filter(row => row.ownerAdmission && !held.has(row.words));
  if (!entries.length) return { texts: texts.filter(text => !held.has(text)), entryId: null };
  for (const entry of entries) {
    const admitted = admitEntry(bots, id, entry);
    if (admitted.entryId) return admitted;
  }
  return { texts: [], entryId: null };
}

function admitEntry(bots, id, entry) {
  try {
    const exact = exactIntent(bots, id, entry);
    if (!exact) return hold(bots, id, entry, 'Queued owner identity changed; the saved request needs review.');
    const { bot, core, msg, intentDigest } = exact;
    // The queue API takes by text. Every matching row must name this same owner;
    // exact duplicate rows join one attempt, while foreign lookalikes hold it.
    const sameText = bots.queues.entries(id).filter(row => row.words === entry.words);
    if (sameText.some(row => !sameOwnerRow(row, entry, core)))
      return hold(bots, id, entry, 'The queued owner payload has a conflicting waiting source.');
    if (!ownerRequestReady(bots, id, bot, { owner: true, coordination: false, scopeIntent: null, pictures: [], attached: [], queued: true }))
      return hold(bots, id, entry, 'Queued owner request is waiting for the current blocker to clear.');
    let claim = bot.ownerTaskReturn;
    if (claim?.messageId === msg.id) {
      if (claim.state !== 'accepted' || claim.helperReturn?.state !== 'granted'
        || claim.queuedOwner?.entryId !== entry.id || claim.queuedOwner.intentDigest !== intentDigest
        || !isDeepStrictEqual(claim.queuedOwner.entryIds, sameText.map(row => row.id))
        || !isDeepStrictEqual(claim.requestIds, core.requestIds) || !bots.ownerReturnScope(id, claim))
        return hold(bots, id, entry, 'The saved owner attempt cannot be renewed or repeated.');
    } else {
      if (entry.ownerAdmission.claimId) return hold(bots, id, entry, 'The saved owner attempt identity changed.');
      const accepted = acceptOwnerRequest(bots, id, bot, msg, core.requestIds, { entryId: entry.id, entryIds: sameText.map(row => row.id), intentDigest, expiresAt: core.expiresAt });
      if (!accepted.accepted) return hold(bots, id, entry, 'The queued owner receipt is unconfirmed.');
      claim = accepted.claim;
    }
    const ownerAdmission = { version: 1, core, claimId: claim.claimId };
    bots.queues.change(id, entry, 'open', { ownerAdmission }); bots.chat(id).sync();
    const saved = bots.strictTaskChat(id).filter(row => row.id === entry.id);
    if (saved.length !== 1 || !isDeepStrictEqual(saved[0].ownerAdmission, ownerAdmission))
      return hold(bots, id, entry, 'The queued owner receipt readback is unconfirmed.');
    bots.handed.set(msg.id, { bot: id, brain: entry.words, items: [...core.requestIds] });
    return { texts: sameText.map(row => row.words), entryId: entry.id, entryIds: sameText.map(row => row.id) };
  } catch { return hold(bots, id, entry, 'Queued owner admission is unavailable; the request remains saved.'); }
}

/** Return only the original still-live rows; cancelled rows never become replacement requests. */
export function retainQueuedOwner(bots, id, entryIds, entryId = null) {
  for (const row of bots.strictTaskChat(id).filter(row => entryIds.includes(row.id) && bots.queues.mine.has(row.id)
    && row.entry === 'waiting' && ['taken', 'running'].includes(row.state))) {
    bots.queues.change(id, row, 'open'); bots.queues.mine.delete(row.id);
  }
  const bot = bots.read(id);
  if (entryId && bot?.inflight?.ownerQueueEntryId === entryId && !bot.inflight.issuingTurnId) {
    delete bot.inflight;
    if (bots.write(bot, { durable: true }) !== true || bots.read(id)?.inflight?.ownerQueueEntryId === entryId)
      throw Error('The undispatched owner hold could not be confirmed.');
  }
}

/** The issued fence is durable before a caller or provider can see this turn. */
export function persistQueuedOwnerDispatch(bots, bot) {
  try {
    if (bots.write(bot, { durable: true }) !== true) return false;
    const saved = bots.read(bot.id);
    return isDeepStrictEqual(saved?.ownerTaskReturn, bot.ownerTaskReturn) && isDeepStrictEqual(saved?.inflight, bot.inflight);
  } catch { return false; }
}

/** Only the durable pre-issuing fence can return to the original waiting rows. */
export function recoverQueuedOwner(bots, id) {
  const bot = bots.read(id), entryId = bot?.inflight?.ownerQueueEntryId;
  if (!entryId) return null;
  const held = { resumed: false };
  try {
    const claim = bot.ownerTaskReturn;
    if (bot.inflight.issuingTurnId || claim?.state !== 'accepted' || claim.helperReturn?.state !== 'granted'
      || claim.helperReturn.issuingTurnId || claim.queuedOwner?.entryId !== entryId) return held;
    const canonical = bots.strictTaskChat(id), leaders = canonical.filter(row => row.id === entryId);
    if (leaders.length !== 1) return held;
    const leader = leaders[0], exact = exactIntent(bots, id, leader), ids = claim.queuedOwner.entryIds;
    if (!exact || leader.ownerAdmission.claimId !== claim.claimId || claim.queuedOwner.intentDigest !== exact.intentDigest
      || !Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || !ids.includes(entryId)
      || !isDeepStrictEqual(claim.requestIds, exact.core.requestIds) || !bots.ownerReturnScope(id, claim)
      || ids.some(key => {
        const rows = canonical.filter(row => row.id === key), row = rows[0];
        return rows.length !== 1 || row.entry !== 'waiting' || !['open', 'taken', 'running'].includes(row.state)
          || !sameOwnerRow(row, leader, exact.core);
      })) return held;
    for (const key of ids) bots.queues.mine.add(key);
    retainQueuedOwner(bots, id, ids, entryId);
    bots.drain(id);
    return { resumed: true };
  } catch { return held; }
}

/** A fallback/provider check cannot silently turn a queued owner grant into ordinary work. */
export function queuedOwnerDispatchCurrent(bots, id, entryId) {
  if (!entryId) return true;
  try {
    const canonical = bots.strictTaskChat(id), rows = canonical.filter(row => row.id === entryId);
    if (rows.length !== 1) return false;
    const exact = exactIntent(bots, id, rows[0]), claim = exact?.bot.ownerTaskReturn;
    const consumed = bots.queues.inHand(id), expectedIds = claim?.queuedOwner?.entryIds;
    return Boolean(exact && !bots.closing && !exact.bot.paused && !exact.bot.blocked && !exact.bot.retry
      && !exact.bot.providerSwitch && !exact.bot.failedProviderSwitch && !bots.verifyingProviders?.has(id)
      && !pendingChatQuestions(bots.strictTaskChat(id)).length && claim?.state === 'accepted'
      && claim.helperReturn?.state === 'granted' && claim.claimId === rows[0].ownerAdmission.claimId
      && claim.queuedOwner?.entryId === entryId && claim.queuedOwner.intentDigest === exact.intentDigest
      && isDeepStrictEqual(consumed.map(row => row.id), expectedIds)
      && expectedIds.every(key => {
        const matches = canonical.filter(row => row.id === key), row = matches[0];
        return matches.length === 1 && row.entry === 'waiting' && ['taken', 'running'].includes(row.state)
          && sameOwnerRow(row, rows[0], exact.core);
      })
      && isDeepStrictEqual(claim.requestIds, exact.core.requestIds) && bots.ownerReturnScope(id, claim));
  } catch { return false; }
}

export const isQueuedOwnerText = (bots, id, text) => bots.queues.entries(id).some(row => row.words === text && (row.ownerAdmission || missingOwnerIntent(bots, id, row)));

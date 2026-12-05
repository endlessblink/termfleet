import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pendingChatQuestions } from './question-state.mjs';
import { steerDir, nextTurnText, isCorrectionFragment } from './side-reply.mjs';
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
export function acceptOwnerRequest(bots, id, bot, msg, requestIds, { entryId = null, entryIds = null, intentDigest = null, members = null, ownerBatch = null, expiresAt = bots.now() + lifetime } = {}) {
  const claim = { version: 1, claimId: randomUUID(), messageId: msg.id, generationId: bot.generationId,
    requestIds: [...requestIds], state: 'accepted', taskAssignmentVersion: 1,
    ...(entryId ? { queuedOwner: { entryId, entryIds, intentDigest, ...(members ? { members } : {}) } } : {}),
    ...(ownerBatch ? { ownerBatch } : {}),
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

/** Only explicitly busy or reviewed-held work takes the prospective owner route. */
export function queueStandaloneOwnerRequest(bots, id, { bot, msg, items, words, owner, ownerRecorded, scopeIntent,
  asked, replied, list, pictures, attached, said }) {
  const busy = bots.running.get(id);
  const pending = bots.queues.entries(id,['open']);
  // During shutdown, extend only an already saved standalone-owner batch.
  // This binds the newer message as its own intent, not as approval for the
  // older one. Recovery still validates the complete, exact owner span.
  const extendBatch = pending.some(row => row.ownerAdmission?.version === 1 && !row.ownerAdmission.claimId && !row.ownerAdmission.hold);
  // Only an actual, currently executing owner-workflow turn can make this
  // a prospective grant lane. Being behind a chat reply or a routine does
  // not turn conversation into protected task intake.
  const live=bots.read(id), claim=live?.ownerTaskReturn;
  const ownerWork=Boolean(busy?.ownerReturnClaimId && claim?.claimId===busy.ownerReturnClaimId &&
    claim.state==='executing' && claim.helperReturn?.issuingTurnId===busy.turnId &&
    live.inflight?.workflowScope?.claimId===claim.claimId);
  // A specifically admitted batch already persisted in the preflight slot
  // is also protected, before the model turn owns a workflow claim. A later
  // owner request must remain separate; it cannot amend that saved batch.
  const ownerPreflight=Boolean(busy?.ownerQueueEntryId && claim?.state==='accepted' &&
    claim.helperReturn?.state==='granted' && !claim.helperReturn.issuingTurnId &&
    claim.queuedOwner?.entryId===busy.ownerQueueEntryId && live.inflight?.ownerQueueEntryId===busy.ownerQueueEntryId &&
    !live.inflight.issuingTurnId);
  const shouldQueue = bots.closing ? extendBatch : ownerWork || ownerPreflight || pending.some(row => row.ownerAdmissionHold);
  if (owner && ownerRecorded && items.length && scopeIntent === null && shouldQueue
    && !busy?.coordination && !busy?.agentTask && !busy?.restrictedFileContinuation && !busy?.ownerWorkflow
    && providers.includes(bot.provider) && bot.active === 'codex'
    && (bot.fallback === null || providers.includes(bot.fallback) && bot.fallback !== bot.provider)
    && !asked && !replied && !list && !pictures.length && !attached.length && !isCorrectionFragment(said))
    return bots.waitInLine(id, msg, items, words, { ownerAdmission: queuedOwnerIntent(bots, id, msg, items, words) });
  return null;
}

/** Existing later-turn queue, with an optional prospective intent from this fresh owner intake. */
export function queueForLater(bots, id, entry, reply, ownerIntent = null) {
  const texts = nextTurnText([{ ...entry, reply }]);
  try {
    const bot = bots.read(id);
    if (!bot) throw Error('bot removed');
    const arrival = !ownerIntent && entry.ordinaryArrival
      && entry.ordinaryArrival.messageId === entry.msgId
      && entry.ordinaryArrival.generationId === bot.generationId
      ? entry.ordinaryArrival : null;
    for (const text of texts) if (!(ownerIntent ? bots.queues.entries(id).some(row => row.of === entry.msgId && row.words === text)
      : bots.queues.get(id).includes(text))) bots.queues.add(id, text, {
      of: entry.msgId || null,
      ...(ownerIntent ? { ownerAdmission: queuedOwnerIntent(bots, id, ownerIntent.msg, ownerIntent.items, text) }
        : arrival ? { ordinaryArrival: { messageId: arrival.messageId, generationId: arrival.generationId, wordsSha256: digest(text) } } : {}),
    });
  } catch { return { state: 'failed', reason: 'queue_write_failed', message_id: entry.msgId }; }
  return { state: 'queued', message_id: entry.msgId, request_ids: entry.items || [] };
}

function exactIntent(bots, id, entry, scope = null) {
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
  if (!bots.ownerReturnScope(id, scope || candidate)) return null; // unchanged signature, ledger and latest-owner/batch fence
  return { bot, core, msg, intentDigest: digest(core) };
}

function hold(bots, id, entry, reason) {
  try {
    const current = bots.strictTaskChat(id).find(row => row.id === entry.id && row.entry === 'waiting' && row.state === 'open');
    if (entry.ownerAdmission && !isDeepStrictEqual(current?.ownerAdmission?.core, entry.ownerAdmission.core)) return { texts: [], entryId: null };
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
    if (claim?.queuedOwner?.entryIds?.includes(row.id)) return true; // a typed admission never downgrades to legacy dispatch
    if (!source.scopeRequested && row.ordinaryArrival?.messageId === row.of
      && row.ordinaryArrival.generationId === bot.generationId
      && row.ordinaryArrival.wordsSha256 === digest(row.words)) return false;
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

/** Assemble only prospectively saved intents; the existing batch reader checks the full operator span. */
function ownerGroup(bots, id, leaders, waiting = bots.queues.entries(id)) {
  const bot = bots.read(id), anchor = leaders.at(-1)?.ownerAdmission?.core;
  if (!bot || !anchor || !leaders.length || leaders.length > 32) return null;
  const origins = leaders.map(row => ({ messageId: row.ownerAdmission?.core?.messageId,
    messageSha256: row.ownerAdmission?.core?.messageDigest, requestIds: row.ownerAdmission?.core?.requestIds }));
  const requestIds = origins.flatMap(origin => origin.requestIds || []);
  const ownerBatch = leaders.length > 1 ? { version: 1, anchorMessageId: anchor.messageId, origins } : null;
  const scope = { messageId: anchor.messageId, generationId: bot.generationId, requestIds,
    ...(ownerBatch ? { ownerBatch } : {}), helperReturn: { provider: 'codex', providerSnapshot: providerSnapshot(bot), sessionId: bot.sessions?.codex ?? null } };
  const exact = leaders.map(row => exactIntent(bots, id, row, scope));
  if (exact.some(value => !value)) return null;
  const rows = exact.map((value, index) => waiting.filter(row => row.words === leaders[index].words));
  if (rows.some((group, index) => !group.length || group.some(row => !sameOwnerRow(row, leaders[index], exact[index].core)))) return null;
  const members = leaders.map((leader, index) => ({ entryId: leader.id, entryIds: rows[index].map(row => row.id), intentDigest: exact[index].intentDigest }));
  const orderedRows = rows.flat().sort((a, b) => a.rank - b.rank), entryIds = orderedRows.map(row => row.id);
  if (new Set(entryIds).size !== entryIds.length) return null;
  const receipt = { entryId: leaders[0].id, entryIds, intentDigest: ownerBatch ? digest(members) : members[0].intentDigest,
    ...(ownerBatch ? { members } : {}) };
  return { bot, leaders, exact, rows: orderedRows, requestIds, ownerBatch, receipt,
    expiresAt: Math.min(...exact.map(value => value.core.expiresAt)), msg: exact.at(-1).msg };
}

function savedOwnerGroup(bots, id, claim, canonical = bots.strictTaskChat(id)) {
  const receipt = claim?.queuedOwner;
  if (!receipt) return null;
  const memberIds = receipt.members ? receipt.members.map(member => member.entryId) : [receipt.entryId];
  if (!memberIds.length || new Set(memberIds).size !== memberIds.length) return null;
  const leaders = memberIds.map(key => canonical.filter(row => row.id === key));
  if (leaders.some(rows => rows.length !== 1)) return null;
  const group = ownerGroup(bots, id, leaders.map(rows => rows[0]), canonical.filter(row => row.entry === 'waiting' && ['open', 'taken', 'running'].includes(row.state)).sort((a, b) => a.rank - b.rank));
  return group && isDeepStrictEqual(group.receipt, receipt) && isDeepStrictEqual(group.ownerBatch, claim.ownerBatch || null)
    && isDeepStrictEqual(group.requestIds, claim.requestIds) && group.msg.id === claim.messageId
    && group.expiresAt === claim.helperReturn?.expiresAt ? group : null;
}

const TEMPORARY_OWNER_HOLDS = new Set([
  'Queued owner request is waiting for the current blocker to clear.',
  'Queued owner admission is unavailable; the request remains saved.',
]);

/** Select a contiguous owner batch, never combine helper/foreign text into its grant. */
export function admitQueuedOwner(bots, id, texts) {
  const recovered = recoverQueuedOwner(bots, id, { dispatch: false });
  if (recovered && !recovered.resumed) return { texts: [], entryId: null };
  const waiting = bots.queues.entries(id).filter(row => texts.includes(row.words)), held = new Set();
  for (const row of waiting) if (!waiting.some(leader => leader.ownerAdmission && leader.of === row.of && leader.words === row.words)
    && missingOwnerIntent(bots, id, row)) {
    hold(bots, id, row, 'The saved owner request has no confirmed execution admission; its original authority needs review.'); held.add(row.words);
  }
  const entries = waiting.filter(row => row.ownerAdmission && !held.has(row.words));
  if (!entries.length) return { texts: texts.filter(text => !held.has(text)), entryId: null };
  let canonical;
  try { canonical = bots.strictTaskChat(id); }
  catch { return { texts: [], entryId: null }; } // original typed rows remain owed; never enter generic provider recovery
  entries.sort((a, b) => canonical.findIndex(row => row.id === a.of) - canonical.findIndex(row => row.id === b.of));
  for (let index = 0; index < entries.length; index++) {
    const admitted = admitEntries(bots, id, entries.slice(index));
    if (admitted.entryId) return admitted;
  }
  // If every queued ownerAdmission row is terminally held (e.g. stale identity after review),
  // keep those held rows untouched but never starve unheld non-owner events (like finished
  // terminal-agent results) waiting behind them.
  const refreshed = bots.queues.entries(id);
  const allTerminallyHeld = entries.every((entry) => {
    const live = refreshed.find((row) => row.id === entry.id);
    const reason = live?.ownerAdmission?.hold;
    return Boolean(reason && !TEMPORARY_OWNER_HOLDS.has(reason));
  });
  if (allTerminallyHeld) {
    const ownerWords = new Set(entries.map((entry) => entry.words));
    const otherTexts = texts.filter((text) => !held.has(text) && !ownerWords.has(text));
    if (otherTexts.length) return { texts: otherTexts, entryId: null };
  }
  return { texts: [], entryId: null };
}

function admitEntries(bots, id, leaders) {
  const entry = leaders[0];
  try {
    const group = ownerGroup(bots, id, leaders);
    if (!group) return hold(bots, id, entry, 'Queued owner identity changed; the saved request needs review.');
    const { bot, msg, requestIds, receipt, ownerBatch, expiresAt } = group;
    if (!ownerRequestReady(bots, id, bot, { owner: true, coordination: false, scopeIntent: null, pictures: [], attached: [], queued: true }))
      return hold(bots, id, entry, 'Queued owner request is waiting for the current blocker to clear.');
    let claim = bot.ownerTaskReturn;
    if (claim?.messageId === msg.id) {
      if (claim.state !== 'accepted' || claim.helperReturn?.state !== 'granted'
        || !savedOwnerGroup(bots, id, claim) || !isDeepStrictEqual(claim.queuedOwner, receipt)
        || !bots.ownerReturnScope(id, claim))
        return hold(bots, id, entry, 'The saved owner attempt cannot be renewed or repeated.');
    } else {
      if (leaders.some(row => row.ownerAdmission.claimId) || claim?.queuedOwner?.entryIds?.some(key => receipt.entryIds.includes(key)))
        return hold(bots, id, entry, 'The saved owner attempt identity changed.');
      const accepted = acceptOwnerRequest(bots, id, bot, msg, requestIds, { ...receipt, ownerBatch, expiresAt });
      if (!accepted.accepted) return hold(bots, id, entry, 'The queued owner receipt is unconfirmed.');
      claim = accepted.claim;
    }
    for (const [index, leader] of leaders.entries()) {
      const core = group.exact[index].core, ownerAdmission = { version: 1, core, claimId: claim.claimId };
      bots.queues.change(id, leader, 'open', { ownerAdmission }); bots.chat(id).sync();
      const saved = bots.strictTaskChat(id).filter(row => row.id === leader.id);
      if (saved.length !== 1 || !isDeepStrictEqual(saved[0].ownerAdmission, ownerAdmission))
        return hold(bots, id, entry, 'The queued owner receipt readback is unconfirmed.');
      bots.handed.set(core.messageId, { bot: id, brain: leader.words, items: [...core.requestIds] });
    }
    return { texts: group.rows.map(row => row.words), entryId: receipt.entryId, entryIds: receipt.entryIds };
  } catch { return hold(bots, id, entry, 'Queued owner admission is unavailable; the request remains saved.'); }
}

/** Return only the original still-live rows; cancelled rows never become replacement requests. */
export function retainQueuedOwner(bots, id, entryIds, entryId = null) {
  try {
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
    for (const key of entryIds) bots.queues.mine.delete(key);
    return true;
  } catch {
    // A failed hold is not a completed turn. Leave durable rows/marker untouched
    // and release only local ownership so settleTaken cannot answer or move them.
    // Existing taken-row or exact unissued-marker recovery owns the next attempt.
    for (const key of entryIds) bots.queues.mine.delete(key);
    return false;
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
export function recoverQueuedOwner(bots, id, { dispatch = true } = {}) {
  const bot = bots.read(id), entryId = bot?.inflight?.ownerQueueEntryId;
  if (!entryId) return null;
  const held = { resumed: false };
  try {
    const claim = bot.ownerTaskReturn;
    if (bot.inflight.issuingTurnId || claim?.state !== 'accepted' || claim.helperReturn?.state !== 'granted'
      || claim.helperReturn.issuingTurnId || claim.queuedOwner?.entryId !== entryId) return held;
    const canonical = bots.strictTaskChat(id), leaders = canonical.filter(row => row.id === entryId);
    if (leaders.length !== 1) return held;
    const group = savedOwnerGroup(bots, id, claim, canonical), ids = claim.queuedOwner.entryIds;
    if (!group || group.leaders.some(leader => leader.ownerAdmission.claimId !== claim.claimId)
      || !bots.ownerReturnScope(id, claim)) return held;
    for (const key of ids) bots.queues.mine.add(key);
    if (!retainQueuedOwner(bots, id, ids, entryId)) return held;
    if (dispatch) bots.drain(id);
    return { resumed: true };
  } catch { return held; }
}

/** A fallback/provider check cannot silently turn a queued owner grant into ordinary work. */
export function queuedOwnerDispatchCurrent(bots, id, entryId) {
  if (!entryId) return true;
  try {
    const canonical = bots.strictTaskChat(id), rows = canonical.filter(row => row.id === entryId);
    if (rows.length !== 1) return false;
    const bot = bots.read(id), claim = bot?.ownerTaskReturn, group = savedOwnerGroup(bots, id, claim, canonical);
    const consumed = bots.queues.inHand(id), expectedIds = claim?.queuedOwner?.entryIds;
    return Boolean(group && !bots.closing && !bot.paused && !bot.blocked && !bot.retry
      && !bot.providerSwitch && !bot.failedProviderSwitch && !bots.verifyingProviders?.has(id)
      && !pendingChatQuestions(bots.strictTaskChat(id)).length && claim?.state === 'accepted'
      && claim.helperReturn?.state === 'granted' && group.leaders.every(leader => leader.ownerAdmission.claimId === claim.claimId)
      && claim.queuedOwner?.entryId === entryId
      && isDeepStrictEqual(consumed.map(row => row.id), expectedIds)
      && expectedIds.every(key => {
        const matches = canonical.filter(row => row.id === key), row = matches[0];
        return matches.length === 1 && row.entry === 'waiting' && ['taken', 'running'].includes(row.state);
      })
      && bots.ownerReturnScope(id, claim));
  } catch { return false; }
}

export const isQueuedOwnerText = (bots, id, text) => bots.queues.entries(id).some(row => row.words === text && (row.ownerAdmission || missingOwnerIntent(bots, id, row)));

import { isDeepStrictEqual } from 'node:util';
import { helperEventId, helperCompletionReceipt } from './helper-completions.mjs';
import { pendingChatQuestions } from './question-state.mjs';
import { languageOf } from './reply-language.mjs';
import { unwokenNoteDue } from './unwoken-note.mjs';

const PREVIEW_LIMIT = 420;

/** Capture the exact result with its receipt before a later enrollment can replace it. */
export function captureHelperResult(identity, enrollmentKey, enrollment) {
  const receipt = helperCompletionReceipt(identity, enrollmentKey, enrollment);
  return receipt ? { version: 1, receipt, text: enrollment.lastResult.result } : null;
}

export function exactHelperResult(bot, event) {
  const capture = event.resultCapture || captureHelperResult(event.identity, event.enrollmentKey, bot.helperEnrollments?.[event.enrollmentKey]);
  if (!capture || capture.version !== 1 || typeof capture.text !== 'string' || capture.text.length > 1024 * 1024
    || !event.sourceReceipt || !isDeepStrictEqual(capture.receipt, event.sourceReceipt)
    || capture.receipt.eventId !== helperEventId(event.identity) || capture.receipt.enrollmentKey !== event.enrollmentKey
    || capture.receipt.turnId !== event.identity.turnId) throw Error('Exact helper result is unavailable.');
  const receipt = capture.receipt;
  const expected = helperCompletionReceipt(event.identity, event.enrollmentKey, { source: receipt.source, cursor: receipt.cursor,
    lastResult: { turnId: receipt.turnId, cursor: receipt.cursor, source: receipt.resultSource,
      startedAt: receipt.startedAt, completedAt: receipt.completedAt, result: capture.text } });
  if (!isDeepStrictEqual(expected, receipt)) throw Error('Helper result receipt identity is invalid.');
  return capture;
}

/** Historical evidence can be quoted, but never grants an execution/review wake. */
function previewPermitted(bots, id, event) {
  const ordinary = bots.completionWakeVerdict(id, event);
  // All structural owner/provider/stop/event gates run before observation. Only an
  // absent current-turn observation may be replaced with historical read-only evidence.
  if (ordinary !== null && ordinary !== 'no-observation') return false;
  // A runtime must wire the separate read-only observer explicitly. Never fall
  // back to an execution/test observer when preview authority is unavailable.
  if (typeof bots.helperResultPreviewObservation !== 'function') return false;
  const bot = bots.read(id), capture = exactHelperResult(bot, event), parent = event.parentIdentity;
  if (bot.helperStop && (!Number.isFinite(Number(event.identity.incarnation)) || Number(event.identity.incarnation) <= bot.helperStop.at)) return false;
  const observed = bots.helperResultPreviewObservation(id, event);
  if (!observed || observed.readOnly !== true || !isDeepStrictEqual(observed.resultReceipt, capture.receipt)
    || observed.paused !== false || observed.draining !== false || observed.cancelled !== false
    || observed.botGeneration !== parent.generationId || observed.ownerMessageId !== parent.ownerMessageId
    || !isDeepStrictEqual(observed.identity, event.identity)
    || typeof observed.sourceRevision !== 'string' || !observed.sourceRevision
    || !Number.isSafeInteger(observed.observedAt) || observed.observedAt > bots.now() || bots.now() - observed.observedAt > 1000) return false;
  return ['denials', 'deliveries'].every(kind => observed.executionBlockers?.[kind]?.state === 'clear'
    && Array.isArray(observed.executionBlockers[kind].refs) && observed.executionBlockers[kind].refs.length === 0);
}

function observationRow(event, capture, questionIds, owner) {
  const eventId = helperEventId(event.identity), language = languageOf(owner.text) || 'en';
  const text = capture.text.trim() || (language === 'he' ? 'הסוכן סיים את התור בלי טקסט של תוצאה.' : 'The helper ended its turn without result text.');
  return { id: `helper-observation-${eventId}`, at: event.at, role: 'event',
    text: text.length > PREVIEW_LIMIT ? `${text.slice(0, PREVIEW_LIMIT - 1)}…` : text,
    from: { kind: 'agent', id: event.identity.paneId, name: 'Helper' },
    helperObservation: { version: 1, eventId, resultDigest: capture.receipt.resultDigest,
      parentIdentity: structuredClone(event.parentIdentity), questionIds: [...questionIds],
      language, truncated: text.length > PREVIEW_LIMIT } };
}

/** Preview delivery is independent of checked reporting and of all work authority. */
function publishObservation(bots, id, eventId) {
  return bots.withChatMutation(id, () => {
    let bot = bots.read(id), event = bot?.helperEvents?.[eventId];
    const chat = bots.strictTaskChat(id), questions = pendingChatQuestions(chat);
    if (!questions.length || !previewPermitted(bots, id, event)) return false;
    if (bots.handOffs.all(id).some(entry => entry.eventId === eventId && entry.quiet && entry.state === 'lost')) return false;
    const owners = chat.filter(row => row.role === 'operator' && row.id === event.parentIdentity.ownerMessageId);
    if (owners.length !== 1 || owners[0].deleted?.cancelled) return false;
    const capture = exactHelperResult(bot, event);
    const prior = event.reportObservation;
    const row = observationRow(event, capture, prior?.row?.helperObservation?.questionIds || questions, owners[0]);
    if (prior && (prior.version !== 1 || !['pending', 'delivered'].includes(prior.state) || !isDeepStrictEqual(prior.row, row))) throw Error('Helper observation identity changed.');
    if (!prior || !event.resultCapture) {
      event.resultCapture = capture;
      event.reportObservation = { version: 1, state: 'pending', row };
      if (bots.writeHelperState(bot) !== true) throw Error('Helper observation intent was not saved.');
      bot = bots.read(id); event = bot.helperEvents?.[eventId];
      if (!isDeepStrictEqual(event?.reportObservation?.row, row) || !isDeepStrictEqual(event?.resultCapture, capture)) throw Error('Helper observation intent readback failed.');
    }
    // An append may have succeeded just before a crash. Never append that row twice.
    const existing = bots.strictTaskChat(id).filter(message => message.id === row.id);
    if (existing.length) bots.confirmReportEvidence(id, row);
    else bots.appendReportEvidence(id, row);
    // Read-back precedes the delivery receipt. Neither this event nor its task is checked/delivered here.
    bots.confirmReportEvidence(id, row);
    bot = bots.read(id); event = bot.helperEvents?.[eventId];
    if (!isDeepStrictEqual(event?.reportObservation?.row, row) || !isDeepStrictEqual(exactHelperResult(bot, event), capture)
      || !previewPermitted(bots, id, event)) throw Error('Helper observation authority changed.');
    if (event.reportObservation.state !== 'delivered' || event.state !== 'observed') {
      event.reportObservation.state = 'delivered';
      event.state = 'observed';
      if (bots.writeHelperState(bot) !== true) throw Error('Helper observation delivery receipt was not saved.');
      if (bots.read(id)?.helperEvents?.[eventId]?.reportObservation?.state !== 'delivered') throw Error('Helper observation delivery readback failed.');
    }
    return true;
  });
}

/** Keep approval-held helper entries out of any model batch, including mixed owner queues. */
export function helperReportQuestionGate(bots, id) {
  try { return pendingChatQuestions(bots.strictTaskChat(id)).length > 0; } catch { return true; }
}

/** Every queue merge uses the same fresh helper and continuation admission. */
export function helperReportTextPermitted(bots, id, text) {
  const events = Object.values(bots.read(id)?.helperEvents || {}).filter(item => item.state === 'pending' && item.queueText === text);
  return events.every(event => bots.completionEventPermitted(id, event)
    && (event.continuation?.phase !== 'review' || bots.continuationPermitted(id, event)));
}

export function holdPendingHelperReports(bots, id) {
  let questions;
  try { questions = pendingChatQuestions(bots.strictTaskChat(id)); } catch { questions = null; }
  const held = new Set();
  if (questions?.length === 0) return held;
  for (const [eventId, event] of Object.entries(bots.read(id)?.helperEvents || {})) {
    if (!['observed', 'pending'].includes(event.state) || event.identity?.kind !== 'completion') continue;
    held.add(event.queueText);
    let delivered = false;
    if (questions) {
      try { delivered = publishObservation(bots, id, eventId); } catch { /* Exact durable reporting debt remains for the next observation. */ }
    }
    // Moving this wake does not settle the owner request or its checked reporting obligation.
    // Until durable readback succeeds its waiting entry remains visible, but held excludes it from dispatch.
    if (delivered) bots.queues.close(id, entry => !entry.of && entry.eventId === eventId && entry.words === event.queueText,
        'moved', { reason: 'Helper checking waits for the existing question; its result observation is separate.' });
  }
  return held;
}

/** A delivered helper result with no captured assignment authority owes nothing further; leaving it 'unknown' blocks the bot forever. */
export function closeUnownedDelivery(event, now) {
  const c = event?.continuation;
  if (!c || event.state !== 'delivered' || c.state !== 'unknown' || (c.assignments || []).length) return false;
  c.state = 'resolved'; c.reason = 'Delivered; no assignment authority was captured, so nothing further is owed.'; c.observedAt = now;
  return true;
}

  // S2.67: the same checks in the same order, but the first one that fails is named, so an unwoken finished helper is never a silent mystery.
export function completionWakeVerdict(bots, id, event, { reportReceiverOwnsCompletion, exclusiveOwnerReturnOwnsCompletion }) {
    try {
      const bot = bots.read(id), parent = event?.parentIdentity;
      const durable = bot?.helperEvents?.[helperEventId(event?.identity || {})];
      if (!durable || durable.state !== event.state || durable.queueText !== event.queueText
        || JSON.stringify(durable.parentIdentity) !== JSON.stringify(parent)) return 'event-record-changed';
      if (!bot || !parent || !parent.ownerMessageId) return 'no-owner-request';
      if (parent.generationId !== bot.generationId) return 'bot-generation-changed';
      if (event.executionCancelled) return 'execution-cancelled';
      if ((parent.stopId ?? null) !== (bot.coordinationReportStopId ?? null)) return 'stop-changed';
      if (parent.provider !== (bot.active || bot.provider)) return 'provider-changed';
      if (bots.closing) return 'bridge-closing';
      if (bot.blocked || bot.retry || bot.providerSwitch || bot.failedProviderSwitch) return 'bot-blocked-or-switching';
      if (!['observed', 'pending'].includes(event.state)) return 'event-state-' + event.state;
      if (reportReceiverOwnsCompletion(bot, event.identity)) return 'receiver-owns-completion';
      if (exclusiveOwnerReturnOwnsCompletion(bot, event.identity, bots.helpers(id))) return 'owner-return-owns-completion';
      const chat = bots.strictTaskChat(id);
      if (!chat.some(row => row.role === 'operator' && row.id === parent.ownerMessageId)) return 'owner-request-gone';
      // Noam 10 Nov (button: 'Report right away'): a helper finished at 01:12 and its result was still hidden 7 hours later because the bot
      // had a question open. A finished result is reported even while a question waits; the question stays open (see openQuestionNote).
      const observed = bots.completionObservation(id, event);
      if (!observed) return 'no-observation';
      if (observed.paused !== false) return 'automation-paused';
      if (observed.draining !== false) return 'automation-draining';
      if (observed.cancelled !== false) return 'owner-request-cancelled';
      if (observed.botGeneration !== parent.generationId || observed.ownerMessageId !== parent.ownerMessageId) return 'observation-other-request';
      if (observed.activeTurn !== null) return 'helper-turn-active';
      if (typeof observed.sourceRevision !== 'string' || !observed.sourceRevision) return 'observation-no-revision';
      if (!Number.isSafeInteger(observed.observedAt) || observed.observedAt > bots.now() || bots.now() - observed.observedAt > 1000) return 'observation-stale';
      if (JSON.stringify(observed.identity) !== JSON.stringify(event.identity)) return 'observation-other-event';
      for (const kind of ['denials', 'deliveries']) {
        const blocker = observed.executionBlockers?.[kind];
        if (blocker?.state !== 'clear' || !Array.isArray(blocker.refs) || blocker.refs.length) return `blocker-${kind}-${blocker?.state || 'missing'}`;
      }
      return null;
    } catch (error) { return 'check-threw'; }
  }

  /** For a turn that reports a finished helper while a question to Noam is still open: the question stays his to answer. */
export function openQuestionNote(bots, id) {
    try {
      const chat = bots.strictTaskChat(id), open = new Set(pendingChatQuestions(chat));
      const asked = chat.filter(row => row.role === 'bot' && row.question && open.has(row.id)).map(row => `"${String(row.question.text || '').replace(/\s+/g, ' ').slice(0, 200)}"`);
      if (!asked.length) return '';
      return `[Open question, not from Noam] Your question to Noam is still open and he has not answered it: ${asked.join('; ')}. Its card stays as it is. Do not ask it again, do not treat it as answered, and do not start the work that depends on his answer. Now report the finished result below to him.\n\n`;
    } catch { return ''; }
  }

export function reconcileHelperEvents(bots, id) {
    const heldReports = holdPendingHelperReports(bots, id);
    const bot = bots.read(id);
    // A delivered result with no assignment authority owes nothing; close it so the bot is not reported as owing a follow-up forever.
    let closed = false;
    for (const event of Object.values(bot?.helperEvents || {})) if (closeUnownedDelivery(event, bots.now())) closed = true;
    if (closed) { bots.writeHelperState(bot); }
    // Settled quietly at the rule's start: old, told to nobody, and never woken again.
    const quiet = new Set(bots.handOffs.all(id).filter((e) => e.quiet && e.state === 'lost').map((e) => e.eventId)), settled = new Set(Object.entries(bot?.helperEvents || {}).filter(([key]) => quiet.has(key)).map(([, event]) => event));
    const eligible = [];
    let verdictChanged = false;
    for (const event of Object.values(bot?.helperEvents || {})) {
      if (!['observed', 'pending'].includes(event.state) || settled.has(event) || heldReports.has(event.queueText)) continue;
      const failed = bots.completionWakeVerdict(id, event);
      if (failed === null) { eligible.push(event); continue; }
      if (event.wakeVerdict?.failed !== failed) { event.wakeVerdict = { failed, since: bots.now() }; verdictChanged = true; }
    }
    // S2.67 (2): a finished helper still unwoken after a minute is shown to Noam with the helper's own words; no bot turn is needed.
    for (const event of Object.values(bot?.helperEvents || {})) {
      if (settled.has(event) || heldReports.has(event.queueText)) continue;
      if (unwokenNoteDue(event, bots.now(), 60000, bot.helperEvents)) {
        const report = String(event.text || '').split(/Result preview[^\n]*\n/)[1]?.split('\nDo not close this terminal')[0]?.trim();
        try {
          bots.append(id, { role: 'note', helperEventId: event.identity ? helperEventId(event.identity) : undefined, text: `An agent finished its work, but I have not answered you about it yet (${event.wakeVerdict.failed}). Its own report:\n${report || 'The agent ended its turn without a readable report.'}` });
          event.wakeVerdict.shownAt = bots.now(); verdictChanged = true;
          const key = event.identity && helperEventId(event.identity); // he has it in front of him: a loss is not told twice
          for (const e of bots.handOffs.all(id)) if (e.eventId === key && e.state === 'finished') bots.handOffs.set(id, e.id, 'finished', { told: true });
        } catch { /* shown on the next sweep */ }
      }
    }
    if (verdictChanged && !eligible.length) bots.writeHelperState(bot);
    if (!eligible.length) return;
    for (const event of eligible) {
      event.state = 'pending';
    }
    if (bots.writeHelperState(bot) !== true) return false;
    const queue = bots.queues.get(id) || [];
    for (const event of eligible) if (!queue.includes(event.queueText)) queue.push(event.queueText);
    bots.queues.set(id, queue);
    if (!bots.running.has(id)) bots.drain(id);
  }


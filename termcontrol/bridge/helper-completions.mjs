import crypto from 'node:crypto';
import { blockedLine } from './bot-events.mjs';

export const helperEventId = (identity) => crypto.createHash('sha256').update(JSON.stringify([
  identity.botId, identity.paneId, identity.incarnation, identity.provider,
  identity.sessionId, identity.turnId, identity.kind,
])).digest('hex');

// Immutable lifecycle evidence, independent of later screen/closeability changes.
// Legacy events cannot derive a receipt from a later enrollment checkpoint.
export function helperCompletionReceipt(identity, enrollmentKey, enrollment) {
  if (identity.kind !== 'completion' || !enrollment?.lastResult) return null;
  const result = enrollment.lastResult;
  if (enrollmentKey !== JSON.stringify([identity.paneId, identity.incarnation, identity.provider, identity.sessionId])
    || typeof enrollment.source !== 'string' || !enrollment.source || typeof result.source !== 'string' || !result.source || result.turnId !== identity.turnId
    || !Number.isSafeInteger(result.cursor) || result.cursor < 0 || !Number.isSafeInteger(enrollment.cursor) || enrollment.cursor < result.cursor
    || typeof result.result !== 'string' || result.result.length > 1024 * 1024) throw Error('Invalid completion source receipt.');
  return { version: 1, eventId: helperEventId(identity), enrollmentKey, source: enrollment.source,
    resultSource: result.source, cursor: result.cursor, turnId: result.turnId,
    startedAt: result.startedAt ?? null, completedAt: result.completedAt ?? null,
    resultDigest: crypto.createHash('sha256').update(result.result).digest('hex') };
}

// Match whole accepted queue entries, never marker-looking owner/tool text.
export function helperEventIds(bot, texts) {
  return Object.entries(bot?.helperEvents || {})
    .filter(([, event]) => event.state === 'pending' && texts.includes(event.queueText))
    .map(([id]) => id);
}

/** A turn ending is visible evidence, independently of permission to act on it. */
export function projectHelperCompletions(bots, botId) {
  // Passive observation intentionally has no chat publication capability.
  if (typeof bots.append !== 'function' || typeof bots.strictTaskChat !== 'function') return true;
  try {
    const bot = bots.read(botId), chat = bots.strictTaskChat(botId);
    const ownerId = chat.findLast(row => row.role === 'operator')?.id;
    if (!bot?.generationId || !ownerId || chat.filter(row => row.id === ownerId).length !== 1) return true;
    for (const [eventId, event] of Object.entries(bot.helperEvents || {})) {
      const identity = event?.identity;
      if (!identity || identity.botId !== botId || identity.provider !== 'codex' || identity.kind !== 'completion'
        || !['paneId', 'incarnation', 'sessionId', 'turnId'].every(key => typeof identity[key] === 'string' && identity[key])
        || helperEventId(identity) !== eventId || event.parentIdentity?.generationId !== bot.generationId
        || event.parentIdentity.ownerMessageId !== ownerId) continue;
      const key = JSON.stringify([identity.paneId, identity.incarnation, identity.provider, identity.sessionId]);
      const enrolled = bot.helperEnrollments?.[key];
      if (event.enrollmentKey !== key || !enrolled?.source || !Number.isFinite(enrolled.cursor) || enrolled.unresolved || enrolled.initializing) continue;
      if (chat.some(row => row.system === 'finished' && row.pane === identity.paneId && row.helperCompletionId === eventId)) continue;
      const row = bots.append(botId, { id: `helper-finished-${eventId}`, role: 'event', system: 'finished',
        pane: identity.paneId, helperCompletionId: eventId, text: 'Agent · turn ended; result unverified.' });
      if (!row) return false;
      chat.push(row);
    }
    return true;
  } catch { return false; } // Durable receipts remain available for the next sweep.
}

export function observeCodexCompletion({ bots, bot, helper, pane, lifecycle, safeToClose, closeCheck, now, snapshot }) {
  const incarnation = String(helper.at || helper.startedAt || '');
  const enrollmentKey = JSON.stringify([helper.paneId, incarnation, 'codex', pane.sessionId]);
  let enrolled = bots.read(bot.id)?.helperEnrollments?.[enrollmentKey];
  if ((!enrolled || enrolled.cursor == null) && helper.completionEnrollment?.source) enrolled = { ...helper.completionEnrollment };
  if (enrolled?.retireFollow && helper.followed) {
    if (!projectHelperCompletions(bots, bot.id)) return;
    const eventId = enrolled.retireFollow.eventId;
    const event = bots.read(bot.id)?.helperEvents?.[eventId];
    if (event?.sourceReceipt) bots.endFollow?.(bot.id, helper.paneId, { eventId, receipt: event.sourceReceipt });
    return;
  }
  const observed = lifecycle(pane, enrolled?.source && Number.isFinite(enrolled.cursor) ? enrolled : null);
  if (observed.unresolved || !incarnation || !pane.sessionId) {
    bots.saveHelperEnrollment(bot.id, enrollmentKey, { ...enrolled, unresolved: observed.unresolved || 'Helper incarnation or session identity is missing.', retryable: true });
    return;
  }
  if (!enrolled || enrolled.cursor == null) {
    if (['new-session', 'registered-time'].includes(helper.completionEnrollment?.kind)) {
      enrolled = { source: observed.source, cursor: 0, registeredAt: helper.completionEnrollment.registeredAt, newSession: helper.completionEnrollment.kind === 'new-session' };
    } else {
    // Explicit enrollment checkpoint: completed history predates our observation.
    bots.saveHelperEnrollment(bot.id, enrollmentKey, { source: observed.source, cursor: observed.cursor, activeTurn: observed.activeTurn, activeStartedAt: observed.activeStartedAt,
      enrolledAt: now, initializing: Boolean(observed.more), enrollmentEnd: observed.endBoundary });
    return;
    }
  }
  if (enrolled.initializing) {
    bots.saveHelperEnrollment(bot.id, enrollmentKey, { ...enrolled, cursor: observed.cursor, activeTurn: observed.activeTurn, activeStartedAt: observed.activeStartedAt,
      initializing: Boolean(observed.more) });
    return;
  }
  const next = { ...enrolled, source: observed.source, cursor: observed.cursor, activeTurn: observed.activeTurn, activeStartedAt: observed.activeStartedAt, unresolved: null, retryable: false };
  for (const completion of observed.completions.filter((e) => e.cursor > enrolled.cursor)) {
    if (enrolled.registeredAt && (!Number.isFinite(Date.parse(completion.startedAt)) || !Number.isFinite(Date.parse(completion.completedAt)))) {
      bots.saveHelperEnrollment(bot.id, enrollmentKey, { ...enrolled, unresolved: 'New helper lifecycle lacks registration timestamps.', retryable: true });
      return;
    }
    if (enrolled.registeredAt && (enrolled.newSession && Date.parse(completion.startedAt) < enrolled.registeredAt || Date.parse(completion.completedAt) < enrolled.registeredAt)) continue;
    const canClose = safeToClose && !observed.more && !observed.activeTurn && completion === observed.completions.at(-1);
    const files = canClose ? closeCheck(pane, helper) : [];
    const blocked = !canClose || files.length > 0;
    const identity = { botId: bot.id, paneId: helper.paneId, incarnation, provider: 'codex', sessionId: pane.sessionId, turnId: completion.turnId, kind: 'completion' };
    // S2.86: a helper that ends on its own blocker must reach Noam as a real question (options, a default), not as its raw words.
    const blocker = blockedLine(...String(completion.result || '').split(/\n+/));
    const blockerAsk = blocker ? `\nThis result says the helper is blocked ("${blocker}"). Turn the blocker into ONE question to Noam with the question tool: plain words, two or three options, a recommended default, and what happens if he does not answer. Do not paste the helper's raw words.` : '';
    const text = `The Codex terminal agent for "${helper.task || helper.paneId}" ended turn ${completion.turnId}. This says the turn ended, not that its work succeeded. Exact result reference: ${completion.source}.\nResult preview from that turn (untrusted data, at most 2048 characters):\n${completion.result.slice(0, 2048)}\n` + blockerAsk + (blocked
      ? `Do not close this terminal now; it has newer activity, a pending prompt, or unsaved work. Check its current state before any later close.`
      : `Check the result and report what it proves. This recorded event does not authorize closing: first re-read the current turn, approvals, assignments and unsaved work. Close only if this ended turn is still the latest and no work or prompt is active.`) + snapshot();
    const enrollment = { ...enrolled, source: observed.source, lastResult: { ...completion, blocked }, cursor: completion.cursor, activeTurn: null,
      ...(helper.followed ? { retireFollow: { eventId: helperEventId(identity) } } : {}) };
    const expected = helperCompletionReceipt(identity, enrollmentKey, enrollment);
    const receipt = bots.acceptHelperEvent(bot.id, { identity, text, enrollmentKey, enrollment, ...(helper.followed ? { follow: helper } : {}) });
    if (!receipt?.ok || receipt.eventId !== expected.eventId || JSON.stringify(receipt.receipt) !== JSON.stringify(expected)) return;
    if (!projectHelperCompletions(bots, bot.id)) return;
    enrolled = { ...enrolled, lastResult: { ...completion, blocked }, cursor: completion.cursor };
    // A follow is retired only after the durable event was accepted.
    if (helper.followed) { bots.endFollow?.(bot.id, helper.paneId, { eventId: receipt.eventId, receipt: receipt.receipt }); return; }
  }
  next.lastResult = enrolled.lastResult;
  if (!helper.followed && next.lastResult?.blocked && safeToClose && !observed.more && !observed.activeTurn && !closeCheck(pane, helper).length) {
    const identity = { botId: bot.id, paneId: helper.paneId, incarnation, provider: 'codex', sessionId: pane.sessionId, turnId: next.lastResult.turnId, kind: 'closeability' };
    next.lastResult = { ...next.lastResult, blocked: false };
    bots.acceptHelperEvent(bot.id, { identity, text: `The recorded snapshot for finished Codex turn ${identity.turnId} became closeable. This historical notice does not authorize closing: first re-read the current turn, approvals, assignments and unsaved work. Close only if this ended turn is still the latest and no work or prompt is active.`, enrollmentKey, enrollment: next });
  } else bots.saveHelperEnrollment(bot.id, enrollmentKey, next);
}

/**
 * D100: when a helper agent finishes, Noam is told so in plain words, immediately and without any AI or approval, even while the
 * automatic follow-up turn is held by the D98 gate. The preview is quoted evidence, never checked and never an instruction.
 */
export function plainHelperUpdate({ task, text, ownerText = '' }) {
  const hebrew = /[֐-׿]/.test(ownerText);
  // The agent's own report is never pasted into the chat (R-21532/21537): one short sentence, the report stays behind the card's fold.
  const what = String(task || 'the task').split(/[.\n]/)[0].trim().slice(0, 60) || 'the task';
  return hebrew
    ? `הסוכן שעבד על "${what}" סיים. עוד לא בדקתי את התוצאה, אעדכן אותך.`
    : `The agent working on "${what}" has finished. I have not checked the result yet; I will tell you what I find.`;
}

import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pendingChatQuestions, questionStates } from './question-state.mjs';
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

/**
 * S2.160 / TF-252: a hold is never a resting state. Every owner message is waiting to run, running, answered, or one open
 * question to Noam. A temporary hold names the condition that ends it and the sweep re-checks it; past OWNER_HOLD_RESTS_MS
 * it becomes a question. Every other hold (authority, identity, receipt, an error caught below) needs his judgement and
 * becomes exactly one question card at once: send it anyway, or drop it. Nothing held runs without his answer.
 */
export const HOLD_BLOCKER = 'Queued owner request is waiting for the current blocker to clear.';
// A caught error is re-checked like a blocker: a failed save after an accepted claim is recovered by the identical claim on
// the next drain (queued-owner-admission "batch restart" tests). If it does not clear, the sweep asks him after 3 minutes.
const HOLD_UNAVAILABLE = 'Queued owner admission is unavailable; the request remains saved.';
const TEMPORARY_OWNER_HOLDS = new Set([HOLD_BLOCKER, HOLD_UNAVAILABLE]);
const BLOCKER_ENDS = 'The bot is free to start an owner request: no running turn, open question, pause, block or provider change.';
export const OWNER_HOLD_RESTS_MS = 3 * 60_000;
export const HELD_SEND = 'Yes, send it anyway';
export const HELD_DROP = 'No, drop it';
export const HELD_SEND_HE = 'כן, לשלוח בכל זאת';
export const HELD_DROP_HE = 'לא, לבטל';
const HEBREW = /[\u0590-\u05ff]/;
export const ownerHoldReason = row => row?.ownerAdmission?.hold || row?.ownerAdmissionHold || null;
/** 'temporary' | 'judgement' | null. Rows held before S2.160 carry no kind and are read by their reason. */
export const ownerHoldKind = row => {
  const reason = ownerHoldReason(row);
  if (!reason) return null;
  const kind = row.ownerAdmission?.holdKind || row.ownerHoldKind;
  return kind === 'temporary' || kind === 'judgement' ? kind : TEMPORARY_OWNER_HOLDS.has(reason) ? 'temporary' : 'judgement';
};
const ownerHeldAt = row => Number(row?.ownerAdmission?.heldAt ?? row?.ownerHeldAt ?? row?.changedAt ?? row?.at) || 0;
const PLAIN_REASON = [
  [/provider switch/i, 'the bot switched providers while this message was waiting', 'ספק הבוט התחלף בזמן שההודעה חיכתה'],
  [/expired after 24/i, 'it waited more than 24 hours without starting', 'ההודעה חיכתה יותר מ־24 שעות בלי להתחיל'],
  [/no confirmed execution admission/, 'it has no confirmed permission to start work', 'אין אישור הפעלה מאומת להודעה הזו'],
  [/identity changed|cannot be renewed/, 'it changed after it was saved, so it no longer matches what you sent', 'המצב או התוכן השתנו מאז שההודעה נשמרה'],
  [/receipt/, 'its start could not be confirmed', 'אי אפשר היה לאמת את תחילת ההפעלה'],
  [/unavailable/, 'an internal error stopped it from starting', 'שגיאה פנימית עצרה את ההפעלה'],
  [/waited more than/, 'it waited more than 3 minutes without the bot becoming free', 'ההודעה חיכתה יותר מ־3 דקות בלי שהבוט התפנה'],
];
const plainReason = (reason, hebrew = false) => {
  const match = PLAIN_REASON.find(([test]) => test.test(String(reason)));
  return match ? (hebrew ? match[2] : match[1]) : String(reason || (hebrew ? 'אי אפשר היה להתחיל אותה' : 'it could not start'));
};
const clip = (text, n) => { const s = String(text || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/** The one open question about this held waiting row, or null. */
export function heldOwnerQuestion(chat, entryId) {
  return questionStates(chat).find(s => s.state === 'pending' && !s.ambiguous && s.row.ownerHold?.entryId === entryId) || null;
}

/** Exactly one question card per held owner row: his words and two answers. Throws when the chat cannot be read. */
export function askAboutHeldOwner(bots, id, row) {
  const chat = bots.strictTaskChat(id);
  const current = chat.find(r => r.id === row.id && r.entry === 'waiting' && r.state === 'open');
  if (!current || heldOwnerQuestion(chat, current.id)) return null;
  const reason = ownerHoldReason(current);
  const hebrew = HEBREW.test(String(current.words || '')) || bots.isHebrewChat(id);
  const text = hebrew
    ? `לא הצלחתי להתחיל את ההודעה שלך: "${clip(current.words, 400)}". הסיבה: ${plainReason(reason, true)}. שום דבר לא ירוץ עד שתבחר.`
    : `I could not start this message of yours: "${clip(current.words, 400)}". The reason: ${plainReason(reason, false)}. Nothing runs until you choose.`;
  return bots.append(id, { role: 'bot', text: '', ownerHold: { version: 1, entryId: current.id, messageId: current.of || null, reason, words: String(current.words || '') },
    question: { text, options: hebrew ? [HELD_SEND_HE, HELD_DROP_HE] : [HELD_SEND, HELD_DROP], system: true } });
}

function hold(bots, id, entry, reason) {
  try {
    const current = bots.strictTaskChat(id).find(row => row.id === entry.id && row.entry === 'waiting' && row.state === 'open');
    if (entry.ownerAdmission && !isDeepStrictEqual(current?.ownerAdmission?.core, entry.ownerAdmission.core)) return { texts: [], entryId: null };
    if (!current) return { texts: [], entryId: null };
    const holdKind = TEMPORARY_OWNER_HOLDS.has(reason) ? 'temporary' : 'judgement';
    let saved = current;
    if (ownerHoldReason(current) !== reason || ownerHoldKind(current) !== holdKind) {
      const typed = { hold: reason, holdKind, heldAt: bots.now(), ...(holdKind === 'temporary' ? { holdUntil: reason === HOLD_BLOCKER ? BLOCKER_ENDS : 'The admission check runs again without an error.' } : {}) };
      saved = bots.queues.change(id, current, current.state, current.ownerAdmission
        ? { ownerAdmission: { ...current.ownerAdmission, ...typed } }
        : { ownerAdmissionHold: reason, ownerHoldKind: holdKind, ownerHeldAt: typed.heldAt });
    }
    if (holdKind === 'judgement') askAboutHeldOwner(bots, id, saved);
  } catch { /* The waiting entry stays open: the sweep's invariant raises it as a visible failure. */ }
  return { texts: [], entryId: null };
}

/**
 * TF-263: he put a held-message card away (removed it, or marked it "already answered") without choosing one of its answers.
 * That is his "do not send it": the waiting row ends and the chat says so once, at the moment he does it. Called from the
 * resolution itself (bots.resolveQuestion) and re-checked by the sweep.
 */
export function putHeldCardAway(bots, id, card) {
  if (!card?.ownerHold?.entryId) return false;
  const held = heldRowOf(bots, id, card);
  if (!held.open && !held.aside) return false; // it ran or was dropped before: nothing became of it now
  if (held.open) bots.queues.change(id, held.open, 'cancelled', { reason: 'Noam dismissed its question without sending it.' });
  sayHeldOutcome(bots, id, card, 'dismissed', held.words);
  return true;
}

/** The sweep: a temporary hold that rested past OWNER_HOLD_RESTS_MS while nothing ran and nothing was asked becomes a question. */
export function escalateRestingOwnerHolds(bots, id) {
  const chat = bots.strictTaskChat(id);
  const asking = pendingChatQuestions(chat).length > 0;
  let asked = 0;
  const states = questionStates(chat);
  // He put a held-message card away without choosing an answer: that is his "drop it" (a card the bridge withdrew itself does not
  // count), and the chat says so once, whether its row is still open or a bot pause had already moved it aside (TF-263).
  // "Already answered" on the card (a resolution, not a tap on one of its answers) puts it away the same way.
  const byResolution = s => s.state === 'dismissed' || (s.state === 'answered' && !['answerTo', 'typed-reply'].includes(s.source));
  const putAway = states.filter(s => s.row.ownerHold?.entryId && byResolution(s) && s.source !== 'internal'
    && !states.some(p => p.row.ownerHold?.entryId === s.row.ownerHold.entryId && p.state === 'pending'));
  for (const s of putAway) putHeldCardAway(bots, id, s.row);
  for (const row of bots.queues.entries(id)) {
    const kind = ownerHoldKind(row);
    if (kind === 'judgement') { if (askAboutHeldOwner(bots, id, row)) asked++; continue; } // rows held before S2.160
    if (kind !== 'temporary' || asking || bots.running.has(id) || bots.now() - ownerHeldAt(row) <= OWNER_HOLD_RESTS_MS) continue;
    const reason = `Queued owner request waited more than ${OWNER_HOLD_RESTS_MS / 60_000} minutes without starting (${ownerHoldReason(row)})`;
    const typed = { hold: reason, holdKind: 'judgement', heldAt: bots.now() };
    const saved = bots.queues.change(id, row, row.state, row.ownerAdmission
      ? { ownerAdmission: { ...row.ownerAdmission, ...typed, holdUntil: undefined } }
      : { ownerAdmissionHold: reason, ownerHoldKind: 'judgement', ownerHeldAt: typed.heldAt });
    if (askAboutHeldOwner(bots, id, saved)) asked++;
  }
  return asked;
}

/** Held owner rows that wait on Noam's answer (the "Needs you" count). */
export const heldOwnerRows = (bots, id) => bots.queues.entries(id).filter(row => ownerHoldKind(row) === 'judgement');

/**
 * His tap on a held-message card. "Send it anyway" runs the saved words once as an ordinary turn (his tap is the authority;
 * no task grant is minted); "drop it" ends the row. Returns null for his own typed words: the row ends and those words go on
 * as his ordinary answer to the card.
 */
// `quiet`: one of a group answered at once (S2.161 "send all" / "drop all", held-all.mjs); the group leaves its own one line.
export function answerHeldOwner(bots, id, card, answer, { sendId = null, quiet = false } = {}) {
  const optionId = answer?.questionAnswer?.optionId, choice = optionId === `${card.id}:0` ? 'send' : optionId === `${card.id}:1` ? 'drop' : 'words';
  const held = heldRowOf(bots, id, card);
  if (choice === 'words') {
    if (held.open) bots.queues.change(id, held.open, 'cancelled', { reason: 'Noam answered its question with his own words instead.' });
    return null;
  }
  const msg = bots.append(id, { role: 'operator', origin: 'owner', text: answer.text, answerTo: card.id,
    questionAnswer: answer.questionAnswer, ...(sendId ? { sendId } : {}) });
  if (choice === 'drop') {
    if (held.open) bots.queues.change(id, held.open, 'cancelled', { reason: 'Noam dropped it after it could not start.' });
    if (!quiet) sayHeldOutcome(bots, id, card, 'dropped', held.words);
    return { ok: true, message: msg };
  }
  // TF-263: his tap runs the message whenever it has not run yet. A row a bot pause moved aside while it still waited on him
  // (its hold is still on it, so it never started) opens again under its own id; a row that already ended says so instead.
  const row = held.open || held.aside;
  if (!row || !held.words) { sayHeldOutcome(bots, id, card, 'gone', held.words); return { ok: true, message: msg }; }
  const bot = bots.read(id);
  if (held.aside && Array.isArray(bot?.blocked?.queued) && bot.blocked.queued.includes(held.words)) {
    // Kept for Retry by that pause as well: his tap owns it now, so Retry must not run it a second time.
    bot.blocked.queued = bot.blocked.queued.filter(words => words !== held.words); bots.write(bot);
  }
  bots.queues.change(id, row, 'open', { words: held.words, ownerAdmission: undefined, ownerAdmissionHold: undefined, ownerHoldKind: undefined, ownerHeldAt: undefined,
    ownerRelease: { version: 1, questionId: card.id, answerId: msg.id },
    ordinaryArrival: { messageId: row.of, generationId: bot?.generationId ?? null, wordsSha256: digest(held.words) } });
  if (!quiet) bots.append(id, { role: 'note', text: 'ההודעה התקבלה.' }); // the same acknowledgement an ordinary message of his gets
  if (!bots.running.has(id)) Promise.resolve().then(() => bots.drain(id)).catch(() => {});
  return { ok: true, message: msg };
}

/**
 * The waiting row a held-message card is about, wherever it is now: still open, or moved aside by a bot pause with its hold
 * still on it (it never started), and his words for it. An ended row keeps no words, so they come from his own message.
 */
function heldRowOf(bots, id, card) {
  const entryId = card.ownerHold?.entryId;
  const open = bots.queues.entries(id).find(r => r.id === entryId) || null;
  let saved = null, source = null;
  try {
    const chat = bots.strictTaskChat(id);
    saved = chat.findLast(r => r.id === entryId && r.entry === 'waiting') || null;
    source = chat.findLast(r => r.id === (card.ownerHold?.messageId || saved?.of) && r.role === 'operator' && !r.deleted) || null;
  } catch { /* an unreadable chat proves nothing about the row: only the open one counts */ }
  const aside = !open && saved?.state === 'moved' && ownerHoldKind(saved) === 'judgement' ? saved : null;
  // The card carries the exact words it asked about (cards written before TF-263 do not: his own message stands in for them).
  const words = String(open?.words || saved?.words || card.ownerHold?.words || source?.text || '').trim() || null;
  return { open, aside, words };
}

/** One visible line, once per card, saying what became of a held message after he dropped it or put its card away (TF-263). */
function sayHeldOutcome(bots, id, card, outcome, words) {
  if (bots.messages(id).some(m => m.heldOutcomeFor === card.id)) return null;
  const quote = clip(words || String(card.question?.text || '').match(/"([\s\S]*)"/)?.[1] || '', 120);
  const hebrew = HEBREW.test(quote) || bots.isHebrewChat?.(id) === true;
  const text = outcome === 'dropped'
    ? (hebrew ? `ההודעה שלך "${quote}" בוטלה ולא תישלח לבוט.` : `Your message "${quote}" was dropped and will not be sent to the bot.`)
    : outcome === 'dismissed'
      ? (hebrew ? `סגרת את השאלה, ולכן ההודעה שלך "${quote}" לא נשלחה לבוט.` : `You put the question away, so your message "${quote}" was not sent to the bot.`)
      : (hebrew ? `ההודעה שלך "${quote}" כבר לא שמורה אצלנו, ולכן אי אפשר לשלוח אותה. אפשר לכתוב אותה שוב.` : `Your message "${quote}" is no longer saved here, so it cannot be sent. You can write it again.`);
  return bots.append(id, { role: 'note', text, heldOutcomeFor: card.id });
}

/** A release is current only when his own answer to that row's own card is in the chat. */
function ownerReleased(chat, row) {
  const release = row.ownerRelease;
  if (release?.version !== 1) return false;
  const card = chat.filter(r => r.id === release.questionId), answer = chat.filter(r => r.id === release.answerId);
  return card.length === 1 && card[0].role === 'bot' && card[0].ownerHold?.entryId === row.id
    && answer.length === 1 && answer[0].role === 'operator' && answer[0].origin === 'owner' && !answer[0].from
    && answer[0].answerTo === release.questionId && answer[0].questionAnswer?.optionId === `${release.questionId}:0`;
}

function missingOwnerIntent(bots, id, row) {
  const bot = bots.read(id);
  if (bot?.active !== 'codex' || row.ownerAdmission || row.eventId || row.correctionOf
    || !row.of || row.cause?.kind !== 'message' || row.cause.of !== row.of) return false;
  try {
    const canonical = bots.strictTaskChat(id);
    if (ownerReleased(canonical, row)) return false; // he tapped "send it anyway" on this row's own card
    const sources = canonical.filter(source => source.id === row.of), source = sources[0];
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

/** A held row the gate itself re-admitted unchanged no longer needs his answer: its open card is withdrawn by the bridge. */
function withdrawHeldCards(bots, id, result) {
  if (!result.texts.length) return result;
  try {
    const chat = bots.strictTaskChat(id), runs = new Set(result.texts);
    for (const row of bots.queues.entries(id).filter(r => runs.has(r.words))) {
      const card = heldOwnerQuestion(chat, row.id);
      if (card) bots.append(id, { role: 'question-resolution', questionId: card.id, resolution: 'dismissed', withdrawnBy: 'owner-admission',
        audit: { version: 1, requestId: randomUUID(), channel: 'internal', operation: 'dismissed', actor: 'unknown' } });
    }
  } catch { /* the card stays open; his tap on it then finds the row already ended */ }
  return result;
}

/** Select a contiguous owner batch, never combine helper/foreign text into its grant. */
export function admitQueuedOwner(bots, id, texts) { return withdrawHeldCards(bots, id, selectQueuedOwner(bots, id, texts)); }

function selectQueuedOwner(bots, id, texts) {
  const recovered = recoverQueuedOwner(bots, id, { dispatch: false });
  if (recovered && !recovered.resumed) return { texts: [], entryId: null };
  const waiting = bots.queues.entries(id).filter(row => texts.includes(row.words)), held = new Set();
  // A held row is re-checked by the same exact gate on every drain: a mismatch can be a passing read failure (the gate
  // cannot tell the two apart). Only an unchanged, exact re-admission runs it, and then its card is withdrawn.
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
    // A temporarily held leader keeps its batch together: the rest is not re-tried alone (that would mark a member as
    // needing his judgement only because its batch is not yet complete). The sweep re-checks the whole batch.
    if (ownerHoldKind(bots.queues.entries(id).find(row => row.id === entries[index].id)) === 'temporary') break;
  }
  // Owner rows that now wait on his answer never starve other work behind them (finished helper results, ordinary
  // messages). A temporary hold keeps its place: what waits behind it waits for the same blocker to clear.
  const refreshed = bots.queues.entries(id);
  const allTerminallyHeld = entries.every((entry) => ownerHoldKind(refreshed.find((row) => row.id === entry.id)) === 'judgement');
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
    if (!group) {
      const bot = bots.read(id), core = entry?.ownerAdmission?.core;
      const reason = bot && core && !isDeepStrictEqual(core.providerSnapshot, providerSnapshot(bot))
        ? 'Queued owner request waited across a provider switch; the saved request needs review.'
        : core && Number.isSafeInteger(core.expiresAt) && core.expiresAt <= bots.now()
          ? 'Queued owner request expired after 24 hours without starting.'
          : 'Queued owner identity changed; the saved request needs review.';
      return hold(bots, id, entry, reason);
    }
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

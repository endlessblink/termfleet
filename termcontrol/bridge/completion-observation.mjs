import { createHash } from 'node:crypto';
import path from 'node:path';
import { pendingChatQuestions } from './question-state.mjs';
import { deliveries as deliveryEntries, isWaiting, DELIVERY_BOUND_MS } from './deliveries.mjs';
import { readActions, botApproval } from './action-log.mjs';
import { exactHelperResult } from './helper-result-report.mjs';

// D102: the production source of "complete evidence" for a finished helper. Every field comes from a store that already records it
// (the chat, the durable action evidence, the action log, the helper enrollment). A kind whose store cannot prove full coverage
// stays "unknown", so the follow-up stays held; nothing is ever guessed clear.
const unknown = reason => ({ state: 'unknown', refs: [], reason });
const clear = () => ({ state: 'clear', refs: [] });
const blocked = (refs, reason) => ({ state: 'blocked', refs: [...new Set(refs)], reason });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const EVIDENCE_WINDOW = 100; // queryActionEvidence returns at most this many rows; a full page means older rows may be missing

export const HOLD_MS = Math.min(10 * 60_000, DELIVERY_BOUND_MS); // never past the delivery bound
export function createCompletionObservation(options) { return createObservation(options, false); }

/** Observation of already captured output only. Never use this to admit work. */
export function createHelperResultPreviewObservation(options) { return createObservation(options, true); }

function createObservation({ bots, automatic, now = Date.now }, readOnly) {
  return function completionObservation(botId, event) {
    try {
      const identity = event?.identity;
      if (!identity || identity.botId !== botId || identity.kind !== 'completion') return null;
      const bot = bots.read(botId);
      if (!bot?.generationId) return null;
      const enrollment = bot.helperEnrollments?.[event.enrollmentKey];
      if (!enrollment || enrollment.initializing || enrollment.unresolved) return null;
      // Work admission still requires the completed turn to be the current idle result.
      if (!readOnly && (enrollment.activeTurn || enrollment.lastResult?.turnId !== identity.turnId)) return null;
      // Historical preview requires immutable result evidence from this same enrollment,
      // even when its cursor/turn advances. It never substitutes the newer result.
      const capture = readOnly ? exactHelperResult(bot, event) : null;
      if (readOnly && (enrollment.source !== capture.receipt.source || !Number.isSafeInteger(enrollment.cursor)
        || enrollment.cursor < capture.receipt.cursor)) return null;
      const chat = bots.strictTaskChat(botId);
      // S2.68: the result belongs to the owner message that started the helper; a LATER message from Noam must not orphan it.
      const operators = chat.filter(row => row.role === 'operator');
      const started = operators.find(row => row.id === event?.parentIdentity?.ownerMessageId);
      const owner = started || operators.at(-1);
      const nextOperator = started ? operators[operators.indexOf(started) + 1] : null;
      const ownerEnd = nextOperator ? Number(nextOperator.at) || Infinity : Infinity;
      if (!owner?.id) return null;
      const ownerAt = Number(owner.at) || 0;
      const status = automatic.status?.() || {};
      const paused = status.paused !== false, draining = automatic.draining !== false;
      const cancelled = owner.deleted?.cancelled === true;

      const questionRefs = pendingChatQuestions(chat);
      const questions = questionRefs.length ? blocked(questionRefs, 'A bot or terminal question is waiting for an answer.') : clear();

      let denials = unknown('Durable denied-tool coverage is unavailable.'), deliveries = unknown('Delivery entries are unavailable.');
      const store = bots.actionEvidence;
      if (store?.queryActionEvidence) {
        // S2.24: two narrow questions instead of the newest 100 rows of every kind. A busy bot (100 of 100 rows newer than the owner's
        // message) used to make coverage "unknown" for ever and hold its helper results. A truncated narrow answer is still unknown.
        const toolRows = store.queryActionEvidence({ bot_id: botId, kind: 'tool', result_code: 'tool_permission_declined', since: ownerAt, limit: EVIDENCE_WINDOW });
        const mine = rows => rows.filter(row => Date.parse(row.created_at) >= ownerAt && Date.parse(row.created_at) <= ownerEnd);
        const since = mine(toolRows).filter(row => row.kind === 'tool');
        const complete = toolRows.length < EVIDENCE_WINDOW;
        if (complete) {
          const declined = since.filter(row => row.kind === 'tool' && row.result_code === 'tool_permission_declined').map(row => `tool:${row.action_id}`);
          // An action that needs Noam's approval and has none is also a blocker.
          const unapproved = readActions(path.join(bots.folder(botId), 'actions.jsonl'))
            .filter(a => a.at >= ownerAt && a.needsApproval && botApproval(a) === 'none').map(a => `action:${a.toolUseId || a.at}`);
          const refs = [...declined, ...unapproved];
          denials = refs.length ? blocked(refs, 'A tool was refused or an action still needs Noam\'s approval.') : clear();
        }
      }
      // Did his messages to agents arrive: the delivery entry says, and only it (deliveries.mjs). A message still under way holds a
      // finished result with its stored reason, for HOLD_MS at most (Freelance-desk 10 Nov: four results were held from 09:07 on); one
      // that ended, whichever way, holds nothing.
      const waiting = deliveryEntries(chat).filter(e => isWaiting(e) && Number(e.at) >= ownerAt && Number(e.at) <= ownerEnd && now() - Number(e.at) < HOLD_MS);
      deliveries = waiting.length ? blocked(waiting.map(e => `delivery:${e.delivery}`), [...new Set(waiting.map(e => e.reason || `A message to ${e.to || 'an agent'} is still ${e.state}.`))].join(' ')) : clear();
      const executionBlockers = { questions, denials, deliveries };
      return { version: 1, observedAt: now(), identity: { ...identity }, botGeneration: bot.generationId, ownerMessageId: owner.id,
        activeTurn: readOnly ? enrollment.activeTurn ?? null : null, paused, draining, cancelled, executionBlockers,
        ...(readOnly ? { readOnly: true, resultReceipt: structuredClone(capture.receipt) } : {}),
        sourceRevision: digest({ identity, source: enrollment.source, cursor: enrollment.cursor, owner: owner.id, chat: chat.length, executionBlockers,
          ...(readOnly ? { resultReceipt: capture.receipt, activeTurn: enrollment.activeTurn ?? null, latestTurn: enrollment.lastResult?.turnId ?? null } : {}) }) };
    } catch { return null; } // unreadable evidence is never an empty list
  };
}

import { createHash } from 'node:crypto';
import path from 'node:path';
import { pendingChatQuestions } from './continuation-review-observer.mjs';
import { readActions, botApproval } from './action-log.mjs';

// D102: the production source of "complete evidence" for a finished helper. Every field comes from a store that already records it
// (the chat, the durable action evidence, the action log, the helper enrollment). A kind whose store cannot prove full coverage
// stays "unknown", so the follow-up stays held; nothing is ever guessed clear.
const unknown = reason => ({ state: 'unknown', refs: [], reason });
const clear = () => ({ state: 'clear', refs: [] });
const blocked = (refs, reason) => ({ state: 'blocked', refs: [...new Set(refs)], reason });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const EVIDENCE_WINDOW = 100; // queryActionEvidence returns at most this many rows; a full page means older rows may be missing

export const STALE_QUEUED_MS = 10 * 60_000;
export function createCompletionObservation({ bots, automatic, now = Date.now }) {
  return function completionObservation(botId, event) {
    try {
      const identity = event?.identity;
      if (!identity || identity.botId !== botId || identity.kind !== 'completion') return null;
      const bot = bots.read(botId);
      if (!bot?.generationId) return null;
      const enrollment = bot.helperEnrollments?.[event.enrollmentKey];
      // The helper itself must have no turn running and no newer turn than the reported result.
      if (!enrollment || enrollment.initializing || enrollment.unresolved || enrollment.activeTurn
        || enrollment.lastResult?.turnId !== identity.turnId) return null; // `lastResult.blocked` only says the terminal may not be CLOSED; reading the result does not need it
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

      let denials = unknown('Durable denied-tool coverage is unavailable.'), deliveries = unknown('Durable delivery coverage is unavailable.');
      const store = bots.actionEvidence;
      if (store?.queryActionEvidence) {
        // S2.24: two narrow questions instead of the newest 100 rows of every kind. A busy bot (100 of 100 rows newer than the owner's
        // message) used to make coverage "unknown" for ever and hold its helper results. A truncated narrow answer is still unknown.
        const deliveryRows = store.queryActionEvidence({ bot_id: botId, kind: 'delivery', since: ownerAt, limit: EVIDENCE_WINDOW });
        const toolRows = store.queryActionEvidence({ bot_id: botId, kind: 'tool', result_code: 'tool_permission_declined', since: ownerAt, limit: EVIDENCE_WINDOW });
        const mine = rows => rows.filter(row => Date.parse(row.created_at) >= ownerAt && Date.parse(row.created_at) <= ownerEnd);
        const since = [...mine(deliveryRows).filter(row => row.kind === 'delivery'), ...mine(toolRows).filter(row => row.kind === 'tool')];
        const complete = deliveryRows.length < EVIDENCE_WINDOW && toolRows.length < EVIDENCE_WINDOW;
        if (complete) {
          const declined = since.filter(row => row.kind === 'tool' && row.result_code === 'tool_permission_declined').map(row => `tool:${row.action_id}`);
          // An action that needs Noam's approval and has none is also a blocker.
          const unapproved = readActions(path.join(bots.folder(botId), 'actions.jsonl'))
            .filter(a => a.at >= ownerAt && a.needsApproval && botApproval(a) === 'none').map(a => `action:${a.toolUseId || a.at}`);
          const refs = [...declined, ...unapproved];
          denials = refs.length ? blocked(refs, 'A tool was refused or an action still needs Noam\'s approval.') : clear();
          const received = new Set(since.filter(row => row.kind === 'delivery' && row.state === 'received').map(row => row.action_id));
          // Freelance-desk 10 Nov: four finished results were held from 09:07 on, because one message to a helper that never acknowledged it
          // stayed 'queued' for ever. A message in flight holds a finished result only for a while; one stuck longer than STALE_QUEUED_MS
          // stays stored (never replayed here) and no longer hides finished work from Noam.
          const waiting = since.filter(row => row.kind === 'delivery' && row.state === 'queued' && !received.has(row.action_id)
            && now() - Date.parse(row.created_at) < STALE_QUEUED_MS).map(row => `delivery:${row.action_id}`);
          deliveries = waiting.length ? blocked(waiting, 'A message to an agent is still waiting to be delivered.') : clear();
        }
      }
      const executionBlockers = { questions, denials, deliveries };
      return { version: 1, observedAt: now(), identity: { ...identity }, botGeneration: bot.generationId, ownerMessageId: owner.id,
        activeTurn: null, paused, draining, cancelled, executionBlockers,
        sourceRevision: digest({ identity, source: enrollment.source, cursor: enrollment.cursor, owner: owner.id, chat: chat.length, executionBlockers }) };
    } catch { return null; } // unreadable evidence is never an empty list
  };
}

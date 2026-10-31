import { createHash } from 'node:crypto';
import { markQuestionResolutions } from './bot-questions.mjs';

// Observation for an advisory, tools-disabled review. No execution permission is
// returned: missing coverage stays explicit even when an observed list is empty.
const unknown = reason => ({ state: 'unknown', refs: [], reason });
const present = value => typeof value === 'string' && value.trim().length > 0;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// This input is the host's strict whole-chat read, never the paginated UI view.
// Reuse explicit durable answer/resolution semantics, excluding presentation
// heuristics (withdrawn/repeated) and legacy implicit choice matching.
export function pendingChatQuestions(chat) {
  const seen = new Set(), explicit = [], terminal = [];
  for (const row of chat) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid chat row');
    if (row.role === 'bot' && row.question) {
      if (!present(row.id) || seen.has(row.id)) throw new Error('Ambiguous question identity');
      seen.add(row.id);
      const { questionResolution, ...original } = row;
      explicit.push(original);
    } else if (row.role === 'question-resolution' && seen.has(row.questionId)
      && present(row.id) && ['answered', 'dismissed', 'reopened'].includes(row.resolution)) {
      explicit.push(row);
    } else if (row.role === 'operator' && seen.has(row.answerTo) && present(row.id) && present(row.text)
      && row.deleted?.cancelled !== true && !row.from && !row.replyTo && !row.goAheadTo && !row.listTo) {
      explicit.push(row);
    } else if (row.role === 'terminal-ask' && row.settled !== true) {
      if (!present(row.id)) throw new Error('Missing terminal question identity');
      terminal.push(row.id);
    }
  }
  return [...new Set([...markQuestionResolutions(explicit)
    .filter(row => row.role === 'bot' && !row.questionResolution).map(row => row.id), ...terminal])];
}

export function createContinuationReviewObserver({ automatic, bots, currentPanes, readHelpers,
  readChat, loadItems, readLifecycle, readQuestion, now = Date.now }) {
  async function capture(botId, event) {
    try {
      if (automatic.paused !== false || automatic.draining !== false) return null;
      const identity = event?.identity;
      if (identity?.botId !== botId || identity.provider !== 'codex' || identity.kind !== 'completion'
        || event.state !== 'delivered') return null;
      const inventory = await currentPanes({ fresh: true });
      if (!inventory?.daemon || automatic.paused !== false || automatic.draining !== false) return null;
      const pane = inventory.panes.find(p => p.id === identity.paneId);
      if (!pane?.alive || pane.sleeping || pane.provider !== identity.provider || pane.sessionId !== identity.sessionId
        || pane.turn !== 'idle' || pane.producing || pane.pendingTools !== false) return null;
      const bot = bots.read(botId);
      if (!present(bot?.generationId) || bot.blocked || bot.inflight || bot.retry || bot.providerSwitch) return null;
      const helpers = readHelpers(botId);
      if (!Array.isArray(helpers)) return null;
      const creators = helpers.filter(helper => helper.paneId === pane.id && !helper.followed);
      if (creators.length !== 1 || String(creators[0].at || creators[0].startedAt || '') !== identity.incarnation) return null;
      const enrollment = bot.helperEnrollments?.[event.enrollmentKey];
      if (!enrollment?.source || enrollment.initializing || enrollment.unresolved
        || enrollment.lastResult?.turnId !== identity.turnId) return null;
      const lifecycle = readLifecycle(pane, enrollment);
      if (!lifecycle || lifecycle.unresolved || lifecycle.source !== enrollment.source || lifecycle.more
        || lifecycle.activeTurn !== null || !Number.isSafeInteger(lifecycle.cursor)
        || lifecycle.cursor !== enrollment.cursor || enrollment.lastResult.cursor !== enrollment.cursor
        || lifecycle.cursor !== lifecycle.endBoundary
        || !Array.isArray(lifecycle.completions)
        || lifecycle.completions.some(completion => completion.turnId !== identity.turnId)) return null;
      const chat = readChat(botId), items = loadItems(botId);
      if (!Array.isArray(chat) || !Array.isArray(items)) return null;
      const ownerMessageId = chat.findLast(message => message.role === 'operator')?.id;
      if (!present(ownerMessageId)) return null;
      const ownItems = items.filter(item => item.source === `bot:${botId}`);
      const questionRefs = pendingChatQuestions(chat);
      const question = await readQuestion(pane);
      if (automatic.paused !== false || automatic.draining !== false) return null;
      if (question) questionRefs.push(present(question.id) ? question.id : 'observed-terminal-question');
      const questions = questionRefs.length
        ? { state: 'blocked', refs: [...new Set(questionRefs)], reason: question
          ? 'A current terminal question or permission prompt is observed.'
          : 'An unresolved durable bot question or terminal prompt is observed.' }
        : unknown('The available question projection does not certify complete blocker coverage.');
      const executionBlockers = {
        questions,
        denials: unknown('Durable denied-tool and external approval coverage is unavailable.'),
        deliveries: unknown('Global uncertain delivery coverage is unavailable.'),
      };
      const revision = { identity, botGeneration: bot.generationId, ownerMessageId, items: ownItems,
        source: lifecycle.source, cursor: lifecycle.cursor, chatRevision: digest(chat), executionBlockers };
      return { version: 1, observedAt: now(), sourceRevision: digest(revision), identity: { ...identity },
        botGeneration: bot.generationId, ownerMessageId, items: ownItems, activeTurn: null,
        paused: false, draining: false, executionBlockers,
        reviewText: ownItems.slice(0, 64).map(item => `${item.id}: ${item.status}; ${Array.isArray(item.open) ? item.open.length : 'unknown'} open parts`).join('\n') };
    } catch { return null; } // Unreadable authority is never an empty clear list.
  }
  return async function observe(botId, event) {
    const before = await capture(botId, event);
    if (!before) return null;
    // Question discovery may await screen access. A second complete fresh sample
    // must agree; newer input/owner/disposition is never called the old result.
    const after = await capture(botId, event);
    return after && after.sourceRevision === before.sourceRevision ? after : null;
  };
}

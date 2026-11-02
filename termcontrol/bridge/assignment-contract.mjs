// The assignment contract (S2.31, PLAN-0301 incident of 2 Nov 2026). Pure decisions, so they can be replayed on real chats before any wiring.

/** What is being asked of the task: review it, change its status, implement it, check it, or just ask how it is going. */
export function operationOf(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(eta|why is (this|it) taking|how long|still working|status\?)/.test(t) || /^\s*(eta|well)\??\s*$/.test(t)) return 'status-question';
  if (/\b(move|set|mark|change)\b[^.]{0,40}\b(to |as )?(in progress|done|review|planned|blocked)\b/.test(t)) return 'status';
  if (/\b(review|assess|evaluate|look at)\b/.test(t)) return 'review';
  if (/\b(verify|check that|test that|confirm that)\b/.test(t)) return 'check';
  if (/\b(work on|implement|build|fix|create|add)\b/.test(t)) return 'implement';
  return 'unknown';
}

/**
 * What happens when a bot sends something to an agent.
 *  - an idle agent receives it, but delivery is not acceptance;
 *  - a busy agent never gets an UNRELATED instruction mixed into its running work: a new assignment is queued as its own labelled assignment, a pure status question is refused and answered from the agent's own status line;
 *  - a correction of the SAME task goes through; an explicit replacement uses the supported interruption.
 */
export function decideSend({ agentBusy, open, incoming }) {
  if (!agentBusy || !open) return { action: 'send', label: 'delivered, not accepted' };
  const sameTask = open.task && incoming.task && open.task === incoming.task;
  if (incoming.replace) return { action: 'interrupt', label: 'replacing the running assignment' };
  if (sameTask && incoming.correction) return { action: 'send', label: 'correction of the running assignment' };
  if (incoming.newRequest) return { action: 'queue', label: 'queued, not started' };
  return { action: 'refuse', reason: `the agent is busy with ${open.task} (${open.operation}); this is not a new request, so it was not mixed into that work`, answerFrom: 'agent-status' };
}

/** Evidence that counts for saying an operation on a task has STARTED: the agent accepted that same task and operation. Nothing else counts. */
export function canSayStarted({ task, operation, evidence = [] }) {
  return evidence.some((e) => e.kind === 'agent-accepted' && e.task === task && e.operation === operation);
}

export function evidenceFor({ task, operation, evidence = [] }) {
  if (canSayStarted({ task, operation, evidence })) return { started: true, gap: null };
  return { started: false, gap: `no acknowledgement from the agent for ${task} (${operation})` };
}

/** The same delivery id seen again is the same message, never a new assignment. */
export const isDuplicate = ({ seen = [], delivery }) => seen.includes(delivery);

/** One accountable owner per task; a different agent needs an explicit transfer. A restart reads the recorded owners and keeps them. */
export function claimOwner({ owners = {}, task, agent, transfer = false }) {
  const current = owners[task];
  if (!current || current === agent) return { ok: true, owner: agent };
  if (transfer) return { ok: true, owner: agent, transferredFrom: current };
  return { ok: false, owner: current, reason: `already owned by ${current}; transfer explicitly` };
}

/** A reply belongs to the assignment id it names; an unknown id is never guessed onto the newest assignment. */
export const attachReply = ({ open = [], reply }) => open.find((a) => a.id === reply?.assignmentId) || null;

/** An empty list of conflicts does not show the workflow works. */
export function workflowProof({ conflicts, exercisedWithSynthetic }) {
  if (exercisedWithSynthetic) return { proven: true };
  return { proven: false, why: conflicts ? 'conflicts exist but the workflow was not exercised' : 'no conflicts exist, so the workflow was never exercised; use isolated synthetic conflicts' };
}

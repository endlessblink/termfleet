// Stop is scoped to proven current ownership. Transport acknowledgement is never
// evidence that an agent actually stopped; no messages, Enter, close or kill.
import { isDeepStrictEqual as same } from 'node:util';
import { createHash } from 'node:crypto';
const closed = new Set(['done', 'ready', 'answered', 'context', 'dropped']);

export function planOwnedHelperStops(snapshot, facts) {
  const skipped = [], targets = [];
  if (!facts || facts.bot?.generationId !== snapshot.generationId
    || facts.bot?.coordinationReportStopId !== snapshot.stopId
    || facts.ownerMessageId !== snapshot.ownerMessageId
    || !snapshot.ownerMessageId || !Array.isArray(facts.helpers)
    || !Array.isArray(facts.items) || !Array.isArray(facts.panes) || !Array.isArray(facts.otherHelpers)) return { targets, skipped: [{ state: 'skipped-unverified', reason: 'Current owner, assignments or terminal identity unavailable.' }] };
  const latest = new Map();
  for (const helper of facts.helpers) if (helper?.paneId && (!latest.has(helper.paneId) || helper.at >= latest.get(helper.paneId).at)) latest.set(helper.paneId, helper);
  for (const helper of latest.values()) {
    if (helper.ended || helper.followed) continue;
    const skip = reason => skipped.push({ paneId: helper.paneId, state: 'skipped-unverified', reason });
    const scope = snapshot.scopes.find(scope => scope.ownerMessageId === snapshot.ownerMessageId
      && scope.issuingTurnId && helper.parentCaller?.issuingTurnId === scope.issuingTurnId
      && helper.parentCaller.generationId === snapshot.generationId
      && (!scope.claimId || helper.parentCaller.taskClaimId === scope.claimId)
      && (!scope.helper || same(scope.helper, { paneId: helper.paneId, provider: helper.provider, sessionId: helper.sessionId ?? null, at: helper.at, parentCaller: helper.parentCaller })));
    if (!scope || !Array.isArray(scope.requestIds) || !scope.requestIds.length) { skip('No exact current owner request and helper enrollment binding.'); continue; }
    if (scope.claimId) {
      const record = facts.bot.ownerAssignments?.[scope.claimId], core = record?.core;
      if (!core || !scope.coreSha256 || record.coreSha256 !== scope.coreSha256
        || createHash('sha256').update(JSON.stringify(core)).digest('hex') !== scope.coreSha256
        || core.messageId !== snapshot.ownerMessageId || core.generationId !== snapshot.generationId
        || core.issuingTurnId !== scope.issuingTurnId || !same(core.requestIds, scope.requestIds) || !same(core.helper, scope.helper)) {
        skip('Sealed delegated ownership changed.'); continue;
      }
    }
    const assigned = facts.items.filter(item => !closed.has(item.status) && item.assigned?.at(-1)?.pane === helper.paneId);
    if (!assigned.length || assigned.some(item => item.source !== `bot:${snapshot.botId}` || item.msgId !== snapshot.ownerMessageId || !scope.requestIds.includes(item.id)
      || !item.assigned.at(-1).delivery || !Number.isSafeInteger(item.assigned.at(-1).at))) { skip('Current terminal work is shared, reassigned or unverified.'); continue; }
    if (facts.otherHelpers.some(other => other?.paneId === helper.paneId && !other.ended && !other.followed)) { skip('Another bot also owns this terminal.'); continue; }
    const pane = facts.panes.find(pane => pane.id === helper.paneId);
    const sessionId = helper.sessionId || Object.entries(facts.bot.helperEnrollments || {}).flatMap(([key, value]) => {
      try { const [id, incarnation, provider, session] = JSON.parse(key); return id === helper.paneId && String(incarnation) === String(helper.at) && provider === helper.provider && !value.unresolved && !value.initializing ? [session] : []; } catch { return []; }
    }).filter(Boolean).find((session, _index, all) => all.every(other => other === session));
    if (!pane || pane.alive !== true || pane.turn !== 'working' || !sessionId || pane.sessionId !== sessionId
      || pane.provider !== helper.provider || !['claude', 'codex', 'opencode'].includes(pane.provider)) { skip('Live running session does not match its owned enrollment.'); continue; }
    targets.push({ paneId: helper.paneId, sessionId, provider: helper.provider, incarnation: helper.at,
      issuingTurnId: scope.issuingTurnId, assignments: assigned.map(item => ({ id: item.id, assignment: item.assigned.at(-1) })).sort((a,b) => a.id.localeCompare(b.id)) });
  }
  return { targets, skipped };
}

export async function interruptOwnedHelpers(snapshot, { readFacts, interrupt, record }) {
  let plan;
  try { plan = planOwnedHelperStops(snapshot, await readFacts(snapshot)); }
  catch { plan = { targets: [], skipped: [{ state: 'skipped-unverified', reason: 'Ownership observation failed.' }] }; }
  const outcomes = [...plan.skipped];
  for (const target of plan.targets) {
    let current;
    try { current = planOwnedHelperStops(snapshot, await readFacts(snapshot)).targets.find(next => same(next, target)); } catch { /* unknown refuses input */ }
    if (!current) { outcomes.push({ paneId: target.paneId, state: 'skipped-unverified', reason: 'Ownership or live session changed before interruption.' }); continue; }
    try {
      const receipt = await interrupt({ type: 'writeSession', id: target.paneId, data: '\u001b' });
      outcomes.push({ ...target, state: receipt?.ok === true ? 'interrupt-requested' : 'unconfirmed', reason: receipt?.ok === true ? 'Terminal accepted Escape; stopping is not yet confirmed.' : 'Terminal interruption acknowledgement is unavailable.' });
    } catch { outcomes.push({ ...target, state: 'unconfirmed', reason: 'Terminal interruption transport failed.' }); }
  }
  await record?.(snapshot, outcomes);
  return outcomes;
}

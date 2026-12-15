// An execution belongs to the exact waiting rows in the conversation record.
// Provider correlation is never authority to submit the work a second time.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { publishTurnResult, completeTurnPublication } from './bot-result-publication.mjs';
import { scopeOf, wakeOf } from './commitments.mjs';
import { validatePushPlan, phoneNote } from './push-delivery.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sourceIdentity = row => digest([row.id, row.role, row.origin ?? null, row.text]);
const settings = bot => ({ provider: bot.active || bot.provider, primary: bot.provider, model: (bot.active || bot.provider) === bot.provider ? bot.model || null : null, effort: bot.effort || null, cwd: bot.cwd });
const protectedTurn = (bot, slot) => Boolean(slot?.agentTask || slot?.coordination || slot?.ownerWorkflow || slot?.ownerReturnClaimId || slot?.ownerQuestionClaimId || slot?.trackOwnerAssignmentReview || slot?.eventIds?.length || bot?.inflight?.workflowScope || bot?.inflight?.ownerQuestionClaimId
  || ['accepted', 'executing'].includes(bot?.ownerTaskReturn?.state) || ['granted', 'claimed'].includes(bot?.agentTask?.helperReturn?.state)
  || Object.values(bot?.ownerAssignments || {}).some(record => ['granted', 'claimed'].includes(record.claim?.helperReturn?.state)));
const rowsOf = (bots, id) => bots.strictTaskChat(id);
const leaderOf = (bots, id, executionId) => rowsOf(bots, id).find(row => row.id === executionId && row.entry === 'waiting');
export const pendingEngineExecution = (bots, id) => rowsOf(bots, id).find(row => row.entry === 'waiting' && row.execution?.version === 1
  && (!['settled', 'revoked', 'not-dispatched'].includes(row.execution.state) || bots.read(id)?.inflight?.engineExecutionId === row.id)) || null;

function save(bots, id, leaderId, patch) {
  return bots.withChatMutation(id, () => {
    const leader = leaderOf(bots, id, leaderId);
    if (!leader?.execution) throw Error('The original execution record is missing.');
    const execution = { ...leader.execution, ...patch };
    bots.queues.change(id, leader, leader.state, { execution });
    bots.chat(id).sync();
    if (!isDeepStrictEqual(leaderOf(bots, id, leaderId)?.execution, execution)) throw Error('The execution record could not be confirmed.');
    return execution;
  });
}

export function retainEngineExecution(bots, id, error) {
  const leader = pendingEngineExecution(bots, id);
  if (!leader) return false;
  try { save(bots, id, leader.id, { uncertainty: String(error?.message || error).slice(0, 500) }); } catch { /* the obligation remains */ }
  return true;
}

function current(bots, id, execution, { allowSettledRows = false } = {}) {
  const bot = bots.read(id), slot = bots.running.get(id);
  if (!bot || bot.paused || bot.generationId !== execution.generationId || (bot.coordinationReportStopId ?? null) !== execution.stopId
    || !isDeepStrictEqual(settings(bot), execution.settings) || protectedTurn(bot, slot)
    || bot.inflight?.issuingTurnId !== execution.issuingTurnId || bot.inflight?.engineExecutionId !== execution.id
    || (bot.sessions?.codex && bot.sessions.codex !== execution.threadId)) return false;
  const rows = rowsOf(bots, id);
  if (!execution.entryIds.every(entryId => rows.some(row => row.id === entryId && row.entry === 'waiting' && row.executionId === execution.id
    && (['taken', 'running'].includes(row.state) || allowSettledRows && (row.state === 'answered' || row.state === 'held'
      && (execution.publication?.disposition === 'held' || rows.some(next => next.correctionOf?.includes(entryId)))))))) return false;
  return execution.sources.every(source => rows.some(row => row.id === source.id && sourceIdentity(row) === source.digest));
}

function retireRevoked(bots, id, execution) {
  const bot = bots.read(id), rows = rowsOf(bots, id);
  const reason = !bot || bot.generationId !== execution.generationId ? 'bot generation changed'
    : (bot.coordinationReportStopId ?? null) !== execution.stopId ? 'stopped'
    : !isDeepStrictEqual(settings(bot), execution.settings) ? 'provider settings changed'
    : execution.sources.some(source => !rows.some(row => row.id === source.id && sourceIdentity(row) === source.digest)) ? 'source changed or deleted'
    : rows.some(row => execution.entryIds.includes(row.id) && row.state === 'cancelled') ? 'request cancelled' : null;
  if (!reason) return false;
  bots.withChatMutation(id, () => {
    for (const row of rows.filter(row => execution.entryIds.includes(row.id) && row.executionId === execution.id && ['taken', 'running'].includes(row.state))) {
      bots.queues.change(id, row, 'cancelled', { reason }); bots.queues.mine.delete(row.id);
    }
    save(bots, id, execution.id, { state: 'revoked', reason });
    const fresh = bots.read(id);
    if (fresh?.inflight?.engineExecutionId === execution.id && fresh.inflight.issuingTurnId === execution.issuingTurnId) {
      delete fresh.inflight; bots.write(fresh, { durable: true });
    }
  });
  return true;
}

function reopenPrepared(bots, id, execution) {
  const bot = bots.read(id), rows = rowsOf(bots, id);
  if (!bot || bot.paused || protectedTurn(bot, bots.running.get(id)) || bot.generationId !== execution.generationId
    || (bot.coordinationReportStopId ?? null) !== execution.stopId || !isDeepStrictEqual(settings(bot), execution.settings)
    || bot.inflight && bot.inflight.issuingTurnId !== execution.issuingTurnId
    || !execution.entryIds.every(entryId => rows.some(row => row.id === entryId && ['open', 'taken', 'running'].includes(row.state) && (!row.executionId || row.executionId === execution.id)))
    || execution.sources.some(source => !rows.some(row => row.id === source.id && sourceIdentity(row) === source.digest))) return false;
  // The final dispatched fence was never persisted, so the engine was forbidden
  // to send. Reopen these same rows; no replacement text or queue entry exists.
  bots.withChatMutation(id, () => {
    for (const row of rows.filter(row => execution.entryIds.includes(row.id))) {
      bots.queues.change(id, row, 'open', { executionId: null }); bots.queues.mine.delete(row.id);
    }
    const fresh = bots.read(id);
    if (fresh.inflight?.issuingTurnId === execution.issuingTurnId) { delete fresh.inflight; bots.write(fresh, { durable: true }); }
    save(bots, id, execution.id, { state: 'not-dispatched' });
  });
  return true;
}

/** Only the engine invokes these hooks; one-shot and protected workflows stay unchanged. */
export function engineExecutionHooks(bots, id, runner, slot) {
  const initial = bots.read(id), entries = bots.queues.inHand(id);
  if (runner.provider !== 'codex' || !slot || !entries.length || entries.some(row => row.correctionOf) || slot.echo?.length || protectedTurn(initial, slot)) return undefined;
  const sources = rowsOf(bots, id), sourceIds = [...new Set(entries.map(row => row.of || row.cause?.of).filter(Boolean))];
  if (sourceIds.some(sourceId => !sources.some(row => row.id === sourceId))) return undefined;
  const snapshot = { generationId: initial.generationId, stopId: initial.coordinationReportStopId ?? null, settings: settings(initial),
    sources: sourceIds.map(sourceId => ({ id: sourceId, digest: sourceIdentity(sources.find(row => row.id === sourceId)) })) };
  let executionId;
  return {
    prepared: ({ threadId, clientId }) => {
      const bot = bots.read(id);
      if (bots.running.get(id) !== slot || bot?.paused || bot?.generationId !== snapshot.generationId
        || (bot.coordinationReportStopId ?? null) !== snapshot.stopId || !isDeepStrictEqual(settings(bot), snapshot.settings)) throw Error('The original request changed before dispatch.');
      executionId = entries[0].id;
      const execution = { version: 1, id: executionId, state: 'preparing', ...snapshot, threadId, clientId,
        issuingTurnId: slot.turnId, entryIds: entries.map(row => row.id), requestIds: [...slot.requestIds],
        publicationKey: `engine:${snapshot.generationId}:${slot.turnId}`, startedAt: slot.startedAt,
        cause: slot.cause, echo: slot.echo || [], tookOrigin: entries.some(row => row.of && row.of === slot.cause?.of) };
      bots.withChatMutation(id, () => {
        const present = rowsOf(bots, id);
        if (entries.some(entry => !present.some(row => row.id === entry.id && row.state === 'running' && row.words === entry.words && !row.executionId))) throw Error('The exact waiting batch changed before dispatch.');
        bots.queues.change(id, entries[0], entries[0].state, { executionId, execution });
        for (const entry of entries.slice(1)) bots.queues.change(id, entry, entry.state, { executionId });
        bots.chat(id).sync();
        bot.inflight = { ...bot.inflight, engineExecutionId: executionId };
        if (bots.write(bot, { durable: true }) !== true || !isDeepStrictEqual(leaderOf(bots, id, executionId)?.execution, execution)
          || !current(bots, id, execution)) throw Error('The dispatched request identity could not be confirmed.');
        save(bots, id, executionId, { state: 'dispatched' });
      });
    },
    accepted: ({ threadId, clientId, turnId }) => {
      const execution = leaderOf(bots, id, executionId)?.execution;
      if (!execution || execution.threadId !== threadId || execution.clientId !== clientId || (execution.turnId && execution.turnId !== turnId)) throw Error('The accepted turn does not match the original request.');
      save(bots, id, executionId, { turnId });
    },
  };
}

/** Check and append under the same lock, including RecordChat's pending inbox. */
export function appendExecutionReply(bots, id, execution, slot, message) {
  if (!execution) return bots.appendTaskQuestion(id, slot, message);
  return bots.withChatMutation(id, () => {
    const previous = rowsOf(bots, id).find(row => row.enginePublication === execution.publicationKey);
    if (previous) return previous;
    if (!current(bots, id, execution)) throw Error('The original request no longer permits this reply.');
    const row = bots.appendTaskQuestion(id, slot, { ...message, enginePublication: execution.publicationKey });
    bots.chat(id).sync();
    if (!row || !rowsOf(bots, id).some(saved => saved.id === row.id && saved.enginePublication === execution.publicationKey)) throw Error('The recovered reply could not be confirmed.');
    return row;
  });
}

export function prepareExecutionPublication(bots, id, execution, context) {
  const previous = leaderOf(bots, id, execution.id)?.execution.publication;
  if (previous) return previous;
  const target = bots.commitments.target(id, { wake: context.texts.map(wakeOf).find(Boolean), scope: scopeOf(context.cause, rowsOf(bots, id)) });
  return save(bots, id, execution.id, { publication: { disposition: context.held ? 'held' : context.silent ? 'silent' : 'reply',
    context, wakeNumber: (target?.wakes || 0) + 1, tail: 'pending' } }).publication;
}

export function queueExecutionNotice(bots, id, execution, note) {
  const bestEffort = () => { try { const result = bots.notify(note); result?.catch?.(() => {}); } catch { /* legacy embedding has no durable contract */ } };
  if (!execution) { bestEffort(); return; }
  let publication = leaderOf(bots, id, execution.id)?.execution.publication;
  // An old attempt may already have reached a phone. It has no recipient plan
  // and cannot be converted into permission to submit again.
  if (publication.notice === 'attempted' || ['legacy-attempted', 'queued'].includes(publication.notice?.state)) return;
  const durable = ['durableVersion', 'prepare', 'enqueue', 'receipt'].some(key => key in bots.notify);
  if (!durable) {
    save(bots, id, execution.id, { publication: { ...publication, notice: { state: 'legacy-attempted', receipt: null } } });
    bestEffort(); return;
  }
  if (bots.notify.durableVersion !== 1 || ['prepare', 'enqueue', 'receipt'].some(key => typeof bots.notify[key] !== 'function'))
    throw Error('Durable notification adapter is incomplete.');
  const source = { key: execution.publicationKey, botId: id, generationId: execution.generationId, stopId: execution.stopId };
  let plan = publication.notice?.plan;
  if (!plan) {
    plan = bots.notify.prepare(note, source);
    validatePushPlan(plan);
    // The phone words the note in plain Hebrew (design ג), so compare with that wording.
    const worded = phoneNote(note);
    if (!isDeepStrictEqual(plan.source, source) || plan.title !== worded.title
      || plan.body !== worded.body || plan.kind !== worded.kind || plan.url !== note.url || plan.force !== false)
      throw Error('Notification plan does not match the original publication.');
    save(bots, id, execution.id, { publication: { ...publication, notice: { state: 'pending', plan } } });
    publication = leaderOf(bots, id, execution.id).execution.publication;
    if (!isDeepStrictEqual(publication.notice.plan, plan)) throw Error('Notification plan readback failed.');
  }
  validatePushPlan(plan);
  if (!isDeepStrictEqual(plan.source, source)) throw Error('Notification source identity changed.');
  const expected = { version: 1, kind: 'push-queue-acceptance', storeId: plan.storeId, noticeId: plan.id,
    planDigest: plan.digest, recipients: plan.recipients.length, queued: true };
  const accepted = bots.notify.enqueue(plan), confirmed = bots.notify.receipt(plan);
  if (!isDeepStrictEqual(accepted, expected) || !isDeepStrictEqual(confirmed, expected)) throw Error('Notification acceptance receipt is unconfirmed.');
  save(bots, id, execution.id, { publication: { ...publication, notice: { state: 'queued', plan, receipt: confirmed } } });
}

export function finishExecutionPublication(bots, id, execution) {
  const latest = leaderOf(bots, id, execution.id)?.execution;
  if (!latest?.publication) throw Error('The publication continuation is missing.');
  if (latest.publication.tail === 'done') return;
  completeTurnPublication.call(bots, { ...latest.publication.context, execution: latest });
  save(bots, id, execution.id, { publication: { ...leaderOf(bots, id, execution.id).execution.publication, tail: 'done' } });
}

function settle(bots, id, execution) {
  bots.withChatMutation(id, () => {
    const publication = leaderOf(bots, id, execution.id)?.execution.publication;
    if (publication?.tail !== 'done') throw Error('The publication continuation is still owed.');
    if (publication.disposition === 'reply' && !rowsOf(bots, id).some(row => row.enginePublication === execution.publicationKey)) throw Error('The original reply has not been published.');
    if (publication.disposition === 'held' && !rowsOf(bots, id).some(row => row.correctionOf?.some(entryId => execution.entryIds.includes(entryId)))) throw Error('The held answer has no durable correction obligation.');
    for (const row of rowsOf(bots, id).filter(row => execution.entryIds.includes(row.id))) {
      if (row.executionId !== execution.id) throw Error('The execution batch changed before settlement.');
      if (['taken', 'running'].includes(row.state)) bots.queues.change(id, row, 'answered');
      bots.queues.mine.delete(row.id);
    }
    save(bots, id, execution.id, { state: 'settled' });
    bots.chat(id).sync();
    const bot = bots.read(id);
    if (bot?.inflight?.engineExecutionId === execution.id && bot.inflight.issuingTurnId === execution.issuingTurnId) {
      delete bot.inflight; bots.write(bot, { durable: true });
    }
  });
}

/** Returns true when this result belongs to durable engine execution. */
export function finishEngineExecution(bots, id, result, context) {
  const leader = pendingEngineExecution(bots, id);
  if (!leader) return false;
  let execution = leader.execution;
  if (!current(bots, id, execution, { allowSettledRows: execution.publication?.disposition === 'held' || execution.publication?.tail === 'done' })) return true;
  if (result?.error || result?.killed || result?.stopped || result?.enginePending || result?.limit) {
    save(bots, id, execution.id, { uncertainty: String(result.error || 'The original outcome is not confirmed.').slice(0, 500) });
    return true;
  }
  execution = save(bots, id, execution.id, { result: { text: result?.text || '', error: null }, uncertainty: null });
  const published = rowsOf(bots, id).some(row => row.enginePublication === execution.publicationKey);
  if (!published && !execution.publication) publishTurnResult.call(bots, { ...context, id, result: execution.result, execution });
  else if (!published && execution.publication?.disposition === 'reply') publishTurnResult.call(bots, { ...context, id, result: execution.result, execution });
  else finishExecutionPublication(bots, id, execution);
  settle(bots, id, execution);
  return true;
}

/** Recreate only observation/publication; never recreate caller tokens or turn/start. */
export function resumeEngineExecution(bots, id) {
  const leader = pendingEngineExecution(bots, id);
  if (!leader) return false;
  let execution = leader.execution;
  if (retireRevoked(bots, id, execution)) return false;
  if (execution.state === 'preparing') return !reopenPrepared(bots, id, execution);
  // A crash can land after the rejected draft's exact replacement was saved
  // but before the publication disposition. That replacement owns the debt.
  if (leader.state === 'held' && !execution.publication && execution.entryIds.every(entryId => rowsOf(bots, id).some(row => row.correctionOf?.includes(entryId)))
    && current(bots, id, execution, { allowSettledRows: true })) {
    execution = save(bots, id, execution.id, { publication: { disposition: 'held', tail: 'done' } });
    settle(bots, id, execution); return false;
  }
  if (execution.state === 'settled') {
    if (current(bots, id, execution, { allowSettledRows: true })) settle(bots, id, execution);
    return Boolean(pendingEngineExecution(bots, id));
  }
  if (!current(bots, id, execution, { allowSettledRows: execution.publication?.disposition === 'held' || execution.publication?.tail === 'done' })) return true;
  if (bots.running.has(id) || bots.closing) return true;
  bots.engineReadbackAt ||= new Map();
  if ((bots.engineReadbackAt.get(id) || 0) > bots.now()) return true;
  bots.engineReadbackAt.set(id, bots.now() + 30_000);
  const entries = rowsOf(bots, id).filter(row => execution.entryIds.includes(row.id));
  const slot = { startedAt: execution.startedAt, turnId: execution.issuingTurnId, requestIds: execution.requestIds,
    eventIds: [], cause: execution.cause, echo: execution.echo, task: entries.map(row => row.words).join('\n\n'), steps: [], said: [], activity: 'Checking the original result' };
  bots.running.set(id, slot);
  for (const entry of entries) bots.queues.mine.add(entry.id);
  const context = { texts: entries.map(row => row.words || ''), eventIds: [], echo: execution.echo, cause: execution.cause, tookOrigin: execution.tookOrigin, issuingQuestionSlot: slot };
  (async () => {
    try {
      if (rowsOf(bots, id).some(row => row.enginePublication === execution.publicationKey)) { finishExecutionPublication(bots, id, execution); settle(bots, id, execution); return; }
      let result = execution.result;
      if (!result) {
        const bot = bots.read(id);
        result = await bots.run({ ...bot, provider: 'codex', model: execution.settings.model }, '', {
          bins: bots.bins, logPath: path.join(bots.folder(id), 'last-recovery.log'),
          engineRecovery: { threadId: execution.threadId, clientId: execution.clientId, turnId: execution.turnId },
          engineExecution: { accepted: identity => {
            if (identity.threadId !== execution.threadId || identity.clientId !== execution.clientId || execution.turnId && identity.turnId !== execution.turnId) throw Error('The recovered provider identity changed.');
            save(bots, id, execution.id, { turnId: identity.turnId });
          } },
          onStart: stop => { if (bots.running.get(id) === slot) slot.stop = stop; },
        });
      }
      if (bots.running.get(id) === slot) finishEngineExecution(bots, id, result, context);
    } catch (error) {
      try { save(bots, id, execution.id, { uncertainty: String(error.message || error).slice(0, 500) }); } catch { /* retain the original obligation */ }
    } finally {
      if (bots.running.get(id) === slot) bots.running.delete(id);
      if (!pendingEngineExecution(bots, id) && bots.queues.get(id).length && !bots.closing) bots.drain(id);
    }
  })();
  return true;
}

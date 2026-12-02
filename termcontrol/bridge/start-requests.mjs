// One canonical start-request row, from admission through its original result.
import { pendingChatQuestions } from "./question-state.mjs";
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { loadLedger } from './requirements.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sourceDigest = row => digest([row.id, row.role, row.origin ?? null, row.text, row.from ?? null, row.deleted === true]);
const callerIdentity = caller => ({ provider: caller.provider ?? null, sessionId: caller.sessionId ?? null, receiptRef: caller.callerReceiptRef ?? null });
const context = bot => ({ provider: bot.provider, active: bot.active || bot.provider, model: bot.model ?? null,
  effort: bot.effort ?? null, cwd: bot.cwd, revision: bot.ownerAuthorityRevision ?? 0 });
const protectedTurn = slot => Boolean(slot?.coordination || slot?.agentTask || slot?.ownerWorkflow || slot?.ownerReturnClaimId || slot?.ownerQuestionClaimId);
const requestSource = row => ({ id: row.id, source: row.source, msgId: row.msgId, words: row.words, assigned: row.assigned });
const startRow = (bots, id, entryId) => bots.strictTaskChat(id).find(row => row.id === entryId && row.role === 'start-request' && !row.entry);

function originalAuthority(bots, id, bot, slot, caller, requestIds) {
  if (!slot || slot.turnId !== caller.issuingTurnId || protectedTurn(slot) || caller.workflowScope) return null;
  const rows = bots.strictTaskChat(id), ids = [...new Set([slot.cause?.of,
    ...bots.queues.inHand(id).map(row => row.of || row.cause?.of)].filter(Boolean))];
  const sources = ids.map(sourceId => rows.find(row => row.id === sourceId));
  if (!sources.length || sources.some(row => !row)) return null;
  const items = loadLedger({ dir: bots.reqDir() }).items;
  if (requestIds.some(requestId => !items.has(requestId))) return null;
  return { version: 1, generationId: bot.generationId, turnId: slot.turnId,
    stopId: bot.coordinationReportStopId ?? null, context: context(bot), caller: callerIdentity(caller), cause: slot.cause,
    ownerMessageId: rows.findLast(row => row.role === 'operator' && row.origin === 'owner')?.id ?? null,
    sources: sources.map(row => ({ id: row.id, digest: sourceDigest(row) })), requestIds,
    requirements: requestIds.map(requestId => requestSource(items.get(requestId))) };
}

function authorityCurrent(bots, caller, row) {
  const id = caller.botId, bot = bots.read(id), slot = bots.running.get(id), authority = row.launchAuthority;
  if (!authority || !bot || !slot || slot.cancelled || bots.closing || bot.paused || bot.blocked || bot.providerSwitch || bot.failedProviderSwitch
    || protectedTurn(slot) || caller.workflowScope || slot.turnId !== authority.turnId || caller.issuingTurnId !== authority.turnId
    || caller.generationId !== authority.generationId || bot.generationId !== authority.generationId
    || (bot.coordinationReportStopId ?? null) !== authority.stopId || !isDeepStrictEqual(context(bot), authority.context)
    || !isDeepStrictEqual(callerIdentity(caller), authority.caller)) return false;
  const rows = bots.strictTaskChat(id);
  if (!authority.sources.every(source => rows.some(item => item.id === source.id && sourceDigest(item) === source.digest))
    || (rows.findLast(item => item.role === 'operator' && item.origin === 'owner')?.id ?? null) !== authority.ownerMessageId
    || pendingChatQuestions(rows).length || !isDeepStrictEqual(slot.cause, authority.cause)) return false;
  const items = loadLedger({ dir: bots.reqDir() }).items;
  return authority.requirements.every(source => bots.hisRequest(id, source.id) && isDeepStrictEqual(requestSource(items.get(source.id) || {}), source));
}

/** The existing admission remains compatible; only newly observed original turns get an authority snapshot. */
export function askStart(bots, caller, request) {
  if (!bots.read(caller?.botId)) return { ok: false, reason: 'That bot no longer exists.' };
  return bots.withChatMutation(caller.botId, () => askRecorded(bots, caller, request));
}
  /** One start, one entry: asked, then started or refused with its reason. Never drawn; the bot says the reason in its own words. */
function askRecorded(bots, caller, { form = 'task', provider = null, project = null, cwd = null, why = null, task = null, requestIds = [] } = {}) {
    const id = caller?.botId, bot = bots.read(id), slot = bots.running.get(id);
    if (!bot) return { ok: false, reason: 'That bot no longer exists.' };
    const text = (value, n) => typeof value === 'string' && value ? value.slice(0, n) : null;
    // TF-217 (Noam: an old request is never resumed blindly): the turn's stored cause decides; flows with their own scope keep it.
    const ids = Array.isArray(requestIds) ? [...new Set(requestIds.map(String).filter((x) => /^R-\d+$/.test(x)))] : [];
    const cause = slot && !slot.coordination && !slot.agentTask && !slot.ownerWorkflow ? slot.cause || { kind: 'none' } : null;
    const stale = cause?.kind === 'message' && ids.length ? bots.staleFindings(id, ids, text(cwd, 400) || bot.cwd) : null;
    const launchAuthority = form === 'task' ? originalAuthority(bots, id, bot, slot, caller, ids) : null;
    const entry = bots.append(id, { role: 'start-request', text: '', state: 'asked', ...(ids.length ? { requestIds: ids } : {}), ...(stale ? { stale } : {}), ...(launchAuthority ? { launchAuthority } : {}), form: text(form, 20), provider: text(provider, 20), project: text(project, 120), cwd: text(cwd, 400), why: text(why, 400), turnId: caller.issuingTurnId || null });
    // Send door, step 3 (approved desktop release, 26 Nov): continue, never replace. A request a helper already worked on goes back to
    // that helper; a new one starts only when continuing it was tried and refused, and then it carries why.
    const prior = form === 'own-words' ? null : bots.continueFirst(id, ids);
    bots.handOffs.begin(id, { state: 'asked', kind: 'new', startId: entry.id, task: text(task, 200) || '', ...(cause ? { for: cause } : {}), ...(prior?.couldNot ? { couldNotContinue: prior.couldNot } : {}) });
    let reason = null;
    if (caller.issuingTurnId && (!slot || slot.turnId !== caller.issuingTurnId || slot.cancelled)) reason = 'This turn was stopped or is over.';
    else if (cause?.kind === 'none') reason = 'Nothing was started: this turn was not started by a message of Noam or by one of his routines. You may read and report; new work waits for his word.';
    else if (cause?.kind === 'routine' && ids.length) reason = "Nothing was started: this turn belongs to a routine, which may start only its own job, not work on Noam's requests. Say what you found; he decides when he writes.";
    else if (cause?.kind === 'message' && ids.some((x) => !bots.hisRequest(id, x))) reason = 'Nothing was started: name only open requests of Noam from this chat.';
    else if (cause && cause.kind !== 'message' && form === 'own-words') reason = 'Nothing was started: a start in his own words needs a turn started by his message.';
    else if (prior?.pane) reason = `Nothing was started: a helper already worked on this request. Continue it: termfleet-team send ${prior.pane} "<the next step>" --req ${ids.join(',')}. A new helper starts only if continuing it is refused.`;
    // A start from his own words is his authority alone: it waits for his open questions and approvals, his newer message and a pause.
    else if (form === 'own-words') {
      let open = null; try { open = pendingChatQuestions(bots.strictTaskChat(id)); } catch { reason = 'His open questions could not be read.'; }
      if (open?.length) reason = 'A question or approval is still waiting for Noam.';
      else if (bot.paused === true) reason = 'This bot is paused.';
      else if (bots.queues.get(id)?.length || bots.sides.get(id)?.pending?.length) reason = 'A newer message from Noam is waiting.';
    }
    if (reason) { bots.settleStart(id, { id: entry.id, state: 'refused', reason }); return { ok: false, id: entry.id, reason }; }
    return { ok: true, id: entry.id, ...(stale ? { stale } : {}) };
  }

/** Retention only: this neither dispatches nor extends the caller's original-turn authority. */
export function prepareStart(bots, caller, { id: entryId, request, task, why } = {}) {
  const id = caller?.botId;
  if (!bots.read(id)) return { ok: false, reason: 'That bot no longer exists.' };
  try {
    return bots.withChatMutation(id, () => {
      const row = startRow(bots, id, entryId), slot = bots.running.get(id);
      if (!row || row.state !== 'asked' || row.pane || row.turnId !== caller.issuingTurnId || !slot || slot.turnId !== row.turnId || slot.cancelled)
        return { ok: false, reason: 'The original start is no longer available.' };
      if (row.launchIntent && (!isDeepStrictEqual(row.launchIntent.request, request) || row.launchIntent.task !== task || row.launchIntent.why !== why))
        return { ok: false, reason: 'The exact launch intent is immutable.' };
      if (row.launchAuthority && (caller.workflowScope || protectedTurn(slot)))
        return { ok: false, reason: 'The original start authority changed.' };
      // Scoped, owner-assignment, handover and resume flows retain their separate contracts.
      if (row.form !== 'task' || caller.workflowScope || protectedTurn(slot))
        return { ok: true, retained: false, id: entryId, launchId: request?.requestId };
      if (!authorityCurrent(bots, caller, row)) return { ok: false, reason: 'The original start authority changed.' };
      if (!request || typeof request !== 'object' || Array.isArray(request) || ![1, 2, 3].includes(request.version))
        return { ok: false, reason: 'Exact launch details are required.' };
      if (request.version !== 1 || request.kind || request.resume || request.replace || request.provider !== 'codex')
        return { ok: true, retained: false, id: entryId, launchId: request.requestId };
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(request.requestId || '')
        || !['model', 'effort', 'cwd', 'task'].every(key => typeof request[key] === 'string' && request[key].trim())
        || !path.isAbsolute(request.cwd) || typeof task !== 'string' || !task.trim() || typeof why !== 'string' || !why.trim()
        || !Number.isSafeInteger(request.createdAt) || request.createdAt <= 0 || Buffer.byteLength(JSON.stringify({ request, task, why })) > 512 * 1024)
        return { ok: false, reason: 'Exact launch details are required.' };
      if (bots.strictTaskChat(id).some(other => other.id !== entryId && other.launchIntent?.launchId === request.requestId))
        return { ok: false, reason: 'That launch identity already belongs to another start.' };
      const intent = { version: 1, launchId: request.requestId, task, why, request: structuredClone(request), authority: row.launchAuthority };
      if (row.launchIntent && !isDeepStrictEqual(row.launchIntent, intent)) return { ok: false, reason: 'The exact launch intent is immutable.' };
      if (!row.launchIntent) bots.chat(id).replace(entryId, entry => ({ ...entry, launchIntent: intent }));
      bots.chat(id).sync();
      // FileChat replaces by rename; its parent directory must also reach disk.
      const directory = fs.openSync(bots.folder(id), 'r');
      try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
      if (!isDeepStrictEqual(startRow(bots, id, entryId)?.launchIntent, intent) || !authorityCurrent(bots, caller, row))
        return { ok: false, reason: 'The exact launch intent could not be confirmed.' };
      return { ok: true, retained: true, id: entryId, launchId: intent.launchId };
    });
  } catch { return { ok: false, reason: 'The exact launch intent could not be saved.' }; }
}

  /** The first started or refused stands. `asked` may be given again to add where it is reserved. */
export function settleStart(bots, id, { id: entryId, state, reason = null, pane = null, assignmentId = null }) {
    if (!['asked', 'started', 'refused'].includes(state) || !bots.read(id)) return false;
    return bots.withChatMutation(id, () => {
      const row = bots.messages(id).findLast((m) => m.id === entryId && m.role === 'start-request' && !m.entry);
      if (!row || row.state !== 'asked') return false;
      const work = bots.handOffs.all(id).find((e) => e.startId === entryId);
      if (work && (state !== 'asked' || pane)) bots.handOffs.set(id, work.id, state, { ...(pane ? { pane: String(pane).slice(0, 200) } : {}), ...(reason && state === 'refused' ? { reason: String(reason).slice(0, 600) } : {}) });
      bots.chat(id).replace(entryId, (entry) => ({ ...entry, state, ...(state === 'asked' ? {} : { settledAt: bots.now() }), ...(reason ? { reason: String(reason).slice(0, 600) } : {}), ...(pane ? { pane: String(pane).slice(0, 200) } : {}), ...(assignmentId ? { assignmentId: String(assignmentId).slice(0, 80) } : {}) }));
      return true;
    });
  }

  /** A keeper-verified start is started once the keeper's own receipt is seen. */
export function settleVerifiedStarts(bots, id) {
    const bot = bots.read(id);
    for (const [assignmentId, record] of Object.entries(bot?.ownerAssignments || {})) {
      const pane = record.launchObservation?.nativeReceipt?.paneId;
      if (!pane) continue;
      const row = bots.messages(id).findLast((m) => m.role === 'start-request' && m.assignmentId === assignmentId && m.state === 'asked');
      if (row) bots.settleStart(id, { id: row.id, state: 'started', pane });
    }
  }

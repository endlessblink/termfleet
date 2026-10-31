import { createHash, randomUUID } from 'node:crypto';
import { prepareContinuationFiles } from './continuation-file-authority.mjs';
import { dispositionRevision, prepareContinuationReview } from './continuation-review-authority.mjs';
import { projectInteractiveQuestions } from './interactive-questions.mjs';
import { loadStrictRequirementsLedger } from './bot-requirements-command.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** A strict host chat reader must reject malformed/unavailable saved rows. */
export function canResumeFileContinuationOwner({ bots, id, result, paused, draining, readChat }) {
  try {
    if (!result?.newOwnerMessageId || !Array.isArray(result.newOwnerQueue) || !result.newOwnerQueue.length
      || paused || draining || bots.running.has(id)
      || JSON.stringify(bots.queues.get(id)) !== JSON.stringify(result.newOwnerQueue)
      || JSON.stringify(bots.read(id)?.queued) !== JSON.stringify(result.newOwnerQueue)) return false;
    const rows = readChat(id);
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) return false;
    return rows.findLast(row => row.role === 'operator')?.id === result.newOwnerMessageId;
  } catch { return false; }
}

/** Host-only effect lane. The observer and grant lookup must be authoritative
 * fresh reads; callers cannot supply snapshots or grant descriptors to execute.
 * A persisted claim consumes this event even when a process crashes or fails.
 */
export function createFileContinuationRunner({ bots, observe, findGrant, run, providerGate, now = Date.now, pollMs = 100 }) {
  return { async execute(id, eventId) {
    if (bots.closing || bots.running.has(id) || bots.continuationReviews?.has(id)) return { state: 'refused', reasonCode: 'unsettled-work' };
    let cancelled = false, claimId = null, persisted = false, timer, reasonCode = 'admission-unavailable';
    const fail = code => { reasonCode = code; throw Error('File continuation admission refused.'); };
    const slot = { kind: 'continuation-files', restrictedFileContinuation: true,
      stop() { cancelled = true; try { slot.stopProcess?.(); } catch { /* cancellation stays sticky */ } } };
    // Only Bots.send may stamp this host slot after saving a fresh owner message.
    // Consumers must revalidate it and pause state before draining that new work.
    const outcome = state => ({ state, ...(state === 'refused' ? { reasonCode } : {}), ...(typeof slot.newOwnerMessageId === 'string' && slot.newOwnerMessageId
      ? { newOwnerMessageId: slot.newOwnerMessageId, ...(Array.isArray(slot.newOwnerQueue) ? { newOwnerQueue: structuredClone(slot.newOwnerQueue) } : {}) } : {}) });
    bots.running.set(id, slot); // reserve before any asynchronous host lookup
    const current = () => {
      let bot; try { bot = bots.read(id); } catch { fail('storage-unavailable'); }
      const event = bot?.helperEvents?.[eventId];
      const side = bots.sides?.get(id);
      if (bot && (bot.provider !== 'claude' || (bot.active && bot.active !== 'claude'))) fail('unsupported-provider');
      if (cancelled || bots.closing || bots.running.get(id) !== slot || bots.continuationReviews?.has(id)
        || !bot || bot.provider !== 'claude' || (bot.active && bot.active !== 'claude')
        || bot.blocked || bot.inflight || bot.retry || bot.providerSwitch || bot.failedProviderSwitch
        || bot.queued?.length || bots.queues?.get(id)?.length || side?.busy || side?.pending?.length
        || event?.state !== 'delivered' || (claimId && (event.fileContinuation?.claimId !== claimId
          || event.fileContinuation.state !== 'claimed' || event.fileContinuation.key !== slot.key || event.fileContinuation.attempts !== 1))
        || (bot.unresolvedHelperTurns || []).some(turn => turn.eventIds?.includes(eventId))) fail('unsettled-work');
      let messages; try { messages = bots.messages(id); } catch { fail('storage-unavailable'); }
      if (projectInteractiveQuestions(messages).some(question => question.status === 'pending')
        || messages.some(message => message.role === 'terminal-ask' && !message.settled)) fail('pending-question');
      const owner = messages.findLast(message => message.role === 'operator' && !message.deleted);
      return { bot, event, owner, localRevision: hash({ provider: bot.provider, active: bot.active, cwd: bot.cwd, job: bot.job, rules: bot.rules, owner }) };
    };
    const prepare = async () => {
      const before = current();
      let observed; try { observed = await observe(id, before.event); } catch { fail('paused-or-unavailable-observation'); }
      try { prepareContinuationReview(before.event, observed, { now: now() }); } catch { fail('paused-or-unavailable-observation'); }
      let grant; try { grant = await findGrant(id, before.event, before.owner, observed); } catch { fail('original-scope-unavailable'); }
      const fresh = current();
      if (before.localRevision !== fresh.localRevision) fail('authority-changed');
      if (observed.cancelled !== false || ['questions', 'denials', 'deliveries'].some(kind => observed.executionBlockers[kind].state !== 'clear')) fail('paused-or-unavailable-observation');
      let prepared; try { prepared = prepareContinuationFiles(fresh.event, observed, grant, fresh.owner, { now: now() }); } catch { fail('original-scope-unavailable'); }
      let revision; try { revision = dispositionRevision([...loadStrictRequirementsLedger(bots.reqDir()).items.values()], id); }
      catch (error) { fail(error.code === 'requirements_authority_quarantined' ? 'historical-authority-quarantined' : 'storage-unavailable'); }
      if (fresh.bot.generationId !== prepared.botGeneration || fresh.owner?.id !== prepared.ownerMessageId
        || revision !== prepared.dispositionRevision) fail('authority-changed');
      return { ...fresh, prepared };
    };
    const settle = (state, result) => {
      const bot = bots.read(id), event = bot?.helperEvents?.[eventId];
      if (event?.fileContinuation?.claimId !== claimId || event.fileContinuation.state !== 'claimed'
        || event.fileContinuation.key !== slot.key || event.fileContinuation.attempts !== 1) return outcome('stale');
      Object.assign(event.fileContinuation, { state, finishedAt: now(), ...(result ? { report: { visibility: 'internal',
        verification: 'unverified', text: String(result.text || '').slice(0, 12000) } } : {}) });
      bots.writeHelperState(bot);
      return outcome(state);
    };
    try {
      const first = await prepare();
      if (first.event.fileContinuation) { reasonCode = 'claim-already-spent'; return outcome('refused'); }
      try { await providerGate('claude', { surface: 'bot-file-continuation', scope: id }); } catch { fail('provider-launch-denied'); }
      const fresh = await prepare();
      if (fresh.event.fileContinuation || first.prepared.key !== fresh.prepared.key || first.localRevision !== fresh.localRevision) { reasonCode = 'authority-changed'; return outcome('refused'); }
      claimId = randomUUID();
      slot.key = fresh.prepared.key;
      fresh.event.fileContinuation = { version: 1, claimId, key: fresh.prepared.key, state: 'claimed', attempts: 1, claimedAt: now() };
      try { bots.writeHelperState(fresh.bot); } catch { fail('storage-unavailable'); } // fsync state and directory
      persisted = true;
      const check = async () => {
        const latest = await prepare();
        if (latest.prepared.key !== fresh.prepared.key || latest.localRevision !== fresh.localRevision) throw Error('Authority changed.');
      };
      await check();
      // Serial polling prevents overlapping observations from outliving cleanup.
      const monitor = async () => {
        try { await check(); } catch { slot.stop(); }
        if (!cancelled && bots.running.get(id) === slot) timer = setTimeout(monitor, pollMs);
      };
      timer = setTimeout(monitor, pollMs);
      const { callerToken, requirementsContext, steerFolder, sessions, ...safeBot } = fresh.bot;
      const result = await run({ ...safeBot, cwd: fresh.prepared.checkout, sessions: {} }, fresh.prepared.prompt, {
        bins: bots.bins, extras: { continuationFiles: { checkout: fresh.prepared.checkout, sessionId: claimId } },
        timeoutMs: 120000, idleMs: 30000,
        onStart: stop => { slot.stopProcess = stop; if (cancelled) slot.stop(); }, onEvent() {},
      });
      clearTimeout(timer);
      if (cancelled) return settle('cancelled');
      await check();
      if (!result || result.error || result.killed || result.stopped || (result.code != null && result.code !== 0)) return settle('failed');
      return settle('produced-unverified', result);
    } catch {
      slot.stop();
      if (persisted) { try { return settle(cancelled ? 'cancelled' : 'failed'); } catch { /* claim remains spent */ } }
      return outcome('refused');
    } finally {
      clearTimeout(timer);
      if (bots.running.get(id) === slot) bots.running.delete(id);
      // Queue, pause, request status and terminal lifetime are never changed here.
    }
  } };
}

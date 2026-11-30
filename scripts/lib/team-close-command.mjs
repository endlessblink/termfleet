import fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { closeOwnTerminal, panesAfterTwoLooks, closeSelf, ownedChildren } from './team-close.mjs';
import { requestClose } from './close-request.mjs';
import { recordHelperClosure } from './helper-close-disposition.mjs';
import { mutateHelperHistory } from './helper-history.mjs';
import { observeStarter, readStarters, sameStarter, saveStarterClosure, verifiedStarterPane } from './helper-starter.mjs';
import { boardClosePlan, releaseClosedHelper } from './helper-board-close.mjs';

export async function runCloseCommand({ query, flags, caller, dir, look, resolvePane, stateOf, refreshCaller, record, noteHandOff,
  request = requestClose, observe = observeStarter, readRecords = readStarters, boardPlan = boardClosePlan, releaseBoard = releaseClosedHelper, saveClosure = saveStarterClosure, twoLooks = panesAfterTwoLooks, markSelf }) {
  const disposition = ['reason', 'owner', 'next-action'].some(key => flags[key] !== undefined)
    ? { reason: flags.reason, owner: flags.owner, nextAction: flags['next-action'] } : undefined;
  if (disposition && !Object.values(disposition).every(value => typeof value === 'string' && value.trim())) return { ok: false, text: 'A held branch needs --reason, --owner and --next-action together.' };
  if (!dir && /^(self|me|myself)$/i.test(query)) {
    const panes = await look();
    // A folder is not an identity: an outside caller must never close the one
    // unrelated terminal that happens to share its cwd.
    const ownId = verifiedStarterPane(panes, observe(caller));
    const me = ownId ? panes.find(p => p.id === ownId) : null;
    return closeSelf({ pane: me, disposition, schedule: async paneId => {
      const noted = markSelf(paneId);
      const child = spawn(process.execPath, [fileURLToPath(new URL('../termfleet-close-self.mjs', import.meta.url)), paneId], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: Boolean(child.pid) || noted };
    } });
  }
  let records;
  try { records = readRecords(); } catch { return { ok: false, text: 'Not closed: starter records could not be verified.' }; }
  const starter = observe(caller);
  const retry = records.find(r => r.state === 'closed' && sameStarter(r.starter, starter) && (r.paneId === query || r.requestId === query));
  if (retry) {
    try {
      const absent = await request(retry.paneId, { verifyAbsentOnly: true, by: 'recorded-starter' });
      if (!absent.ok) return { ok: false, text: `Not reconciled: ${absent.error}` };
      const target = { id: retry.paneId, cwd: retry.cwd, provider: retry.provider, sessionId: retry.outcome?.session };
      const plan = await boardPlan(target, { ...retry, starterRequestId: retry.requestId });
      const { starterDirectory } = await import('./helper-starter.mjs');
      releaseBoard(plan, { file: join(starterDirectory(), `${retry.requestId}.json`), outcome: retry.outcome });
      return { ok: true, text: 'Already closed; board ownership checked.' };
    } catch (error) { return { ok: false, text: `Closure follow-up remains open: ${error.message}` }; }
  }
  const panes = await twoLooks(look);
  let historical = [];
  if (dir) { try { historical = JSON.parse(fs.readFileSync(join(dir, 'helpers.json'), 'utf8')).filter(h => h?.paneId && !h.followed); } catch { /* no legacy bot ownership */ } }
  const attributed = new Set(records.map(r => r.paneId));
  const ownPane = verifiedStarterPane(panes, starter);
  const owned = ownedChildren(panes, dir ? null : ownPane, { starter, records }).map(row => ({ ...historical.find(h => h.paneId === row.paneId), ...row }));
  if (dir) owned.push(...historical.filter(h => !attributed.has(h.paneId)));
  const target = resolvePane(panes, query, {}).pane;
  if (target && !owned.some(h => h.paneId === target.id) && records.some(r => r.paneId === target.id && sameStarter(r.starter, starter)))
    return { ok: false, text: 'Not closed: you started this helper, but its exact execution could not be verified. The launch record must identify the current run.' };
  let plan;
  return closeOwnTerminal({ query, panes, owned, resolvePane, stateOf, disposition, request, record,
    by: starter.kind === 'bot' ? `bot:${starter.botId}` : `agent-process:${starter.pid || 'unverified'}`,
    beforeClose: async (pane, helper) => {
      if (helper.starterRequestId && !sameStarter(helper.starter, observe(refreshCaller()))) throw Error('The recorded starter no longer matches this caller.');
      const fresh = (await look()).find(p => p.id === pane.id);
      if (!fresh || fresh.runtimeRunId !== pane.runtimeRunId || fresh.sessionId !== pane.sessionId || fresh.cwd !== pane.cwd || stateOf(fresh) !== 'idle') throw Error('Helper identity or state changed before close.');
      plan = await boardPlan(pane, helper);
    },
    recordClosed: async (helper, receipt, pane) => {
      if (helper.starterRequestId) {
        const saved = saveClosure(helper, pane, receipt);
        releaseBoard(plan, saved);
      } else if (plan?.needed) throw Error('Missing starter receipt; board release was not attempted.');
      if (dir) {
        const original = historical.find(h => h.paneId === helper.paneId);
        if (original && !recordHelperClosure(dir, original, receipt)) return false;
        try {
          mutateHelperHistory(join(dir, 'helpers.json'), list => {
            let changed = 0;
            const next = (Array.isArray(list) ? list : []).map(h => (h?.paneId === helper.paneId && !h.followed && !h.ended
              ? (changed += 1, { ...h, ended: true, endedAt: receipt?.closedAt || Date.now(), endedReason: 'closed' })
              : h));
            return { next: changed ? next : null, value: changed };
          });
        } catch { /* helper-closures.jsonl already holds the durable closure receipt */ }
        noteHandOff({ pane: helper.paneId, state: 'finished' });
      }
      return true;
    },
  });
}

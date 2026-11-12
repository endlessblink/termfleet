// Noam 2026-10-27: "it says it does something while in reality the same issues are still there".
// A bot with open requests, no reply running and no terminal working on them was never woken again:
// the work just sat. This wakes it once after 15 quiet minutes, at most once an hour, so it either
// moves the work or says honestly why not. Off switch: TERMFLEET_STALL_WAKE=0.
import fs from 'node:fs';
import path from 'node:path';
import {ownerReportProjection} from './owner-report-intent.mjs';
import {readOwnerInitialInput} from './owner-follow-completion.mjs';

export const STALL_AFTER_MS = 15 * 60_000;
export const STALL_EVERY_MS = 60 * 60_000;
// Noam 2026-10-31: the same hourly reminder made every bot re-answer the same thing and burned tokens.
// A request that is waiting on Noam is not stalled work, and an unchanged list is not woken again for a day.
export const STALL_SAME_SET_MS = 24 * 60 * 60_000;
const QUIET_ROLES = new Set(['operator', 'bot', 'error', 'handoff', 'terminal-ask']);

const stateFile = (bots, id) => path.join(bots.folder(id), 'stall-wake.json');
const readState = (bots, id) => { try { return JSON.parse(fs.readFileSync(stateFile(bots, id), 'utf8')); } catch { return {}; } };

// Stop cancels automatic work for the latest owner request. A reminder is not
// new owner input and must not undo that decision, even after a bridge restart.

// A native launch alone is not live work. Require its exact original input to
// remain active under a fresh observation of the same provider process lifetime.
function exclusiveWorkBusy(bots,id,open,panes,now){
  try{
    const bot=bots.read(id),claim=bot?.ownerTaskReturn,projection=ownerReportProjection(bot?.ownerAssignments?.[claim?.claimId]);
    const a=projection?.assignment,first=projection?.firstInput;
    if(!first || claim?.taskAssignmentVersion!==1 || !['executing','produced-unverified'].includes(claim.state)
      || a.botId!==id || a.claimId!==claim.claimId || a.ownerMessageId!==claim.messageId
      || a.generationId!==bot.generationId || a.generationId!==claim.generationId
      || a.issuingTurnId!==claim.helperReturn?.issuingTurnId || !bots.ownerReturnScope(id,claim)
      || JSON.stringify(a.requestIds)!==JSON.stringify(claim.requestIds) || !open.some(item=>a.requestIds.includes(item.id)))return false;
    const matches=panes.filter(p=>p.id===a.paneId);if(matches.length!==1)return false;
    const pane=matches[0],presence=pane.providerPresence;
    if(!pane.alive || pane.sleeping || pane.provider!==a.provider || pane.sessionId!==a.sessionId || pane.runtimeRunId!==projection.runtimeRunId
      || !(pane.turn==='working'||pane.turn==='waiting'||pane.producing) || presence?.state!=='running'
      || presence.provider!==pane.provider || presence.sessionId!==pane.sessionId || presence.runtimeRunId!==pane.runtimeRunId
      || !Number.isSafeInteger(presence.observedAt)||presence.observedAt>now||now-presence.observedAt>1000
      || !['rootPid','rootStartTime','pid','startTime'].every(key=>presence[key]===projection.providerLifetime[key]))return false;
    const observed=readOwnerInitialInput(projection.helper,pane,{file:projection.sourcePath,headerBinding:{source:a.checkpoint.source,cursor:a.checkpoint.cursor,headerSha256:first.headerSha256,cliVersion:first.cliVersion,historyMode:first.historyMode}});
    return !observed.unresolved && !observed.completion && observed.activeTurn===first.turnId
      && JSON.stringify(observed.receipt)===JSON.stringify(first);
  }catch{return false;}
}

export function checkStalledBots({ bots, panes = [], now = Date.now(), env = process.env }) {
  if (env.TERMFLEET_STALL_WAKE === '0') return [];
  const woken = [];
  for (const b of bots.list()) {
    if (bots.running?.has(b.id) || (bots.queues?.get(b.id) || []).length) continue;
    const open = (bots.openWork?.(b.id) || []).filter((w) => now - Number(w.at || 0) >= 0 && w.status !== 'waiting');
    if (!open.length) continue;
    if (bots.ownerStopBlocks?.(b.id)) continue;
    // Something is moving: a handed-over terminal that is working or asking, or a live helper of this bot.
    const busy = (id) => { const p = panes.find((x) => x.id === id); return Boolean(p && (p.turn === 'working' || p.turn === 'waiting' || p.producing)); };
    if (open.some((w) => w.where && busy(w.where)) || (b.helpers || []).some((h) => h?.paneId && busy(h.paneId))) continue;
    const last = bots.messages(b.id).filter((m) => QUIET_ROLES.has(m.role)).at(-1);
    if (last && now - Number(last.at || 0) < STALL_AFTER_MS) continue;
    const state = readState(bots, b.id);
    if (now - Number(state.wokeAt || 0) < STALL_EVERY_MS) continue;
    const signature = open.map((w) => `${w.id}:${w.status}`).sort().join('|');
    if (state.signature === signature && now - Number(state.wokeAt || 0) < STALL_SAME_SET_MS) continue;
    if(exclusiveWorkBusy(bots,b.id,open,panes,now))continue;
    const list = open.slice(0, 8).map((w) => `${w.id} (${w.status}): "${String(w.words || '').replace(/\s+/g, ' ').slice(0, 100)}"`).join('; ');
    // Remember first: a crash between the two must never make it wake every sweep.
    try { fs.writeFileSync(stateFile(bots, b.id), JSON.stringify({ wokeAt: now, count: open.length, signature })); } catch { continue; }
    bots.wake(b.id, `You have ${open.length} of Noam's requests that are not finished and nothing is running on them: ${list}${open.length > 8 ? `; and ${open.length - 8} more` : ''}. Move each one now (hand it to a terminal, do it, or ask Noam one plain question), or mark it honestly (termfleet-asks). If a request cannot move, tell Noam in one plain sentence why. Do not repeat that you are working on it unless something is actually running.`, undefined, { quiet: true, respectOwnerStop: true }); // S2.87: a nudge for the model, never chat text
    woken.push(b.id);
  }
  return woken;
}

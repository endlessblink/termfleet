import path from 'node:path';
import { mutateHelperHistory } from '../../scripts/lib/helper-history.mjs';
import { completionEnrollment } from './adapters/codex.mjs';

/** Owner-authenticated correction only: callers must authenticate before invoking.
 * Adds observation, never spawn ownership, worker input, or a request assignment.
 */
export function linkObservedHelper({ botId, requestId, paneId }, { items, panes, bots, now = Date.now() }) {
  const refuse = (error) => ({ ok: false, error });
  if (typeof botId !== 'string' || !/^[0-9a-f]{12}$/.test(botId) || !bots.read(botId)) return refuse('Unknown bot.');
  const item = items instanceof Map ? items.get(requestId) : Array.isArray(items) ? items.find((entry) => entry?.id === requestId) : null;
  if (!item || item.id !== requestId || item.source !== `bot:${botId}`) return refuse('The request does not belong to that bot.');
  const assignment = Array.isArray(item.assigned) ? item.assigned.at(-1) : null;
  if (typeof paneId !== 'string' || !paneId || assignment?.pane !== paneId || typeof assignment.delivery !== 'string' || !assignment.delivery.trim()) return refuse('The latest request assignment does not match that terminal.');
  // The row says who holds it; whether the message reached that terminal is its delivery entry's word.
  if (bots.deliveries?.notArrived(botId, assignment.delivery)) return refuse('That terminal has not received the request.');
  const pane = Array.isArray(panes) ? panes.find((entry) => entry?.id === paneId) : null;
  if (!pane || pane.alive !== true || typeof pane.sessionId !== 'string' || !pane.sessionId.trim()) return refuse('That terminal has no verified live conversation.');
  const at = typeof now === 'function' ? now() : now;
  if (!Number.isFinite(at)) return refuse('The observation time is unavailable.');

  // Bots.helpers() returns only the last 20 entries. Read the complete history
  // from the server-resolved folder so correction cannot erase older ownership.
  const file = path.join(bots.folder(botId), 'helpers.json');

  const helper = {
    paneId, provider: pane.provider || null, cwd: pane.cwd || null,
    followed: true, requestId, delivery: assignment.delivery,
    sessionId: pane.sessionId, linkedBy: 'owner-correction', at,
    ...(pane.provider === 'codex' ? { completionEnrollment: completionEnrollment(pane, at) } : {}),
  };
  try {
    return mutateHelperHistory(file,helpers=>{
      const existing=helpers.findLast(row=>row?.paneId===paneId);
      return existing ? {next:null,value:{ok:true,helper:existing,created:false}}
        : {next:[...helpers,helper],value:{ok:true,helper,created:true}};
    });
  }catch{return refuse('The helper observation could not be confirmed.');}
}

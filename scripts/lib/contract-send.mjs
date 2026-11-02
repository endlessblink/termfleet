import { featureOn } from '../../termcontrol/bridge/rollout.mjs';
import { decideSend } from '../../termcontrol/bridge/assignment-contract.mjs';

const OPEN_WINDOW_MS = 60 * 60_000;
/**
 * The assignment contract at the one place a bot types into an agent (S2.31). Only bots listed in the rollout table are gated; everything else sends as before.
 * Returns { action: 'send' } or { action: 'refuse'|'queue', message, label }.
 */
export function contractGate({ caller, pane, chat = [], text, reqIds = [], flags = {}, now = Date.now(), table }) {
  if (caller?.kind !== 'bot' || !featureOn('assignmentContract', { id: caller.botId }, table === undefined ? undefined : (table || {}), { defaultOn: false })) return { action: 'send' };
  const busy = pane?.turn === 'working' || pane?.producing === true;
  const last = [...chat].reverse().find((m) => m.role === 'handoff' && m.pane === pane?.id && now - Number(m.at) < OPEN_WINDOW_MS && !/^NOT (delivered|sent)/.test(String(m.text)));
  const open = last ? { id: String(last.at), task: String(last.text).slice(0, 60), operation: 'running' } : null;
  const d = decideSend({ agentBusy: busy, open, incoming: { task: null, newRequest: reqIds.length > 0 || flags.new === true, correction: flags.correction === true, replace: flags.interrupt === true } });
  if (d.action === 'send' || d.action === 'interrupt') return { action: 'send', label: d.label };
  if (d.action === 'queue') return { action: 'queue', label: d.label, message: `Queued, not started: the agent is busy with another assignment. It gets this after that one finishes.` };
  const says = String(pane?.statedTask || pane?.task || '').replace(/\s+/g, ' ').trim();
  return { action: 'refuse', message: `NOT sent: the agent is busy and this is not a new request, so it was not mixed into its running work. Its own latest status: "${says || 'no status line yet'}". Answer Noam from that, do not forward the question.` };
}

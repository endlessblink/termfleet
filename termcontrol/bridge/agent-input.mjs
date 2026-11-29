/** Each supported agent has its own identity proof; input is refused only when that proof fails (S2.88).
 * Codex: the daemon rechecks this binding. Claude: the process, start time and conversation were matched
 * against Claude's own record, and the terminal service takes its input as ordinary terminal input. */
const REFUSED = 'Exact supported agent input identity is unavailable; nothing was sent.';

// Plain words for the reason codes the identity check records (inventory.mjs observeProviderPresence).
const WHY = {
  'unsupported-agent': 'this kind of agent cannot be typed into',
  'no-conversation': 'its conversation is not known yet',
  'no-terminal-run': 'its terminal run is not known',
  'timed-out': 'the check of which agent runs in its terminal ran out of time',
  'work-limit': 'the check of which agent runs in its terminal hit its work limit',
  unreadable: 'its agent process could not be read',
  'launcher-unbound': 'its agent launcher has not started the agent yet',
  'several-agents': 'more than one agent process runs in its terminal',
  'foreign-conversation': 'its agent process also holds a conversation that is not this helper\'s',
  'other-conversation': 'its terminal now runs a different conversation',
  'no-agent': 'no agent process runs in its terminal',
  'stale-observation': 'the last check of its agent is too old',
};
const BY_STATE = { hosted: 'foreign-conversation', replaced: 'other-conversation', absent: 'no-agent' };

/** The one answer to "can this pane be typed into right now, and if not, why". Every input path and every
 * view of a helper reads it, so a refusal and the shown state can never disagree. */
export function inputReach(pane) {
  if (pane?.provider === 'shell') return { ok: true, reason: null };
  const no = code => ({ ok: false, code, reason: WHY[code] || 'its agent could not be confirmed' });
  if (!['codex', 'claude'].includes(pane?.provider) || !pane.id) return no('unsupported-agent');
  if (!pane.sessionId) return no('no-conversation');
  if (!pane.runtimeRunId) return no('no-terminal-run');
  const p = pane.providerPresence;
  if (!p) return { ok: false, code: null, reason: 'its agent has not been checked yet' };
  if (p.state !== 'running') return no(p.reason || BY_STATE[p.state] || null);
  if (p.provider !== pane.provider || p.sessionId !== pane.sessionId || p.runtimeRunId !== pane.runtimeRunId
    || !Number.isSafeInteger(p.rootPid) || p.rootPid <= 0 || !Number.isSafeInteger(p.pid) || p.pid <= 0
    || !/^\d+$/.test(p.rootStartTime || '') || !/^\d+$/.test(p.startTime || ''))
    return { ok: false, code: null, reason: 'its agent process changed since it was checked' };
  return { ok: true, reason: null };
}

export function agentInputRequest(pane,data) {
 if(pane?.provider==='shell')return {type:'writeSession',id:pane.id,data};
 if(typeof data!=='string'||!data.length||Buffer.byteLength(data)>256*1024)throw Error('This agent input exceeds the supported 256 KiB bound; this input was not sent.');
 const reach=inputReach(pane);
 // The message stays exact (the phone matches it); the plain reason travels beside it.
 if(!reach.ok)throw Object.assign(Error(REFUSED),{reason:reach.reason});
 const p=pane.providerPresence;
 if(pane.provider==='claude')return {type:'writeSession',id:pane.id,data};
 return {type:'writeAgentSession',version:1,id:pane.id,runtimeRunId:pane.runtimeRunId,provider:pane.provider,
  sessionId:pane.sessionId,pid:p.rootPid,rootStartTime:p.rootStartTime,providerPid:p.pid,providerStartTime:p.startTime,data};
}

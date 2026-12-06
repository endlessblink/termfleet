/** Each supported agent has its own identity proof; input is refused only when that proof fails (S2.88).
 * Codex: the daemon rechecks this binding. Claude: the process, start time and conversation were matched
 * against Claude's own record, and the terminal service takes its input as ordinary terminal input. */
const REFUSED = 'Exact supported agent input identity is unavailable; nothing was sent.';

// Plain words for the reason codes the identity check records (inventory.mjs observeProviderPresence).
const WHY = {
  'unsupported-agent': 'this kind of agent cannot be typed into',
  'shared-shell': 'this Codex session was opened in a regular terminal; use the original terminal to send',
  'no-conversation': 'its conversation is not known yet',
  'no-terminal-run': 'its terminal run is not known',
  'timed-out': 'the check of which agent runs in its terminal ran out of time',
  'work-limit': 'the check of which agent runs in its terminal hit its work limit',
  unreadable: 'its agent process could not be read',
  'launcher-unbound': 'its agent launcher has not started the agent yet',
  'several-agents': 'more than one agent process runs in its terminal',
  'foreign-conversation': 'its agent process also holds a conversation that is not this helper\'s',
  'nested-sub-agent': 'one of its sub-agents started a sub-agent of its own, and the terminal service does not yet accept input then',
  'too-many-files': 'its agent process has more open files than the terminal service checks',
  'other-conversation': 'its terminal now runs a different conversation',
  'no-agent': 'no agent process runs in its terminal',
  'stale-observation': 'the last check of its agent is too old',
  // The narrow start-screen input (startupMenuInputRequest) has its own refusals (TF-231).
  'missing-launch-provenance': 'it was not started by TermFleet, so TermFleet may not type into its start screen',
  'missing-provider-process': 'its agent process could not be confirmed yet',
  'conversation-already-started': 'its agent has already begun',
  'unsupported-startup-menu': 'this start screen is not one TermFleet may answer',
  'rejected-startup-key': 'that key is not one TermFleet may press on a start screen',
};
/** A refusal reason in plain words (a code becomes its sentence; a sentence stays as it is). */
export const refusalWords = (reason) => (reason ? WHY[reason] || String(reason) : null);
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

// UI admission mirrors the native shared-shell refusal without changing
// internal callers that have their own process/ownership proof.
export function phoneInputReach(pane) {
  if (pane?.provider === 'codex' && pane.managedAgentProvider === null && pane.runtimeRunId)
    return { ok: false, code: 'shared-shell', reason: WHY['shared-shell'] };
  return inputReach(pane);
}

// The terminal service rechecks every Codex input itself and answers with a code; these are its codes in plain words.
const SERVICE = {
  agent_input_session_changed: 'the terminal service found a conversation in its agent process that it does not count as this helper\'s',
  agent_input_session_unknown: 'the terminal service could not confirm which conversation its agent holds',
  agent_input_provider_ambiguous_or_changed: 'the terminal service found no single agent process it could confirm',
  agent_input_original_process_ended_or_changed: 'its agent process ended or was replaced',
  agent_input_original_run_ended_or_changed: 'its terminal was restarted',
  agent_input_original_run_unavailable: 'its terminal run is no longer known to the terminal service',
  agent_input_process_changed: 'its agent process changed while it was being checked',
  agent_input_process_tree_changed: 'its agent process changed while it was being checked',
  agent_input_process_tree_unknown: 'the terminal service could not read its agent process in time',
  agent_input_process_unknown: 'the terminal service could not read its agent process',
  agent_input_foreground_unknown_or_changed: 'another program is in front of the agent in its terminal',
};
/** A refusal from the terminal service, as words a person can act on; unknown codes stay visible. */
export function serviceRefusal(error) {
  const code = String(error || '').match(/agent_input_[a-z_]+/)?.[0] || null;
  return code ? `the helper cannot be reached: ${SERVICE[code] || 'the terminal service refused the input'} (${code}). Nothing was typed into it` : null;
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

const STARTUP_MENU_KEYS = new Set(['1','2','3','4','5','6','7','8','9','\r','\n','\x1b[A','\x1b[B','y','Y','n','N']);
const STARTUP_MENU_KINDS = new Set(['hooks-review', 'folder-trust']);

/** Narrow pre-conversation startup menu input (S2.106): only for TermFleet-started managed agents
 * with no conversation id yet, recognised startup menus, and single menu keys. */
/** TF-231: the one answer to "may this key be typed into this start screen right now, and if not, why". The write below and
 * every card read it, so the check and the inventory's proof (observeProviderPresence state 'starting') cannot disagree. */
export function startupInputReach(pane, menuKind, data) {
 const no = (code, message = REFUSED) => ({ ok: false, code, reason: WHY[code] || code, message });
 if (!['codex', 'claude'].includes(pane?.provider) || !pane?.id) return no('unsupported-agent');
 if (pane.sessionId) return no('conversation-already-started', 'Startup menu input is only for agents without a conversation yet; nothing was sent.');
 if (!STARTUP_MENU_KINDS.has(menuKind)) return no('unsupported-startup-menu', 'Unsupported startup menu kind; nothing was sent.');
 if (typeof data !== 'string' || !STARTUP_MENU_KEYS.has(data)) return no('rejected-startup-key', 'Only narrow startup menu keys are allowed; nothing was sent.');
 const termfleetStarted = pane.launchProvenance?.termfleetStarted === true || pane.managedAgentProvider === pane.provider;
 if (!termfleetStarted || !pane.runtimeRunId) return no('missing-launch-provenance');
 const p = pane.providerPresence;
 // The inventory names why it could not prove the process (several agents, no agent yet, timed out): that reason travels on.
 if (!p || p.state !== 'starting') return no(p?.reason && p.reason !== 'no-conversation' && WHY[p.reason] ? p.reason : 'missing-provider-process');
 if (p.provider !== pane.provider || p.runtimeRunId !== pane.runtimeRunId
   || !Number.isSafeInteger(p.rootPid) || p.rootPid <= 0 || !Number.isSafeInteger(p.pid) || p.pid <= 0
   || !/^\d+$/.test(p.rootStartTime || '') || !/^\d+$/.test(p.startTime || '')) return no('missing-provider-process');
 return { ok: true, code: null, reason: null, proof: p };
}

/** Narrow pre-conversation startup menu input (S2.106): only for TermFleet-started managed agents
 * with no conversation id yet, recognised startup menus, and single menu keys. A refusal carries its code and plain reason. */
export function startupMenuInputRequest(pane, menuKind, data) {
 const reach = startupInputReach(pane, menuKind, data);
 if (!reach.ok) throw Object.assign(Error(reach.message), { reason: reach.reason, code: reach.code });
 const p = reach.proof;
 return {
   type: 'writeStartupMenuInput',
   version: 1,
   id: pane.id,
   runtime_run_id: pane.runtimeRunId,
   provider: pane.provider,
   menu_kind: menuKind,
   pid: p.rootPid,
   root_start_time: p.rootStartTime,
   provider_pid: p.pid,
   provider_start_time: p.startTime,
   data,
 };
}

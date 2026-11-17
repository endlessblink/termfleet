/** Each supported agent has its own identity proof; input is refused only when that proof fails (S2.88).
 * Codex: the daemon rechecks this binding. Claude: the process, start time and conversation were matched
 * against Claude's own record, and the terminal service takes its input as ordinary terminal input. */
export function agentInputRequest(pane,data) {
 if(pane?.provider==='shell')return {type:'writeSession',id:pane.id,data};
 if(typeof data!=='string'||!data.length||Buffer.byteLength(data)>256*1024)throw Error('This agent input exceeds the supported 256 KiB bound; this input was not sent.');
 const p=pane?.providerPresence;
 if(!['codex','claude'].includes(pane?.provider)||!pane.id||!pane.sessionId||!pane.runtimeRunId||p?.state!=='running'
  ||p.provider!==pane.provider||p.sessionId!==pane.sessionId||p.runtimeRunId!==pane.runtimeRunId
  ||!Number.isSafeInteger(p.rootPid)||p.rootPid<=0||!Number.isSafeInteger(p.pid)||p.pid<=0
  ||!/^\d+$/.test(p.rootStartTime||'')||!/^\d+$/.test(p.startTime||''))
  throw Error('Exact supported agent input identity is unavailable; nothing was sent.');
 if(pane.provider==='claude')return {type:'writeSession',id:pane.id,data};
 return {type:'writeAgentSession',version:1,id:pane.id,runtimeRunId:pane.runtimeRunId,provider:pane.provider,
  sessionId:pane.sessionId,pid:p.rootPid,rootStartTime:p.rootStartTime,providerPid:p.pid,providerStartTime:p.startTime,data};
}

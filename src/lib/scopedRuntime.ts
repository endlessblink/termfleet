import { parseRuntimePaneId } from './childTerminals';

/** Projection of native-created scope identity. This metadata grants no permission. */
export interface ScopedRuntimeBinding {
  targetPaneId: string;
  runtimeRunId: string;
  authorityId: string;
  creationRequestId: string;
  policySha256: string;
}

/** A pending owner card is visible but cannot create or attach a runtime. */
export interface ExclusiveOwnerRuntimeBinding {
  kind: 'owner-exclusive-v1';
  state: 'pending' | 'ready';
  targetPaneId: string;
  creationRequestId: string;
  assignmentId: string;
  botId: string;
  coreSha256: string;
  authorityId?: string;
  runtimeRunId?: string;
}

/** Undefined alone denotes a legacy card. Invalid persisted bindings must fail closed. */
export function scopedRuntimeForSession(
  tabs: ReadonlyArray<{ id: string; scopedRuntime?: unknown }>,
  sessionId?: string | null,
): unknown {
  const pane = parseRuntimePaneId(sessionId);
  return pane ? tabs.find(tab => tab.id === pane.tabId)?.scopedRuntime : undefined;
}

const token = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function isExclusiveOwnerBinding(value:unknown):boolean {
  return object(value) && value.kind === 'owner-exclusive-v1';
}

/** Attach-only inventory lookup: never ensure a missing scoped runtime or launch any command. */
export async function attachScopedRuntime(
  binding: unknown,
  sessionId: string,
  invoke: (name: string, args?: Record<string, unknown>) => Promise<unknown>,
): Promise<{ id: string; reused: true; cols?: number; rows?: number }> {
  const refused = () => new Error('The scoped terminal is unavailable or its run identity changed. Its card is retained; no replacement shell was started.');
  if (object(binding) && binding.kind === 'owner-exclusive-v1') {
    if (binding.state !== 'ready' || binding.targetPaneId !== sessionId || !parseRuntimePaneId(sessionId)
      || !token(binding.creationRequestId) || !token(binding.assignmentId) || !token(binding.botId)
      || !token(binding.authorityId) || !token(binding.runtimeRunId)
      || typeof binding.coreSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(binding.coreSha256)) throw refused();
    const inventory = await invoke('daemon_list_sessions', {existingOnly:true});
    if (!Array.isArray(inventory)) throw refused();
    const exact = inventory.filter(row => object(row) && row.id === sessionId);
    if (exact.length !== 1 || exact[0].runtimeRunId !== binding.runtimeRunId || exact[0].lastExit !== null
      || exact[0].managedAgentProvider !== 'codex' || !Number.isSafeInteger(exact[0].pid) || exact[0].pid <= 0) throw refused();
    const row=exact[0];
    return {id:sessionId,reused:true,...(Number.isSafeInteger(row.cols)&&row.cols>0?{cols:row.cols}:{}),
      ...(Number.isSafeInteger(row.rows)&&row.rows>0?{rows:row.rows}:{})};
  }
  if (!object(binding) || binding.targetPaneId !== sessionId || !parseRuntimePaneId(sessionId)
    || !token(binding.runtimeRunId) || !token(binding.authorityId) || !token(binding.creationRequestId)
    || typeof binding.policySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(binding.policySha256)) throw refused();
  const sessions = await invoke('daemon_list_sessions');
  if (!Array.isArray(sessions)) throw refused();
  const matches = sessions.filter(session => object(session) && session.id === sessionId);
  if (matches.length !== 1 || matches[0].runtimeRunId !== binding.runtimeRunId || matches[0].lastExit != null) throw refused();
  const session = matches[0];
  return { id: sessionId, reused: true,
    ...(Number.isSafeInteger(session.cols) && session.cols > 0 ? { cols: session.cols } : {}),
    ...(Number.isSafeInteger(session.rows) && session.rows > 0 ? { rows: session.rows } : {}) };
}

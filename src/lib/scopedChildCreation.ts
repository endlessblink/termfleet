import { CHILD_REQUEST_MAX_AGE_MS, parseRuntimePaneId, planChildLaunch } from './childTerminals';
import type { CanvasNode, Tab } from './types';

export interface ScopedChildRequest {
  version: 4;
  kind: 'scoped-helper';
  requestId: string;
  projectId: string;
  provider: 'codex';
  task: string;
  title?: string;
  cwd: string;
  createdAt: number;
  scopeCreation: {
    authorityId: string;
    creationRequestId: string;
    reservationId: string;
    targetPaneId: string;
    policySha256: string;
  };
}
type Parsed = { kind: 'legacy' } | { kind: 'invalid'; reason: string } | { kind: 'scoped'; request: ScopedChildRequest };
const token = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Projection checks do not authorize a process; native preparation owns that. */
export function planScopedChildProjection(request: ScopedChildRequest, workspace: {
  tabs: readonly Tab[]; groups: readonly { id: string; projectRoot?: string }[]; nodes: readonly CanvasNode[];
}) {
  const target = parseRuntimePaneId(request.scopeCreation.targetPaneId);
  if (!target || workspace.tabs.some(tab => tab.id === target.tabId || tab.activePaneId === target.paneId
    || tab.terminals.some(terminal => terminal.id === request.scopeCreation.targetPaneId))
    || workspace.nodes.some(node => node.terminalTabId === target.tabId || node.id === `terminal-map-${target.tabId}`)) {
    return { ok: false as const, reason: 'scoped-target-already-present' };
  }
  return planChildLaunch({ request: { ...request, version: 2, kind: undefined }, ...workspace,
    size: { width: 1180, height: 720 } });
}

export function parseScopedChildRequest(raw: string, now = Date.now()): Parsed {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { kind: 'legacy' }; }
  if (!object(value) || (value.version !== 4 && value.kind !== 'scoped-helper' && value.scopeCreation === undefined)) return { kind: 'legacy' };
  const bad = { kind: 'invalid' as const, reason: 'invalid-scoped-helper' };
  if (value.version !== 4 || value.kind !== 'scoped-helper'
    || Object.keys(value).some(key => !['version', 'kind', 'requestId', 'projectId', 'provider', 'task', 'title', 'cwd', 'createdAt', 'scopeCreation'].includes(key))
    || !token(value.requestId) || value.requestId.length < 8 || !token(value.projectId) || value.provider !== 'codex'
    || typeof value.task !== 'string' || !value.task.trim() || value.task.length > 64 * 1024
    || new TextEncoder().encode(value.task).byteLength > 64 * 1024
    || typeof value.cwd !== 'string' || !value.cwd.startsWith('/') || value.cwd.includes('\0')
    || (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > 120))
    || typeof value.createdAt !== 'number' || !Number.isSafeInteger(value.createdAt)
    || value.createdAt > now + 1000 || now - value.createdAt > CHILD_REQUEST_MAX_AGE_MS) return bad;
  const scope = value.scopeCreation;
  if (!object(scope) || Object.keys(scope).length !== 5
    || !token(scope.authorityId) || !token(scope.reservationId) || scope.creationRequestId !== value.requestId
    || typeof scope.targetPaneId !== 'string' || !parseRuntimePaneId(scope.targetPaneId)
    || typeof scope.policySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(scope.policySha256)) return bad;
  return { kind: 'scoped', request: value as unknown as ScopedChildRequest };
}

export async function createScopedChild(request: ScopedChildRequest, dependencies: {
  now?: () => number;
  invoke: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  publish: (request: ScopedChildRequest, receipt: Record<string, unknown>) => Promise<void>;
}): Promise<{ ok: boolean; reason?: string; childPaneId?: string; reconciliationRequired?: boolean; creationReceipt?: unknown }> {
  const parsed = parseScopedChildRequest(JSON.stringify(request), dependencies.now?.() ?? Date.now());
  if (parsed.kind !== 'scoped') return { ok: false, reason: 'invalid-scoped-helper' };
  const scope = request.scopeCreation;
  const promptSha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request.task)))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  let receipt: unknown;
  try {
    // One typed native operation. Never retry an acknowledgement loss or fall
    // through to ordinary ensure-session/command startup.
    receipt = await dependencies.invoke('daemon_spawn_prepared_helper', { request: {
      version: 1, authorityId: scope.authorityId, creationRequestId: scope.creationRequestId,
      reservationId: scope.reservationId,
    } });
    if (!object(receipt) || receipt.version !== 1 || receipt.state !== 'created' || receipt.scopeEnforced !== true
      || receipt.authorityId !== scope.authorityId || receipt.creationRequestId !== request.requestId
      || receipt.reservationId !== scope.reservationId || receipt.targetPaneId !== scope.targetPaneId
      || receipt.policySha256 !== scope.policySha256 || !token(receipt.runtimeRunId)
      || receipt.checkout !== request.cwd || receipt.projectId !== request.projectId || receipt.promptSha256 !== promptSha256) {
      return { ok: false, reason: 'scoped-runtime-unverified', childPaneId: scope.targetPaneId,
        reconciliationRequired: true, creationReceipt: receipt };
    }
    await dependencies.publish(request, receipt);
    return { ok: true, childPaneId: scope.targetPaneId, creationReceipt: receipt };
  } catch {
    return { ok: false, reason: 'scoped-creation-unconfirmed', childPaneId: scope.targetPaneId,
      reconciliationRequired: true, ...(receipt !== undefined ? { creationReceipt: receipt } : {}) };
  }
}

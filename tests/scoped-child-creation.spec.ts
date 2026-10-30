import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { parseScopedChildRequest, createScopedChild, planScopedChildProjection } from '../src/lib/scopedChildCreation';

const target = 'terminal-11111111-1111-4111-8111-111111111111-22222222-2222-4222-8222-222222222222';
const now = 1_800_000_000_000;
const request = { version: 4, kind: 'scoped-helper', requestId: 'request-123456', projectId: 'project',
  provider: 'codex', task: 'Controlled verification', cwd: '/work/project', createdAt: now,
  scopeCreation: { authorityId: 'authority', creationRequestId: 'request-123456', reservationId: 'reservation',
    targetPaneId: target, policySha256: 'a'.repeat(64) } };

test('a scoped helper has a separate strict transport, never a legacy command fallback', () => {
  expect(parseScopedChildRequest(JSON.stringify({ version: 1 }), now)).toEqual({ kind: 'legacy' });
  expect(parseScopedChildRequest(JSON.stringify(request), now).kind).toBe('scoped');
  expect(parseScopedChildRequest(JSON.stringify({ ...request, task: 'a'.repeat(5000) }), now).kind).toBe('scoped');
  expect(parseScopedChildRequest(JSON.stringify({ ...request, task: 'א'.repeat(32769) }), now).kind).toBe('invalid');
  for (const change of [{ command: 'unsafe' }, { provider: 'shell' }, { replace: true },
    { createdAt: now + 10_000 }, { scopeCreation: { ...request.scopeCreation, creationRequestId: 'other' } },
    { scopeCreation: { ...request.scopeCreation, targetPaneId: 'terminal-invalid' } }]) {
    expect(parseScopedChildRequest(JSON.stringify({ ...request, ...change }), now).kind).toBe('invalid');
  }
});

test('native refusal creates no card and cannot invoke ordinary ensure or repeat a possibly consumed operation', async () => {
  const calls: string[] = [];
  const result = await createScopedChild(request, { now: () => now,
    invoke: async name => { calls.push(name); throw Error('scoped_launch_unavailable'); },
    publish: async () => { throw Error('must not publish'); } });
  expect(result.ok).toBe(false);
  expect(result.reconciliationRequired).toBe(true);
  expect(calls).toEqual(['daemon_spawn_prepared_helper']);
});

test('unverified creation or a changed runtime/policy cannot publish a card', async () => {
  for (const receipt of [{ state: 'prepared', scopeEnforced: false },
    { version: 1, state: 'created', scopeEnforced: true, targetPaneId: target, policySha256: 'b'.repeat(64) }]) {
    let published = false;
    const result = await createScopedChild(request, { now: () => now, invoke: async () => receipt,
      publish: async () => { published = true; } });
    expect(result.ok).toBe(false); expect(published).toBe(false);
  }
});

test('only the exact native enforced runtime can be projected, and a lost projection never respawns', async () => {
  const receipt = { version: 1, state: 'created', scopeEnforced: true, targetPaneId: target,
    authorityId: 'authority', creationRequestId: request.requestId, reservationId: 'reservation',
    policySha256: 'a'.repeat(64), runtimeRunId: 'run', checkout: request.cwd, projectId: request.projectId,
    promptSha256: createHash('sha256').update(request.task).digest('hex') };
  let calls = 0;
  const result = await createScopedChild(request, { now: () => now, invoke: async () => { calls++; return receipt; },
    publish: async (actual, native) => { expect(actual.scopeCreation.targetPaneId).toBe(target); expect(native).toEqual(receipt); throw Error('projection changed'); } });
  expect(result.ok).toBe(false); expect(result.reconciliationRequired).toBe(true); expect(calls).toBe(1);
});

test('the reserved target requires the same unique registered project and a new card', () => {
  const workspace = { tabs: [], groups: [{ id: 'project', projectRoot: request.cwd }], nodes: [] };
  expect(planScopedChildProjection(request, workspace).ok).toBe(true);
  for (const groups of [[], [{ id: 'project', projectRoot: '/changed' }],
    [...workspace.groups, { id: 'duplicate', projectRoot: request.cwd }]]) {
    expect(planScopedChildProjection(request, { ...workspace, groups }).ok).toBe(false);
  }
  expect(planScopedChildProjection(request, { ...workspace,
    nodes: [{ id: 'occupied', terminalTabId: target.slice(9, 45) }] as never }).ok).toBe(false);
});

test('matching enforced creation publishes once while changed prompt or checkout never publishes', async () => {
  const receipt = { version: 1, state: 'created', scopeEnforced: true, targetPaneId: target,
    authorityId: 'authority', creationRequestId: request.requestId, reservationId: 'reservation',
    policySha256: 'a'.repeat(64), runtimeRunId: 'run', checkout: request.cwd, projectId: request.projectId,
    promptSha256: createHash('sha256').update(request.task).digest('hex') };
  let published = 0;
  expect((await createScopedChild(request, { now: () => now, invoke: async () => receipt,
    publish: async () => { published++; } })).ok).toBe(true);
  expect(published).toBe(1);
  for (const changed of [{ checkout: '/other' }, { promptSha256: 'b'.repeat(64) }, { projectId: 'other' }]) {
    expect((await createScopedChild(request, { now: () => now, invoke: async () => ({ ...receipt, ...changed }),
      publish: async () => { published++; } })).ok).toBe(false);
  }
  expect(published).toBe(1);
});

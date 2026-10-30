import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHostScopeIntake } from '../bridge/assignment-scope-intake.mjs';
import { createAssignmentScopeStore } from '../../scripts/lib/assignment-scope.mjs';
import { prepareScopedChild } from '../../scripts/lib/scoped-child-transport.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-transport-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const checkout = path.join(root, 'checkout'), botFolder = path.join(root, 'bot');
  fs.mkdirSync(checkout); fs.mkdirSync(botFolder);
  const caller = { botFolder, botId: 'aaaaaaaaaaaa', generationId: '11111111-1111-4111-8111-111111111111',
    issuingTurnId: '22222222-2222-4222-8222-222222222222', callerReceiptRef: 'a'.repeat(64), provider: 'codex', sessionId: 'caller-session' };
  const owner = { id: 'owner-1', botId: caller.botId, text: 'Inspect the local test.' };
  const items = [{ id: 'R-1', msgId: owner.id, source: `bot:${caller.botId}`, status: 'new', assigned: [] }];
  const host = createHostScopeIntake({ directory: path.join(root, 'host'), readBotWritableRoots: () => [botFolder],
    readWorkspace: () => ({ groups: [{ id: 'project', projectRoot: checkout }] }) });
  const grant = host.issue({ bot: { id: caller.botId, generationId: caller.generationId }, msg: { ...owner, role: 'operator' },
    items, intent: { preset: 'local-coding-v1', projectId: 'project' }, origin: 'controlled-e2e' });
  let authority = { botId: caller.botId, generationId: caller.generationId, ownerMessageId: owner.id, owner, items, scopeGrant: grant };
  const directory = path.join(botFolder, 'assignment-scopes'), readAuthority = () => structuredClone(authority);
  const store = createAssignmentScopeStore({ directory, readAuthority });
  const row = store.reserve({ deliveryId: 'D-12345678', ownerRef: owner.id, requestIds: ['R-1'], checkout, prompt: owner.text });
  const input = { reservationPath: path.join(directory, row.deliveryId + '.json'), caller, task: owner.text, cwd: checkout };
  const captured = { version: 1, authorityId: '33333333-3333-4333-8333-333333333333', ownerId: caller.botId,
    generationId: caller.generationId, issuingTurnId: caller.issuingTurnId, callerReceiptRef: caller.callerReceiptRef,
    provider: caller.provider, sessionId: caller.sessionId, capturedAtMs: 100, automaticCloseEnabled: false };
  const calls = [];
  const request = async value => {
    calls.push(value);
    return { ok: true, value: value.type === 'ownerAdmissionSnapshot' ? { type: 'ownerAdmission', receipt: captured }
      : { type: 'helperCreation', receipt: { ...captured, creationRequestId: value.creationRequestId, targetPaneId: value.targetPaneId,
        reservationId: '44444444-4444-4444-8444-444444444444', policySha256: row.policySha256, launchPolicyDigest: 'b'.repeat(64),
        state: 'prepared', launchAvailable: false, scopeEnforced: false } } };
  };
  return { input, row, store, calls, captured, dependencies: { readAuthority, request, now: () => 100 },
    change: update => { authority = update(authority); } };
}

test('verified native preparation produces only an exact version-four request and durable receipt', async t => {
  const f = fixture(t), request = await prepareScopedChild(f.input, f.dependencies);
  assert.equal(request.version, 4); assert.equal(request.kind, 'scoped-helper');
  assert.equal(request.requestId, request.scopeCreation.creationRequestId);
  assert.equal(request.projectId, 'project'); assert.equal(request.task, f.input.task);
  assert.equal(request.command, undefined); assert.equal(request.parentPaneId, undefined);
  assert.equal(f.calls.length, 2); assert.deepEqual(f.calls[1].scopePolicy, f.row.policy);
  assert.equal(f.store.read(f.row.deliveryId).state, 'native-prepared');
  assert.equal(f.store.read(f.row.deliveryId).dispatchAllowed, false);
  await assert.rejects(prepareScopedChild(f.input, f.dependencies), /revision|state/);
});

test('native failure retains an unsettled attempt without fallback or a request', async t => {
  const f = fixture(t);
  await assert.rejects(prepareScopedChild(f.input, { ...f.dependencies, request: async () => ({ ok: false, error: 'unconfigured' }) }), /unconfigured/);
  assert.equal(f.store.read(f.row.deliveryId).state, 'native-preparing');
  await assert.rejects(prepareScopedChild(f.input, f.dependencies), /revision|state/);
  assert.equal(f.calls.length, 0);
});

test('wrong native capture, altered prompt, missing caller and changed owner cannot publish', async t => {
  for (const kind of ['capture', 'prompt', 'caller', 'owner']) {
    const f = fixture(t);
    if (kind === 'capture') f.captured.issuingTurnId = '55555555-5555-4555-8555-555555555555';
    if (kind === 'prompt') f.input.task += ' now deploy';
    if (kind === 'caller') f.input.caller = null;
    if (kind === 'owner') f.change(a => ({ ...a, ownerMessageId: 'new-owner' }));
    await assert.rejects(prepareScopedChild(f.input, f.dependencies));
    assert.equal(f.store.read(f.row.deliveryId).nativePreparation, undefined);
  }
});

test('authority changes during the native exchange leave intent unsettled', async t => {
  const f = fixture(t), original = f.dependencies.request;
  await assert.rejects(prepareScopedChild(f.input, { ...f.dependencies, request: async value => {
    const response = await original(value);
    if (value.type === 'prepareHelperCreation') f.change(a => ({ ...a, ownerMessageId: 'new-owner' }));
    return response;
  } }), /authority changed/);
  assert.equal(f.store.read(f.row.deliveryId).state, 'native-preparing');
});

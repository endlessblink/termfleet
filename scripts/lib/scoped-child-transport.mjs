import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createAssignmentScopeStore } from './assignment-scope.mjs';
import { readAssignmentScopeSources } from './scope-sources.mjs';
import { requestDaemon } from '../termfleetctl.mjs';

const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const fail = reason => { throw new Error(`Scoped helper held: ${reason}. The reservation is retained; do not retry it.`); };
const captureKeys = ['ownerId', 'generationId', 'issuingTurnId', 'callerReceiptRef', 'provider', 'sessionId'];

function receipt(response, type) {
  if (!response?.ok || response.value?.type !== type || response.value.receipt?.version !== 1) {
    fail(response?.error || response?.value?.message || 'native receipt unavailable');
  }
  return response.value.receipt;
}

/** Native preparation only. No shell, provider process, ordinary spawn or UI fallback. */
export async function prepareScopedChild({ reservationPath, caller, task, cwd, title },
  { readAuthority = input => readAssignmentScopeSources(caller, input), request = requestDaemon,
    newId = randomUUID, now = Date.now } = {}) {
  if (!caller?.botFolder || !uuid(caller.generationId) || !uuid(caller.issuingTurnId)
    || !digest(caller.callerReceiptRef) || !caller.sessionId) fail('current generation and issuing-turn caller receipt required');
  const directory = path.join(caller.botFolder, 'assignment-scopes');
  if (typeof reservationPath !== 'string' || path.dirname(reservationPath) !== directory
    || fs.realpathSync(directory) !== directory) fail('reservation must belong to the current bot');
  const id = path.basename(reservationPath, '.json');
  if (path.join(directory, id + '.json') !== reservationPath) fail('invalid reservation path');
  const store = createAssignmentScopeStore({ directory, readAuthority });
  const row = store.read(id);
  if (task !== row.policy.prompt || cwd !== row.policy.checkout) fail('task or checkout differs from the recorded assignment');
  const creationRequestId = newId(), targetPaneId = `terminal-${newId()}-${newId()}`;
  // Persist intent before the first external boundary. A timeout or crash must
  // never make this delivery look unused after reconstruction.
  const proposal = store.prepareNative(id, row.revision, { creationRequestId, targetPaneId });
  const captured = receipt(await request({ type: 'ownerAdmissionSnapshot', version: 1,
    callerReceiptRef: caller.callerReceiptRef }), 'ownerAdmission');
  const expected = { ownerId: caller.botId, generationId: caller.generationId,
    issuingTurnId: caller.issuingTurnId, callerReceiptRef: caller.callerReceiptRef,
    provider: caller.provider, sessionId: caller.sessionId };
  if (!uuid(captured.authorityId) || captureKeys.some(key => captured[key] !== expected[key])
    || captured.automaticCloseEnabled !== false || !Number.isFinite(captured.capturedAtMs)
    || Math.abs(now() - captured.capturedAtMs) > 30_000) fail('native owner capture does not match this current caller');
  const prepared = receipt(await request({ type: 'prepareHelperCreation', version: 1,
    authorityId: captured.authorityId, callerReceiptRef: caller.callerReceiptRef,
    creationRequestId, targetPaneId, scopePolicy: proposal.policy }), 'helperCreation');
  if (prepared.authorityId !== captured.authorityId || captureKeys.some(key => prepared[key] !== captured[key])
    || prepared.creationRequestId !== creationRequestId || prepared.targetPaneId !== targetPaneId
    || prepared.policySha256 !== proposal.policySha256 || !uuid(prepared.reservationId)
    || !digest(prepared.launchPolicyDigest) || prepared.state !== 'prepared'
    || typeof prepared.launchAvailable !== 'boolean' || prepared.scopeEnforced !== false
    || prepared.automaticCloseEnabled !== false) fail('native preparation binding differs');
  store.recordNativePreparation(id, row.revision + 1, prepared);
  return { version: 4, kind: 'scoped-helper', requestId: creationRequestId, projectId: proposal.projectId,
    provider: 'codex', task, ...(title ? { title } : {}), cwd, createdAt: now(),
    scopeCreation: { authorityId: captured.authorityId, creationRequestId,
      reservationId: prepared.reservationId, targetPaneId, policySha256: proposal.policySha256 } };
}

// Read-only service observation through the existing local sign-in route.
// Never reads credential files, browser storage, raw logs, or bot conversations.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { request } from 'playwright';
import { defaultDaemonSocket, requestDaemon } from './termfleetctl.mjs';

const botId = '99d8f8a371b9';
const output = new URL('../docs/audits/2026-12-02-bot-cutover-readiness.json', import.meta.url);
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const flag = value => typeof value === 'boolean' ? value : null;
const token = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value) ? value : null;
const selected = (value, choices) => choices.includes(value) ? value : null;
const fields = (source, names, project) => Object.fromEntries(names.map(name => [name, project(source?.[name])]));
const operations = rows => !Array.isArray(rows) ? null : {
  count: rows.length,
  ids: rows.map(row => token(row?.id)).filter(Boolean),
  unrecognizedIds: rows.filter(row => !token(row?.id)).length,
};
const deliveryStates = ['pending', 'uncertain', 'settled', 'failed-before-effect'];
const tracedDeliveryIds = ['3f63e229-507d-4404-ac4e-69e497d19b9b', '468b215f-ee05-471b-aaea-b3dad2a11760', '4ed795a6-87dd-4cf0-96e3-450ab3dd5ea9'];
const referenceId = value => typeof value === 'string' && /^[A-Za-z0-9_:.-]{1,300}$/.test(value) ? value : null;
const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : null;

function deliveryReference(reference) {
  if (!reference || typeof reference !== 'object') return null;
  const receiver = reference.bot_delivery;
  return {
    kind: selected(reference.kind, ['held', 'room', 'routine']),
    source_id: referenceId(reference.source_id), pane_id: referenceId(reference.pane_id),
    provider: selected(reference.provider, ['codex', 'claude', 'opencode']), session_id: token(reference.session_id),
    row_ids: Array.isArray(reference.row_ids) ? reference.row_ids.map(token).filter(Boolean) : null,
    deliveries: Array.isArray(reference.deliveries) ? reference.deliveries.map(row => ({
      marker: typeof row?.marker === 'string' && /^D-[a-f0-9]{8}$/.test(row.marker) ? row.marker : null, at: count(row?.at),
    })) : null,
    bot_delivery: receiver == null ? null : {
      version: count(receiver.version), bot_id: typeof receiver.bot_id === 'string' && /^[a-f0-9]{12}$/.test(receiver.bot_id) ? receiver.bot_id : null,
      generation_id: token(receiver.generation_id), text_sha256: sha256(receiver.text_sha256),
      send_id: typeof receiver.send_id === 'string' && /^auto-[a-f0-9]{64}$/.test(receiver.send_id) ? receiver.send_id : null,
    },
  };
}

function traceDeliveries(runtime) {
  const automatic = runtime?.automatic_actions;
  return tracedDeliveryIds.map(id => {
    const records = Array.isArray(automatic?.deliveries) ? automatic.deliveries.filter(row => row?.id === id) : [];
    const retained = Array.isArray(automatic?.retained) ? automatic.retained.filter(row => row?.id === id) : [];
    const metadata = row => ({
      id: token(row.id), version: count(row.version), at: count(row.at),
      kind: selected(row.kind, ['delivery']), label: selected(row.label, ['automatic delivery']),
      state: selected(row.state, deliveryStates),
      reason: selected(row.reason, ['interrupted operation', 'operation outcome unknown', 'delivery receipt persistence failed', 'operation settlement could not be persisted']),
      outcome: selected(row.outcome, ['absent-at-receiver', 'found-at-receiver']),
      receiptPresent: typeof row.receipt === 'string' && row.receipt.length > 0,
      receipt: typeof row.receipt === 'string' && /^(?:bot-message:[a-f0-9-]{1,100}|held:[A-Za-z0-9_:.-]{1,300})$/.test(row.receipt) ? row.receipt : null,
      reference: deliveryReference(row.reference),
    });
    return { id, deliveryRecordCount: records.length, retainedRecordCount: retained.length,
      deliveryRecords: records.map(metadata), retainedRecords: retained.map(metadata),
      conclusion: 'Runtime metadata alone does not establish not-sent or receipt-verified delivery. No settlement or replay was attempted.' };
  });
}

function safeRuntime(runtime) {
  const automatic = runtime?.automatic_actions, admission = runtime?.maintenance_admission;
  const maintenance = automatic?.maintenance;
  return {
    pid: count(runtime?.pid),
    loaded_at: typeof runtime?.loaded_at === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(runtime.loaded_at) ? runtime.loaded_at : null,
    source_sha256: typeof runtime?.source_sha256 === 'string' && /^[a-f0-9]{64}$/.test(runtime.source_sha256) ? runtime.source_sha256 : null,
    maintenance_admission: admission == null ? null : {
      protocol: selected(admission.protocol, ['maintenance-admission-v1']),
      ...fields(admission, ['sealed', 'handlers_settled', 'quiescence_verified'], flag),
      ...fields(admission, ['epoch', 'pending_handlers', 'registered_callbacks_active', 'retained', 'deliveries', 'timers', 'bot_replies', 'bot_sides'], count),
    },
    automatic_actions: automatic == null ? null : {
      protocol: selected(automatic.protocol, ['registered-automatic-drain-v1']),
      ...fields(automatic, ['paused', 'quiescence_verified'], flag),
      reason: selected(automatic.reason, ['bridge draining', 'automatic operation storage unavailable', 'startup maintenance pause', 'maintenance marker', 'maintenance marker unreadable']),
      timers: count(automatic.timers),
      active: operations(automatic.active),
      retained: operations(automatic.retained),
      deliveries: !Array.isArray(automatic.deliveries) ? null : {
        count: automatic.deliveries.length,
        byState: Object.fromEntries(deliveryStates.map(state => [state, ['pending', 'uncertain'].includes(state)
          ? operations(automatic.deliveries.filter(row => row?.state === state))
          : { count: automatic.deliveries.filter(row => row?.state === state).length }])),
        unrecognizedStates: automatic.deliveries.filter(row => !deliveryStates.includes(row?.state)).length,
      },
      delivery_history: automatic.delivery_history == null ? null : {
        ...fields(automatic.delivery_history, ['completed_limit', 'completed_omitted'], count),
        pending_retained_in_full: flag(automatic.delivery_history.pending_retained_in_full),
      },
      maintenance: maintenance == null ? null : {
        ...fields(maintenance, ['registered_callbacks_finished', 'registered_work_settled', 'delivery_receipts_settled', 'restart_boundary_proven'], flag),
        ...fields(maintenance, ['bot_replies', 'bot_sides'], count),
        active: operations(maintenance.active), retained: operations(maintenance.retained),
        errorPresent: typeof maintenance.error === 'string' && maintenance.error.length > 0,
      },
    },
  };
}

function keeperIdentity(result) {
  const value = result?.ok && result.value?.type === 'status' ? result.value : null;
  return value ? {
    pid: count(value.pid), reachable: flag(value.reachable), protocolVersion: count(value.protocolVersion),
    buildId: typeof value.buildId === 'string' && /^\d+:(?:\d+|unknown)$/.test(value.buildId) ? value.buildId : null,
    mode: selected(value.mode, ['embeddedFallback', 'externalDaemon']),
  } : null;
}

function keeperSessions(result) {
  if (!result?.ok || result.value?.type !== 'listSessions' || !Array.isArray(result.value.sessions)) return null;
  const rows = result.value.sessions;
  const live = rows.filter(row => row.lastExit == null);
  return { reportedCount: rows.length, reportedLiveCount: live.length,
    missingLivePids: live.filter(row => !(count(row.pid) > 0)).length,
    live: live.map(row => ({
      id: typeof row.id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(row.id) ? row.id : null,
      pid: count(row.pid), runtimeRunId: token(row.runtimeRunId),
    })).sort((a, b) => String(a.id).localeCompare(String(b.id))),
    limitation: 'Native registry reports live when lastExit is absent; contended per-session fields may be missing. No saved workspace or command text is used.' };
}

async function observeKeeper() {
  const socket = defaultDaemonSocket();
  const before = keeperIdentity(await requestDaemon({ type: 'status' }, socket));
  const sessions = keeperSessions(await requestDaemon({ type: 'listSessions' }, socket));
  const after = keeperIdentity(await requestDaemon({ type: 'status' }, socket));
  const stableIdentity = before?.reachable === true && before?.pid > 0 && before?.buildId != null && JSON.stringify(before) === JSON.stringify(after);
  return { observedAt: new Date().toISOString(), source: 'Canonical native socket: status, listSessions, status; existing connection only.',
    before, after, stableIdentity, sessions,
    zeroLiveSessionGate: stableIdentity && sessions?.reportedLiveCount === 0 ? 'zero_reported_at_snapshot' : 'not_met_or_unverified',
    safeToReplace: false,
    limitation: 'A point-in-time inventory does not seal new terminal admission or authorize keeper replacement.' };
}

function readiness(runtime) {
  const admission = runtime.maintenance_admission, automatic = runtime.automatic_actions;
  const missing = [];
  if (admission?.sealed !== true) missing.push('Mutation admission is not observed sealed.');
  if (admission?.handlers_settled !== true) missing.push('Admitted request handlers are not observed settled behind a seal.');
  if (automatic?.paused !== true || automatic?.timers !== 0) missing.push('Automatic work is not observed paused with all registered timers cancelled.');
  if (admission?.bot_replies !== 0 || admission?.bot_sides !== 0) missing.push('Zero active bot replies and side responders is not established.');
  if (automatic?.active?.count !== 0 || admission?.registered_callbacks_active !== 0) missing.push('Registered callbacks have not all finished.');
  if (!automatic?.maintenance || automatic.maintenance.errorPresent) missing.push('The maintenance marker and drain result are not observed successful.');
  if (!automatic?.retained || automatic.retained.unrecognizedIds || !automatic?.deliveries || automatic.deliveries.unrecognizedStates
    || automatic.deliveries.byState.pending.unrecognizedIds || automatic.deliveries.byState.uncertain.unrecognizedIds
    || automatic?.delivery_history?.pending_retained_in_full !== true) missing.push('Outstanding operation identities are incomplete.');
  // Historical unknowns are carried by the barrier, not replayed. Its aggregate
  // settled flag includes those obligations and is not an active-work predicate.
  return { state: missing.length ? 'not_drained' : 'registered_work_drained', safeToSignalOrRestart: false,
    missingEvidence: missing,
    retainedObligations: automatic?.retained?.ids ?? null,
    nextCheck: 'Bind this observation to the verified loaded process, preserve outstanding delivery identities, use the supported bridge-only release, and read back each carried obligation. Unknown deliveries must remain retained; exact receiver-backed settlement is allowed. This snapshot does not authorize replacing the terminal keeper.' };
}

if (process.argv.includes('--self-test')) {
  const id = '00000000-0000-4000-8000-000000000001';
  const secret = 'DO-NOT-EMIT-PRIVATE-CONTENT';
  const projected = safeRuntime({ pid: 42, loaded_at: '2026-12-02T00:00:00.000Z', source_sha256: 'a'.repeat(64),
    prompt: secret, maintenance_admission: { protocol: 'maintenance-admission-v1', sealed: false, bot_replies: 2, bot_sides: 1, pending_handlers: 3, private: secret },
    automatic_actions: { protocol: 'registered-automatic-drain-v1', paused: false, reason: secret, active: [{ id, label: secret, reference: { text: secret } }], retained: [],
      deliveries: [{ id, state: 'uncertain', text: secret }], timers: 4, maintenance: { error: secret, active: [], retained: [] } } });
  assert.equal(JSON.stringify(projected).includes(secret), false);
  assert.equal(projected.maintenance_admission.bot_replies, 2);
  assert.deepEqual(projected.automatic_actions.active.ids, [id]);
  assert.equal(projected.automatic_actions.deliveries.byState.uncertain.count, 1);
  assert.equal(readiness(projected).safeToSignalOrRestart, false);
  assert.equal(readiness(safeRuntime({})).state, 'not_drained');
  const drained = safeRuntime({ maintenance_admission: { sealed: true, handlers_settled: true, bot_replies: 0, bot_sides: 0, registered_callbacks_active: 0 },
    automatic_actions: { paused: true, timers: 0, active: [], retained: [{ id }], deliveries: [{ id, state: 'uncertain' }],
      delivery_history: { pending_retained_in_full: true }, maintenance: { active: [], retained: [{ id }] } } });
  assert.equal(readiness(drained).state, 'registered_work_drained', 'historical unknowns do not imply an active callback');
  assert.deepEqual(readiness(drained).retainedObligations, [id]);
  drained.maintenance_admission.bot_replies = 1;
  assert.equal(readiness(drained).state, 'not_drained', 'a live reply still prevents cutover');
  const native = keeperSessions({ ok: true, value: { type: 'listSessions', sessions: [
    { id: 'terminal-private-probe', pid: 42, runtimeRunId: id, lastExit: null, command: secret, initialCwd: secret, scrollback: secret },
    { id: 'ended', lastExit: { description: secret } },
  ] } });
  assert.equal(native.reportedLiveCount, 1);
  assert.equal(JSON.stringify(native).includes(secret), false);
  assert.equal(keeperSessions({ ok: false }), null);
  const traced = traceDeliveries({ automatic_actions: { deliveries: [{ id: tracedDeliveryIds[0], label: secret, receipt: secret,
    reference: { kind: 'routine', source_id: 'routine-id:1234', pane_id: 'bot:99d8f8a371b9', text: secret, password: secret }, text: secret }], retained: [] } });
  assert.equal(JSON.stringify(traced).includes(secret), false);
  assert.equal(traced[0].deliveryRecords[0].reference.source_id, 'routine-id:1234');
  console.log('Readiness projection self-test passed; no network requests made.');
} else {
  assert.equal(process.argv.length, 2, 'Only the read-only run or --self-test is supported.');
  const context = await request.newContext({ baseURL: 'http://127.0.0.1:7810', timeout: 10000 });
  try {
    const signIn = await context.get('/embed', { maxRedirects: 0 });
    assert.equal(signIn.status(), 302, 'Existing loopback sign-in must succeed.');
    const requestId = `audit-cutover-no-matching-request-${randomUUID()}`;
    const endpoint = `/api/action-evidence?bot_id=${botId}&request_id=${requestId}`;
    const response = await context.get(endpoint, { maxRedirects: 0 });
    assert.equal(response.status(), 200, 'Readiness metadata must remain authenticated.');
    const payload = await response.json();
    assert.equal(payload.scope?.bot_id, botId);
    assert.ok(Array.isArray(payload.events) && payload.events.length === 0, 'Nonmatching scope must exclude event content.');
    const runtime = safeRuntime(payload.runtime);
    assert.ok(runtime.pid > 0 && runtime.loaded_at && runtime.source_sha256, 'Loaded identity metadata is incomplete.');
    const keeper = await observeKeeper();
    const proof = { observedAt: new Date().toISOString(), kind: 'authenticated-read-only-bot-cutover-readiness',
      authProvenance: 'Existing loopback /embed route; API-only in-memory request session, not a human sign-in.',
      boundaries: { credentialFilesRead: false, cookieValuesReadOrPrinted: false, privateTranscriptsRead: false,
        browserOpened: false, stateChangingRequests: false, signalsSent: false, modelCalls: 0 },
      requests: [{ method: 'GET', path: '/embed', status: signIn.status(), redirectsFollowed: false },
        { method: 'GET', path: '/api/action-evidence', bot_id: botId, request_id: requestId, status: response.status(), returnedEvents: 0 }],
      runtime,
      keeper,
      tracedDeliveries: traceDeliveries(payload.runtime),
      workCoverage: { scope: 'Whole-bridge runtime aggregates; the bot filter applies only to the excluded action events.',
        runningReplies: runtime.maintenance_admission?.bot_replies ?? null,
        busySideResponders: runtime.maintenance_admission?.bot_sides ?? null,
        pendingRequestHandlers: runtime.maintenance_admission?.pending_handlers ?? null,
        queuedEntries: null, activeBotIds: null, pendingExecutionIds: null,
        broaderEndpointsNotQueried: ['/api/bots', '/api/where-we-stand', '/api/waiting'],
        limitation: 'Those endpoints do not offer a narrow metadata-only queue selector; no bot/group summaries or pending-question content were fetched.' },
      readiness: readiness(runtime),
    };
    fs.writeFileSync(output, JSON.stringify(proof, null, 2) + '\n');
    console.log(JSON.stringify({ proof: fileURLToPath(output), observedAt: proof.observedAt,
      bridge: { pid: runtime.pid, loadedAt: runtime.loaded_at, admission: runtime.maintenance_admission,
        automatic: { paused: runtime.automatic_actions?.paused, reason: runtime.automatic_actions?.reason,
          active: runtime.automatic_actions?.active?.count, retained: runtime.automatic_actions?.retained?.count,
          timers: runtime.automatic_actions?.timers } },
      keeper: { pid: keeper.before?.pid, stableIdentity: keeper.stableIdentity, liveSessions: keeper.sessions?.reportedLiveCount },
      readiness: proof.readiness }, null, 2));
  } finally { await context.dispose(); }
}

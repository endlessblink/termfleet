// Invoked by the fixed private lifecycle driver, with redirects already installed
// in its environment. Never imports or observes a live bot store.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Bots, runBrain } from '../../termcontrol/bridge/bots.mjs';
import { brainCommand, brainEnv } from '../../termcontrol/bridge/bot-run.mjs';
import { CodexEngines } from '../../termcontrol/bridge/codex-engine.mjs';
import { moveToRecord, RecordKeeper } from '../../termcontrol/bridge/chat-record.mjs';
import { ChatLines } from '../../termcontrol/core/chat-lines.mjs';
import { issueBotCaller, resolveBotCaller, ownerBatchCurrent } from '../lib/bot-caller.mjs';
import { findOwnerWords } from '../../termcontrol/bridge/owner-words.mjs';
import { AUTHENTICATED_MODEL_AUTH_FILE } from '../lib/bot-model-boundary.mjs';
import { AUTHENTICATED_CAMPAIGN_SCOPE } from '../lib/bot-model-authenticated.mjs';
import { createSyntheticLifecycleSpawn, createAuthenticatedLifecycleSpawn, LIFECYCLE_MODEL, LIFECYCLE_EFFORT,
  LIFECYCLE_REQUEST, LIFECYCLE_RESULT, LIFECYCLE_EXECUTABLE, LIFECYCLE_SCENARIOS,
  QUEUED_OWNER_REQUEST, QUEUED_OWNER_RESULT, queuedOwnerPublicationsMatch,
  BATCH_OWNER_REQUESTS, BATCH_OWNER_RESULT, queuedOwnerBatchPublicationsMatch,
  observeLifecycleReturn, lifecycleProofFacts } from '../lib/bot-model-lifecycle.mjs';

const [root, mode] = process.argv.slice(2);
if (!root?.startsWith('/tmp/tf-bot-lifecycle-') || fs.realpathSync(root) !== root || !['run', 'readback'].includes(mode)) throw Error('private_fixture_required');
const config = JSON.parse(fs.readFileSync(path.join(root, 'worker.json'), 'utf8'));
const authenticated = config.kind === 'authenticated';
if (config.scenario !== undefined && !LIFECYCLE_SCENARIOS.includes(config.scenario)) throw Error('private_fixture_required');
const queuedBatch = config.scenario === 'queued-owner-batch';
const queuedOwner = config.scenario === 'queued-owner' || queuedBatch;
const requests = queuedBatch ? [LIFECYCLE_REQUEST, ...BATCH_OWNER_REQUESTS]
  : queuedOwner ? [LIFECYCLE_REQUEST, QUEUED_OWNER_REQUEST] : [LIFECYCLE_REQUEST];
const results = queuedBatch ? [LIFECYCLE_RESULT, BATCH_OWNER_RESULT]
  : queuedOwner ? [LIFECYCLE_RESULT, QUEUED_OWNER_RESULT] : [LIFECYCLE_RESULT];
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
if (config.workspace !== path.join(root, 'workspace') || config.gatewaySocket !== path.join(root, 'gateway.sock')
  || (authenticated ? config.privateScope !== AUTHENTICATED_CAMPAIGN_SCOPE
    || config.authHome !== path.dirname(path.dirname(AUTHENTICATED_MODEL_AUTH_FILE)) || config.syntheticAuthFile !== undefined
    : config.privateScope !== 'private-bot-lifecycle-fixture' || !config.authHome?.startsWith('/tmp/tf-model-auth-')
      || config.syntheticAuthFile !== path.join(config.authHome, '.codex', 'auth.json'))) throw Error('private_fixture_required');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const privateOwnerWords = path.join(root, 'owner-words');
const callerOptions = { base: path.join(root, 'callers'), ownerWordsBase: privateOwnerWords };
let expectedArgs = null;
const adapter = authenticated ? createAuthenticatedLifecycleSpawn({ workspace: config.workspace, gatewaySocket: config.gatewaySocket,
  expectedArgs: () => expectedArgs, scenario: config.scenario }) : createSyntheticLifecycleSpawn({ ...config, expectedArgs: () => expectedArgs });
const engines = new CodexEngines({ spawnImpl: adapter.spawnImpl, startMs: 10000, turnStartMs: 10000 });
const keeper = new RecordKeeper({ retryMs: 50 });
const evidence = { accepted: false, ownerClaimPreserved: false, callerIssued: 0, hostCallerBound: 0,
  callerRevoked: 0, originalPromptUsed: false, dispatches: 0, canonical: null, policy: adapter.diagnostics,
  requests: [], admissions: [], queue: { afterFirstAck: false, firstClaimUnchanged: false, previousCallerRefused: false, maxActive: 0 },
  toolEvents: { started: 0, completed: 0, completedBeforeStart: 0, startedAfterCompleted: 0, pendingAtReturn: 0 } };
let phase = 'setup';
let activeDispatches = 0;
const acceptedMessages = [], callerEnvironments = [], issued = new Map();
const capabilities = [];
const bins = { codex: LIFECYCLE_EXECUTABLE };
const proofNonces = mode === 'run' ? ['', ...(queuedOwner ? ['-b'] : []), ...(queuedBatch ? ['-c'] : [])]
  .map(suffix => fs.readFileSync(path.join(config.workspace, `request-nonce${suffix}.txt`), 'utf8')) : [];
const bots = new Bots({ dir: path.join(root, 'bots'), bins, fill: () => null,
  checks: { home: config.authHome, socket: config.terminalSocket },
  callerIssuer: input => {
    const capability = issueBotCaller(input, callerOptions);
    evidence.callerIssued++; capabilities.push(capability);
    issued.set(input.issuingTurnId, { revoked: false });
    return { token: capability.token, updateSession: capability.updateSession,
      revoke() { capability.revoke(); evidence.callerRevoked++; issued.get(input.issuingTurnId).revoked = true;
        const request = evidence.requests.find(row => row.issuingTurnId === input.issuingTurnId); if (request) request.callerRevoked = true; } };
  },
  run: (bot, text, options) => {
    if (mode !== 'run') throw Error('restart_must_not_dispatch');
    evidence.dispatches++;
    const index = evidence.dispatches - 1;
    assert.ok(index < results.length);
    const originIndexes = queuedBatch && index === 1 ? [1, 2] : [index];
    assert.ok(originIndexes.every(origin => text.includes(requests[origin])));
    activeDispatches++; evidence.queue.maxActive = Math.max(evidence.queue.maxActive, activeDispatches);
    assert.equal(activeDispatches, 1, 'the second owner request must wait for the first result');
    expectedArgs = ['app-server', ...brainCommand(bot, text, { bins, extras: options.extras }).engine.config];
    const prompt = brainCommand(bot, text, { bins, extras: options.extras }).engine.prompt;
    const expectedDigest = createHash('sha256').update(prompt).digest('hex');
    assert.equal(bot.model, LIFECYCLE_MODEL); assert.equal(bot.effort, LIFECYCLE_EFFORT);
    const current = bots.read(bot.id), claim = current.ownerTaskReturn;
    const owners = originIndexes.map(origin => {
      const rows = bots.messages(bot.id).filter(row => row.role === 'operator' && row.sendId === `private-lifecycle-request-0${origin + 1}`);
      assert.equal(rows.length, 1); assert.equal(rows[0].text, requests[origin]); return rows[0];
    });
    const owner = owners.at(-1), slot = bots.running.get(bot.id);
    const requestIds = owners.flatMap(row => bots.handed.get(row.id)?.items ?? []);
    const admission = { claimState: ['accepted', 'executing', 'produced-unverified', 'blocked'].includes(claim?.state) ? claim.state : 'other',
      grantState: ['granted', 'blocked', 'cancelled', 'claimed'].includes(claim?.helperReturn?.state) ? claim.helperReturn.state : 'other',
      scopeKind: current.inflight?.workflowScope?.kind === 'owner-request-v1' ? 'owner-request-v1' : current.inflight?.workflowScope ? 'other' : 'none',
      originMatches: claim?.messageId === owner.id,
      signedOwnerMatches: owners.every(row => {
        const signed = findOwnerWords(row.id, { base: privateOwnerWords });
        return signed?.botId === bot.id && signed.text === row.text && signed.at === row.at;
      }),
      requestIdsMatch: requestIds.length > 0 && JSON.stringify(requestIds) === JSON.stringify(slot?.requestIds),
      canonicalOwnerPresent: owners.every(row => canonicalOwnerPresent(bots.folder(bot.id), row)) };
    evidence.admissions.push(admission);
    assert.equal(admission.signedOwnerMatches, true); assert.equal(admission.requestIdsMatch, true);
    evidence.ownerClaimPreserved = claim?.state === 'executing' && claim.helperReturn?.state === 'granted'
      && current.inflight?.workflowScope?.kind === 'owner-request-v1' && admission.originMatches;
    assert.equal(evidence.ownerClaimPreserved, true);
    const request = { messageId: claim.messageId, claimId: claim.claimId, generationId: bot.generationId,
      issuingTurnId: current.inflight.issuingTurnId, promptDigest: expectedDigest,
      sessionId: null, callerBound: false, callerRevoked: false, resultMatched: false, claimChecked: false, claimPreserved: false,
      toolOutcomes: { succeeded: 0, failed: 0, denied: 0, unknown: 0 } };
    if (queuedOwner) {
      const held = bots.queues.inHand(bot.id);
      assert.ok(held.length); assert.ok(Number.isSafeInteger(slot.startedAt) && slot.startedAt > 0);
      assert.ok(held.every(row => owners.some(origin => origin.id === row.of) && row.state === 'running' && row.turnAt === slot.startedAt));
      request.waitingIds = held.map(row => row.id); request.turnAt = slot.startedAt;
      if (queuedBatch) {
        request.origins = owners.map(row => ({ messageId: row.id, messageSha256: digest(row),
          requestIds: bots.handed.get(row.id).items, waitingIds: held.filter(entry => entry.of === row.id).map(entry => entry.id) }));
        assert.ok(request.origins.every(origin => origin.waitingIds.length));
        if (index === 1) {
          const origins = request.origins.map(({ waitingIds, ...origin }) => origin);
          assert.deepEqual(claim.ownerBatch, { version: 1, anchorMessageId: owner.id, origins });
          assert.equal(ownerBatchCurrent(claim, bots.strictTaskChat(bot.id)), true);
          assert.deepEqual(claim.requestIds, requestIds);
          const members = request.origins.map(origin => {
            const leaders = held.filter(entry => origin.waitingIds.includes(entry.id) && entry.ownerAdmission);
            assert.equal(leaders.length, 1); const leader = leaders[0];
            assert.equal(leader.ownerAdmission.claimId, claim.claimId);
            assert.equal(leader.ownerAdmission.core.messageDigest, origin.messageSha256);
            assert.deepEqual(leader.ownerAdmission.core.requestIds, origin.requestIds);
            return { entryId: leader.id, entryIds: origin.waitingIds, intentDigest: digest(leader.ownerAdmission.core) };
          });
          assert.deepEqual(claim.queuedOwner, { entryId: members[0].entryId, entryIds: members.flatMap(member => member.entryIds),
            intentDigest: digest(members), members });
          request.batchDigest = digest(claim.ownerBatch); admission.batchExact = true;
        }
      }
    }
    evidence.requests.push(request);
    // send() starts drain synchronously; its saved receipt is available before the native session event.
    if (index > 0) {
      assert.equal(issued.get(evidence.requests[index - 1].issuingTurnId)?.revoked, true);
      assert.throws(() => resolveBotCaller(callerEnvironments[index - 1], callerOptions));
      evidence.queue.previousCallerRefused = true;
      assert.notEqual(request.claimId, evidence.requests[0].claimId);
      assert.notEqual(request.issuingTurnId, evidence.requests[0].issuingTurnId);
    }
    const startedTools = new Set(), completedTools = new Set(), pendingTools = new Set();
    const runStartedAt = Date.now(), priorExits = { ...adapter.diagnostics.toolExit };
    return runBrain(bot, text, { ...options, bins, engines, timeoutMs: authenticated ? 180000 : 20000,
      env: { ...process.env, TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' }, onUsage: () => {},
      onEvent(event) {
        if (event.step?.id) {
          evidence.toolEvents.started++;
          if (completedTools.has(event.step.id)) evidence.toolEvents.startedAfterCompleted++;
          startedTools.add(event.step.id); pendingTools.add(event.step.id);
        }
        if (event.outcome?.id) {
          evidence.toolEvents.completed++;
          request.toolOutcomes[event.outcome.denied === true ? 'denied' : event.outcome.ok === true ? 'succeeded'
            : event.outcome.ok === false ? 'failed' : 'unknown']++;
          if (!startedTools.has(event.outcome.id)) evidence.toolEvents.completedBeforeStart++;
          completedTools.add(event.outcome.id); pendingTools.delete(event.outcome.id);
        }
        options.onEvent?.(event);
        if (event.session) {
          const caller = resolveBotCaller({ ...brainEnv(bot, {}), CODEX_THREAD_ID: event.session }, callerOptions);
          assert.equal(caller.botId, bot.id); assert.equal(caller.generationId, bot.generationId);
          assert.equal(caller.issuingTurnId, bots.read(bot.id).inflight.issuingTurnId);
          assert.equal(claim.messageId, acceptedMessages[originIndexes.at(-1)]?.id);
          assert.equal(caller.workflowScope.claimId, request.claimId);
          assert.equal(caller.workflowScope.originMessageId, request.messageId);
          assert.deepEqual(caller.workflowScope.requestIds, requestIds);
          request.sessionId = event.session; request.callerBound = true;
          callerEnvironments[index] = { ...brainEnv(bot, {}), CODEX_THREAD_ID: event.session };
          // This is host-side admission/session binding. The native file tool
          // receives no bridge caller capability through the outer clearenv.
          evidence.hostCallerBound++;
        }
      },
    }).then(result => {
      evidence.originalPromptUsed = adapter.diagnostics.promptDigests.includes(expectedDigest);
      request.originalPromptUsed = evidence.originalPromptUsed;
      request.elapsedMs = Date.now() - runStartedAt;
      request.toolExit = Object.fromEntries(Object.entries(adapter.diagnostics.toolExit).map(([key, count]) => [key, count - priorExits[key]]));
      evidence.toolEvents.pendingAtReturn = pendingTools.size;
      return observeLifecycleReturn(result, { expected: results[index], request,
        readClaim: () => bots.read(bot.id).ownerTaskReturn,
        readProofs: () => lifecycleProofFacts(config.workspace, proofNonces) });
    }).finally(() => { activeDispatches--; });
  },
});
bots.ownerWordsBase = privateOwnerWords;
bots.requirementsDir = path.join(root, 'requirements');
bots.recordKeeper = keeper;

function canonicalOwnerPresent(folder, owner) {
  let db;
  try {
    db = new DatabaseSync(path.join(folder, 'record', 'record.sqlite'), { readOnly: true });
    return db.prepare("SELECT payload FROM entries WHERE kind='owner-message'").all().some(row => {
      const saved = JSON.parse(JSON.parse(row.payload).line);
      return saved.id === owner.id && saved.text === owner.text && saved.sendId === owner.sendId;
    });
  } catch { return false; }
  finally { db?.close(); }
}

function canonical(folder) {
  const record = path.join(folder, 'record');
  if (fs.readdirSync(path.join(record, 'inbox')).some(name => /\.json(?:\.failed)?$/.test(name))) return null;
  const db = new DatabaseSync(path.join(record, 'record.sqlite'), { readOnly: true });
  const chat = new ChatLines(record);
  try {
    if (db.prepare("SELECT count(*) AS n FROM inbox WHERE status <> 'accepted'").get().n) return null;
    const original = row => JSON.parse(JSON.parse(row.payload).line);
    // Waiting changes are immutable entries; use the production projection, then
    // prove that it had no unaccepted inbox data and retain its durable history.
    const projected = queuedOwner ? chat.all().map(line => JSON.parse(line)) : [];
    const byId = new Map(projected.map(row => [row.id, row]));
    if (queuedOwner) {
      assert.equal(byId.size, projected.length); assert.equal(chat.refused.length, 0);
      if (fs.readdirSync(path.join(record, 'inbox')).some(name => /\.json(?:\.failed)?$/.test(name))) return null;
    }
    const decode = row => queuedOwner ? byId.get(original(row).id) : original(row);
    const rows = db.prepare("SELECT id,kind,payload FROM entries WHERE kind IN ('legacy-unknown','owner-message','bot-answer','chat-row','chat-row-change','chat-row-erase') ORDER BY ordinal").all()
      .filter(row => queuedOwner || ['owner-message', 'bot-answer'].includes(row.kind));
    const owners = rows.filter(row => row.kind === 'owner-message'), replies = rows.filter(row => row.kind === 'bot-answer');
    const waiting = queuedOwner ? rows.filter(row => row.kind === 'chat-row' && original(row).entry === 'waiting') : [];
    const state = db.prepare("SELECT s.state FROM states s JOIN entries e ON e.id=s.entry WHERE e.kind='owner-message'").all();
    return { owners: owners.length, replies: replies.length, ownerStates: state.map(row => row.state),
      ownerIds: owners.map(row => row.id), replyIds: replies.map(row => row.id),
      replyMatched: replies.length === results.length && replies.every((row, index) => JSON.parse(JSON.parse(row.payload).line).text === results[index]),
      ...(queuedOwner ? { waitingIds: waiting.map(row => row.id), exactReturns: (queuedBatch ? queuedOwnerBatchPublicationsMatch : queuedOwnerPublicationsMatch)({
        owners: owners.map(decode), replies: replies.map(decode), waiting: waiting.map(decode), requests: evidence.requests }) } : {}),
      digest: createHash('sha256').update(JSON.stringify(rows)).digest('hex') };
  } finally { chat.close(); db.close(); }
}

try {
  let id;
  if (mode === 'run') {
    const created = bots.create({ name: 'Private lifecycle proof', provider: 'codex', fallback: 'none', cwd: config.workspace });
    assert.equal(created.ok, true); id = created.bot.id;
    // Public model-choice metadata for this explicitly selected fixture model.
    // It does not assert live provider availability.
    fs.mkdirSync(path.join(process.env.TC_CODEX_HOME, '.codex'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(process.env.TC_CODEX_HOME, '.codex', 'models_cache.json'), JSON.stringify({ models: [
      { slug: LIFECYCLE_MODEL, visibility: 'list', display_name: LIFECYCLE_MODEL },
    ] }), { mode: 0o600 });
    assert.equal(bots.update(id, { model: LIFECYCLE_MODEL, effort: LIFECYCLE_EFFORT, notify: false }).ok, true);
    assert.equal(bots.preflight(bots.read(id)).ok, true);
    phase = 'record_migration';
    await moveToRecord(bots.folder(id), { approved: true }); keeper.keep(bots.folder(id));
    fs.writeFileSync(path.join(root, 'bot-id'), id, { mode: 0o600 });
    phase = 'owner_request';
    if (queuedOwner) adapter.onFirstStartAck(ack => {
      assert.equal(evidence.dispatches, 1); assert.equal(activeDispatches, 1); assert.equal(evidence.requests[0].resultMatched, false);
      assert.equal(ack.clientId, adapter.diagnostics.clientIds[0]);
      assert.equal(ack.turnId, adapter.diagnostics.nativeTurnIds[0]);
      assert.equal(ack.threadId, evidence.requests[0].sessionId);
      const before = bots.read(id), first = before.ownerTaskReturn;
      assert.equal(first.messageId, acceptedMessages[0].id);
      for (const [index, text] of requests.slice(1).entries()) {
        const accepted = bots.send(id, text, { owner: true, sendId: `private-lifecycle-request-0${index + 2}` });
        assert.equal(accepted.ok, true); assert.equal(accepted.queued, true);
        acceptedMessages.push(accepted.message);
        const after = bots.read(id);
        assert.deepEqual(after.ownerTaskReturn, first);
        assert.equal(after.inflight.issuingTurnId, before.inflight.issuingTurnId);
        assert.equal(evidence.dispatches, 1);
      }
      evidence.queue.afterFirstAck = true; evidence.queue.firstClaimUnchanged = true;
    });
    const accepted = bots.send(id, LIFECYCLE_REQUEST, { owner: true, sendId: 'private-lifecycle-request-01' });
    acceptedMessages.push(accepted.message);
    evidence.accepted = accepted.ok === true;
    assert.equal(evidence.accepted, true);
  } else {
    id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
    if (queuedOwner) evidence.requests = JSON.parse(fs.readFileSync(path.join(root, 'request-evidence.json'), 'utf8'));
    keeper.keep(bots.folder(id)); phase = 'restart_readback';
    bots.resumeInterrupted();
  }
  phase = 'completion';
  const completionStartedAt = Date.now(), limitMs = authenticated ? 210000 : 24000;
  const until = completionStartedAt + limitMs;
  let completed = false;
  while (Date.now() < until) {
    if (!bots.running.has(id) && !(bots.queues.get(id) ?? []).length) {
      if (evidence.admissions.some(admission => !admission.originMatches || admission.scopeKind !== 'owner-request-v1')) throw Error('owner_admission_not_exact');
      evidence.canonical = canonical(bots.folder(id));
      if (evidence.canonical?.replies === results.length) { completed = true; break; }
    }
    await delay(30);
  }
  evidence.completion = { deadlineReached: !completed, elapsedMs: Date.now() - completionStartedAt, limitMs };
  if (!completed) throw Error('completion_deadline');
  if (mode === 'run') {
    assert.equal(evidence.originalPromptUsed, true);
    for (const request of evidence.requests) {
      assert.equal(request.originalPromptUsed, true);
      if (request.observationFailed) throw Error('observation_failed');
      if (!request.resultMatched) throw Error('result_mismatch');
      if (!request.claimChecked || !request.claimPreserved) throw Error('claim_mismatch');
    }
  }
  assert.ok(evidence.canonical);
  assert.equal(evidence.canonical.replyMatched, true);
  assert.equal(bots.running.has(id), false); assert.equal(Boolean(bots.read(id).inflight), false);
  assert.equal(fs.readdirSync(callerOptions.base).filter(name => name.endsWith('.json')).length, 0);
  if (mode === 'run') {
    for (const request of evidence.requests) {
      request.callerRevoked = issued.get(request.issuingTurnId)?.revoked === true;
      assert.equal(request.callerRevoked, true);
    }
    if (queuedOwner) fs.writeFileSync(path.join(root, 'request-evidence.json'), JSON.stringify(evidence.requests), { flag: 'wx', mode: 0o600 });
  }
  if (queuedOwner) assert.equal(evidence.canonical.exactReturns, true);
  evidence.ownerState = bots.read(id).ownerTaskReturn?.state ?? null;
  evidence.sessionBound = typeof bots.read(id).sessions.codex === 'string';
  evidence.sessionId = bots.read(id).sessions.codex;
  evidence.generationId = bots.read(id).generationId;
  evidence.ownerClaimId = bots.read(id).ownerTaskReturn?.claimId ?? null;
  process.stdout.write(`${JSON.stringify({ status: 'passed', evidence })}\n`);
} catch (error) {
  const id = fs.existsSync(path.join(root, 'bot-id')) ? fs.readFileSync(path.join(root, 'bot-id'), 'utf8') : null;
  const current = id ? bots.read(id) : null;
  if (id && !evidence.canonical) try { evidence.canonical = canonical(bots.folder(id)); } catch { /* diagnostic only */ }
  const reason = ['completion_deadline', 'observation_failed', 'result_mismatch', 'claim_mismatch'].includes(error?.message)
    ? error.message : 'assertion_failed';
  process.stdout.write(`${JSON.stringify({ status: 'failed', phase, reason, evidence,
    state: { running: id ? bots.running.has(id) : false, blocked: current?.blocked?.code ?? null,
      ownerState: current?.ownerTaskReturn?.state ?? null, queued: id ? (bots.queues.get(id) ?? []).length : 0 } })}\n`);
  process.exitCode = 1;
} finally {
  engines.stopAll(); keeper.close();
  for (const capability of capabilities) capability.revoke();
}

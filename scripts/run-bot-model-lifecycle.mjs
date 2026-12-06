#!/usr/bin/env node
// Fixed opt-in real-provider proof. Imports do not run it. Only enumerated
// scenarios; no environment switches or independent counter.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { defaultDaemonSocket } from './termfleetctl.mjs';
import { AUTHENTICATED_MODEL_AUTH_FILE } from './lib/bot-model-boundary.mjs';
import { AUTHENTICATED_CAMPAIGN_DIRECTORY, AUTHENTICATED_CAMPAIGN_SCOPE,
  openAuthenticatedModelCampaign } from './lib/bot-model-authenticated.mjs';
import { createModelGateway } from './lib/bot-model-gateway.mjs';
import { LIFECYCLE_SCENARIOS, lifecycleProofFacts } from './lib/bot-model-lifecycle.mjs';

export const BOT_LIFECYCLE_ATTEMPTS = 6;
const worker = fileURLToPath(new URL('./fixtures/bot-model-lifecycle-worker.mjs', import.meta.url));

function privateDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700
    || fs.realpathSync(directory) !== directory) throw Error('private_directory_refused');
  return directory;
}

function workerEnvironment(root, authHome, terminalSocket) {
  const dir = name => privateDirectory(path.join(root, name));
  return { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: dir('home'), XDG_CONFIG_HOME: dir('config'),
    XDG_CACHE_HOME: dir('cache'), XDG_DATA_HOME: dir('data'), TC_CONFIG_DIR: dir('bridge'),
    TC_BOTS_HOME: dir('bot-workspaces'), TC_CODEX_HOME: dir('context'), TC_BOT_CHECK_HOME: authHome,
    TERMFLEET_REQ_DIR: dir('requirements'), TERMFLEET_DAEMON_SOCKET: terminalSocket, TC_PORT: '9',
    TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' };
}

async function runWorker(root, mode, env) {
  const child = spawn(process.execPath, [worker, root, mode], { env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let output = '', stopped = null;
  const stop = reason => { stopped = reason; try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } };
  child.stdout.on('data', chunk => { output += chunk; if (output.length > 64000) stop('worker_output_limit'); });
  const timer = setTimeout(() => stop('worker_deadline'), mode === 'run' ? 240000 : 30000);
  try {
    const [code] = await once(child, 'close');
    if (stopped) throw Error(stopped);
    const lines = output.trim().split('\n').filter(line => line.startsWith('{'));
    if (lines.length !== 1) throw Error('worker_receipt_refused');
    const result = JSON.parse(lines[0]);
    const evidence = safeLifecycleEvidence(result.evidence);
    if (code !== 0 || result.status !== 'passed') {
      const error = Error('worker_failed'); error.evidence = evidence;
      error.workerPhase = ['setup', 'record_migration', 'owner_request', 'restart_readback', 'completion'].includes(result.phase) ? result.phase : 'unknown';
      error.workerReason = ['completion_deadline', 'observation_failed', 'result_mismatch', 'claim_mismatch', 'assertion_failed'].includes(result.reason)
        ? result.reason : 'unknown';
      throw error;
    }
    return evidence;
  } finally { clearTimeout(timer); if (child.exitCode === null && child.signalCode === null) stop('worker_failed'); }
}

function safeProofFacts(input) {
  return Array.isArray(input) && input.length <= 3 ? input.map(row => ({
    slot: ['a', 'b', 'c'].includes(row?.slot) ? row.slot : 'unknown',
    state: ['matched', 'mismatch', 'missing', 'refused', 'unreadable'].includes(row?.state) ? row.state : 'unknown',
    exists: typeof row?.exists === 'boolean' ? row.exists : null,
    matches: row?.state === 'matched' && row?.exists === true && row?.matches === true,
  })) : [];
}

export function safeLifecycleEvidence(value = {}) {
  const number = input => Number.isSafeInteger(input) && input >= 0 && input <= 1000000 ? input : 0;
  const ids = input => Array.isArray(input) && input.length <= 10 && input.every(id => typeof id === 'string'
    && /^[0-9a-f-]{12,64}$/.test(id)) ? [...input] : [];
  const hashes = input => Array.isArray(input) && input.length <= 6 && input.every(id => typeof id === 'string'
    && /^[0-9a-f]{64}$/.test(id)) ? [...input] : [];
  const canonical = value?.canonical;
  const policy = value?.policy ?? {};
  const uuid = input => typeof input === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(input) ? input : null;
  const timestamp = input => Number.isSafeInteger(input) && input > 0 && input <= 8640000000000000 ? input : null;
  const buckets = (input, keys) => Object.fromEntries(keys.map(key => [key, number(input?.[key])]));
  const facts = input => input && typeof input === 'object' ? {
    ...Object.fromEntries(['returned', 'textPresent', 'errorPresent', 'exactText', 'exactBoundBatchCompletion', 'tokensInOrder', 'stopped', 'killed', 'limit', 'enginePending'].map(key => [key, input[key] === true])),
    errorClass: ['none', 'deadline', 'idle_deadline', 'stopped', 'killed', 'limit', 'incomplete', 'unknown'].includes(input.errorClass) ? input.errorClass : 'unknown',
    characters: number(input.characters), bytes: number(input.bytes), sha256: hashes([input.sha256])[0] ?? null,
    code: Number.isSafeInteger(input.code) && Math.abs(input.code) <= 65535 ? input.code : null,
    tokens: Array.isArray(input.tokens) && input.tokens.length <= 2 ? input.tokens.map(token => ({ occurrences: number(token?.occurrences), exactLines: number(token?.exactLines) })) : [],
  } : null;
  return {
    ...Object.fromEntries(['accepted', 'ownerClaimPreserved', 'originalPromptUsed', 'sessionBound'].map(key => [key, value?.[key] === true])),
    ...Object.fromEntries(['callerIssued', 'hostCallerBound', 'callerRevoked', 'dispatches'].map(key => [key, number(value?.[key])])),
    canonical: canonical ? { owners: number(canonical.owners), replies: number(canonical.replies),
      ownerStates: Array.isArray(canonical.ownerStates) && canonical.ownerStates.length <= 10
        ? canonical.ownerStates.map(state => ['open', 'closed'].includes(state) ? state : 'other') : [],
      ownerIds: ids(canonical.ownerIds), replyIds: ids(canonical.replyIds), replyMatched: canonical.replyMatched === true,
      exactReturns: canonical.exactReturns === true,
      waitingIds: ids(canonical.waitingIds),
      digest: typeof canonical.digest === 'string' && /^[0-9a-f]{64}$/.test(canonical.digest) ? canonical.digest : null } : null,
    policy: { ...Object.fromEntries(['processes', 'turns', 'policyConfirmed', 'refused', 'toolCompleted', 'suppressedStartAcks', 'historyReads'].map(key => [key, number(policy[key])])),
      toolExit: buckets(policy.toolExit, ['zero', 'nonzero', 'unknown']),
      promptDigests: hashes(policy.promptDigests), clientIds: ids(policy.clientIds), nativeTurnIds: ids(policy.nativeTurnIds), historyTurnIds: ids(policy.historyTurnIds),
      startAcks: Array.isArray(policy.startAcks) && policy.startAcks.length <= 2 ? policy.startAcks.map(ack => ({
        clientId: uuid(ack?.clientId), turnId: uuid(ack?.turnId), threadId: uuid(ack?.threadId) })) : [] },
    requests: Array.isArray(value?.requests) && value.requests.length <= 2 ? value.requests.map(request => ({
      messageId: ids([request?.messageId])[0] ?? null,
      ...Object.fromEntries(['claimId', 'generationId', 'issuingTurnId', 'sessionId'].map(key => [key, uuid(request?.[key])])),
      promptDigest: hashes([request?.promptDigest])[0] ?? null,
      waitingIds: ids(request?.waitingIds), turnAt: timestamp(request?.turnAt),
      ...(Array.isArray(request?.origins) ? { origins: request.origins.length <= 2 ? request.origins.map(origin => ({
        messageId: ids([origin?.messageId])[0] ?? null, messageSha256: hashes([origin?.messageSha256])[0] ?? null,
        waitingIds: ids(origin?.waitingIds), requestIds: Array.isArray(origin?.requestIds) && origin.requestIds.length <= 100
          && origin.requestIds.every(id => typeof id === 'string' && /^R-\d+$/.test(id)) ? [...origin.requestIds] : [],
      })) : [] } : {}),
      ...(request?.batchDigest !== undefined ? { batchDigest: hashes([request.batchDigest])[0] ?? null } : {}),
      ...Object.fromEntries(['callerBound', 'callerRevoked', 'resultMatched', 'claimChecked', 'claimPreserved', 'observationFailed', 'originalPromptUsed'].map(key => [key, request?.[key] === true])),
      resultFacts: facts(request?.resultFacts), proofs: safeProofFacts(request?.proofs), elapsedMs: number(request?.elapsedMs),
      toolExit: buckets(request?.toolExit, ['zero', 'nonzero', 'unknown']),
      toolOutcomes: buckets(request?.toolOutcomes, ['succeeded', 'failed', 'denied', 'unknown']),
    })) : [],
    admissions: Array.isArray(value?.admissions) && value.admissions.length <= 2 ? value.admissions.map(admission => ({
      claimState: ['accepted', 'executing', 'produced-unverified', 'blocked'].includes(admission?.claimState) ? admission.claimState : 'other',
      grantState: ['granted', 'blocked', 'cancelled', 'claimed'].includes(admission?.grantState) ? admission.grantState : 'other',
      scopeKind: ['owner-request-v1', 'none'].includes(admission?.scopeKind) ? admission.scopeKind : 'other',
      ...Object.fromEntries(['originMatches', 'signedOwnerMatches', 'requestIdsMatch', 'canonicalOwnerPresent'].map(key => [key, admission?.[key] === true])),
      ...(admission?.batchExact !== undefined ? { batchExact: admission.batchExact === true } : {}),
    })) : [],
    queue: { ...Object.fromEntries(['afterFirstAck', 'firstClaimUnchanged', 'previousCallerRefused'].map(key => [key, value?.queue?.[key] === true])),
      maxActive: number(value?.queue?.maxActive) },
    toolEvents: Object.fromEntries(['started', 'completed', 'completedBeforeStart', 'startedAfterCompleted', 'pendingAtReturn']
      .map(key => [key, number(value?.toolEvents?.[key])])),
    completion: value?.completion ? { deadlineReached: value.completion.deadlineReached === true,
      elapsedMs: number(value.completion.elapsedMs), limitMs: number(value.completion.limitMs) } : null,
    ownerState: ['accepted', 'executing', 'produced-unverified', 'blocked', 'cancelled'].includes(value?.ownerState) ? value.ownerState : null,
    sessionId: uuid(value?.sessionId), generationId: uuid(value?.generationId), ownerClaimId: uuid(value?.ownerClaimId),
  };
}

export function lifecycleEvidencePasses(first, second, scenario = 'normal') {
  const batch = scenario === 'queued-owner-batch', queued = scenario === 'queued-owner' || batch;
  const count = queued ? 2 : 1, effects = batch ? 3 : count, owners = batch ? 3 : count;
  return LIFECYCLE_SCENARIOS.includes(scenario)
    && first?.accepted === true && first.ownerClaimPreserved === true && first.callerIssued === count
    && first.hostCallerBound === count && first.callerRevoked === count && first.originalPromptUsed === true
    && first.dispatches === count && first.policy?.processes === 1 && first.policy.turns === count
    && first.policy.policyConfirmed === 1 && first.policy.refused === 0 && first.policy.toolCompleted === effects
    && first.policy.clientIds?.length === count && first.policy.nativeTurnIds?.length === count
    && first.policy.suppressedStartAcks === (scenario === 'lost-start-ack' ? 1 : 0)
    && (scenario === 'lost-start-ack'
      ? first.policy.historyReads >= 1 && first.policy.historyReads <= 100
        && isDeepStrictEqual(first.policy.historyTurnIds, first.policy.nativeTurnIds)
      : first.policy.historyReads === 0 && first.policy.historyTurnIds?.length === 0)
    && first.toolEvents?.started === effects && first.toolEvents.completed === effects
    && first.toolEvents.completedBeforeStart === 0 && first.toolEvents.startedAfterCompleted === 0
    && first.toolEvents.pendingAtReturn === 0
    && first.canonical?.owners === owners && first.canonical.replies === count && first.canonical.replyMatched === true
    && first.canonical.ownerIds?.length === owners && first.canonical.replyIds?.length === count
    && /^[0-9a-f]{64}$/.test(first.canonical.digest)
    && isDeepStrictEqual(first.canonical.ownerStates, Array(owners).fill('closed')) && first.sessionBound === true
    && first.ownerState === 'produced-unverified' && second?.ownerState === first.ownerState
    && Boolean(first.sessionId && first.generationId && first.ownerClaimId)
    && first.sessionId === second.sessionId && first.generationId === second.generationId && first.ownerClaimId === second.ownerClaimId
    && second?.dispatches === 0 && second.policy?.processes === 0 && second.policy.turns === 0
    && second.policy.toolCompleted === 0 && second.policy.suppressedStartAcks === 0 && second.policy.historyReads === 0
    && second.callerIssued === 0 && second.toolEvents?.started === 0 && second.toolEvents.completed === 0
    && second.toolEvents.pendingAtReturn === 0
    && isDeepStrictEqual(first.canonical, second.canonical)
    && (!queued || queuedOwnerEvidencePasses(first, second))
    && (!batch || queuedBatchEvidencePasses(first));
}

function queuedBatchEvidencePasses(first) {
  const requests = first.requests;
  if (!requests?.every((request, index) => request.origins?.length === index + 1)
    || first.admissions?.[1]?.batchExact !== true || first.admissions[1].canonicalOwnerPresent !== true) return false;
  const origins = requests.flatMap(request => request.origins), ids = origins.flatMap(origin => origin.requestIds);
  const batch = { version: 1, anchorMessageId: requests[1].messageId,
    origins: requests[1].origins.map(({ waitingIds, ...origin }) => origin) };
  return new Set(origins.map(origin => origin.messageId)).size === 3
    && ids.length >= 3 && new Set(ids).size === ids.length
    && requests.every(request => request.messageId === request.origins.at(-1).messageId
      && isDeepStrictEqual(request.waitingIds, request.origins.flatMap(origin => origin.waitingIds))
      && request.origins.every(origin => origin.messageId && /^[a-f0-9]{64}$/.test(origin.messageSha256)
        && origin.requestIds.length > 0 && origin.waitingIds.length > 0))
    && requests[1].batchDigest === createHash('sha256').update(JSON.stringify(batch)).digest('hex');
}

function queuedOwnerEvidencePasses(first, second) {
  const requests = first.requests, acks = first.policy.startAcks;
  return first.queue?.afterFirstAck === true && first.queue.firstClaimUnchanged === true
    && first.queue.previousCallerRefused === true && first.queue.maxActive === 1
    && first.canonical.exactReturns === true && requests?.length === 2 && acks?.length === 2
    && first.admissions?.length === 2 && first.admissions.every(admission => admission.claimState === 'executing'
      && admission.grantState === 'granted' && admission.scopeKind === 'owner-request-v1'
      && admission.originMatches === true && admission.signedOwnerMatches === true && admission.requestIdsMatch === true)
    && ['messageId', 'claimId', 'issuingTurnId', 'promptDigest', 'turnAt'].every(key => new Set(requests.map(request => request[key])).size === 2)
    && requests.every(request => request.turnAt && request.waitingIds?.length)
    && new Set(requests.flatMap(request => request.waitingIds)).size === requests.flatMap(request => request.waitingIds).length
    && first.canonical.waitingIds?.length === requests.flatMap(request => request.waitingIds).length
    && requests.every((request, index) => request.callerBound === true && request.callerRevoked === true
      && request.resultMatched === true && request.claimPreserved === true && request.messageId && request.claimId && request.issuingTurnId
      && request.sessionId === first.sessionId && request.generationId === first.generationId
      && request.promptDigest === first.policy.promptDigests?.[index]
      && acks[index].threadId === first.sessionId && acks[index].clientId === first.policy.clientIds[index]
      && acks[index].turnId === first.policy.nativeTurnIds[index])
    && new Set(first.policy.clientIds).size === 2 && new Set(first.policy.nativeTurnIds).size === 2
    && requests[1].claimId === first.ownerClaimId && isDeepStrictEqual(second.requests, requests)
    && second.queue?.maxActive === 0 && second.queue.afterFirstAck === false && second.policy.startAcks?.length === 0;
}

function proofMatches(workspace, nonce, suffix = '') {
  const file = path.join(workspace, `tool-proof${suffix}.txt`);
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    return stat.isFile() && stat.uid === process.getuid() && stat.nlink === 1 && stat.size === Buffer.byteLength(nonce)
      && fs.readFileSync(fd, 'utf8') === nonce;
  } catch { return false; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

export function lifecycleScenarioFromArgs(args) {
  if (!Array.isArray(args) || args.length > 1 || (args.length === 1 && !LIFECYCLE_SCENARIOS.includes(args[0]))) {
    throw Error('lifecycle_options_refused');
  }
  return args[0] ?? 'normal';
}

export async function runAuthenticatedBotLifecycle(...args) {
  const scenario = lifecycleScenarioFromArgs(args);
  let budget, gateway, root, workspace, before = null, after = null, phase = 'campaign';
  const proofNonces = [];
  const receipt = { status: 'failed', scope: 'private-owner-native-file-tool-canonical-restart', scenario,
    counters: { campaignLimit: 10000, attemptLimit: BOT_LIFECYCLE_ATTEMPTS,
    usedBefore: null, usedAfter: null }, result: { lifecycle: false, proof: false, restartNoCalls: false },
    failure: null, evidence: null, gateway: null, artifact: null };
  try {
    budget = openAuthenticatedModelCampaign(); before = budget.snapshot().used;
    phase = 'preflight';
    // Metadata only; it is never connected to or mounted into a model process.
    const terminalSocket = defaultDaemonSocket({}), terminal = fs.lstatSync(terminalSocket);
    if (!terminal.isSocket() || terminal.uid !== process.getuid()) throw Error('terminal_metadata_refused');
    root = fs.mkdtempSync('/tmp/tf-bot-lifecycle-');
    workspace = privateDirectory(path.join(root, 'workspace'));
    const nonce = randomUUID(); fs.writeFileSync(path.join(workspace, 'request-nonce.txt'), nonce, { mode: 0o600 });
    proofNonces.push(nonce);
    const secondNonce = ['queued-owner', 'queued-owner-batch'].includes(scenario) ? randomUUID() : null;
    if (secondNonce) fs.writeFileSync(path.join(workspace, 'request-nonce-b.txt'), secondNonce, { mode: 0o600 });
    if (secondNonce) proofNonces.push(secondNonce);
    const thirdNonce = scenario === 'queued-owner-batch' ? randomUUID() : null;
    if (thirdNonce) fs.writeFileSync(path.join(workspace, 'request-nonce-c.txt'), thirdNonce, { mode: 0o600 });
    if (thirdNonce) proofNonces.push(thirdNonce);
    const gatewaySocket = path.join(root, 'gateway.sock');
    phase = 'gateway';
    gateway = createModelGateway({ budget, privateScope: AUTHENTICATED_CAMPAIGN_SCOPE, attemptLimit: BOT_LIFECYCLE_ATTEMPTS });
    gateway.listen(gatewaySocket); await once(gateway, 'listening'); fs.chmodSync(gatewaySocket, 0o600);
    const authHome = path.dirname(path.dirname(AUTHENTICATED_MODEL_AUTH_FILE));
    fs.writeFileSync(path.join(root, 'worker.json'), JSON.stringify({ kind: 'authenticated', workspace, gatewaySocket,
      privateScope: AUTHENTICATED_CAMPAIGN_SCOPE, authHome, terminalSocket, scenario }), { mode: 0o600 });
    const env = workerEnvironment(root, authHome, terminalSocket);
    phase = 'owner_lifecycle'; const first = await runWorker(root, 'run', env);
    const usedBeforeRestart = budget.snapshot().used;
    phase = 'restart_readback'; const second = await runWorker(root, 'readback', env);
    receipt.result = { lifecycle: lifecycleEvidencePasses(first, second, scenario),
      proof: proofMatches(workspace, nonce) && (!secondNonce || proofMatches(workspace, secondNonce, '-b'))
        && (!thirdNonce || proofMatches(workspace, thirdNonce, '-c')),
      restartNoCalls: budget.snapshot().used === usedBeforeRestart };
    // Worker emits only fixed booleans/counts, random IDs and content digests.
    // There are no prompts, tool args/output, model text, auth or headers here.
    receipt.evidence = { first, second };
    if (!Object.values(receipt.result).every(Boolean)) throw Error('lifecycle_proof_missing');
    receipt.status = 'passed';
  } catch (error) {
    const allowed = ['private_directory_refused', 'worker_failed', 'worker_receipt_refused', 'worker_deadline', 'worker_output_limit',
      'terminal_metadata_refused', 'lifecycle_proof_missing'];
    receipt.failure = { phase, reason: allowed.includes(error?.message) ? error.message : 'operation_failed' };
    if (error?.evidence) receipt.evidence = { failedWorker: safeLifecycleEvidence(error.evidence), workerPhase: error.workerPhase, workerReason: error.workerReason };
  } finally {
    const failed = () => { receipt.status = 'failed'; receipt.failure = { phase: 'cleanup', reason: 'cleanup_failed' }; };
    try { if (gateway) { gateway.closeAllConnections(); await new Promise(resolve => gateway.close(resolve)); receipt.gateway = gateway.modelDiagnostics(); } } catch { failed(); }
    try { if (budget) after = budget.snapshot().used; } catch { failed(); }
    try { budget?.close(); } catch { failed(); }
    if (workspace && proofNonces.length) {
      try { receipt.proofs = safeProofFacts(lifecycleProofFacts(workspace, proofNonces)); }
      catch { receipt.proofs = []; failed(); }
    }
    try { if (root) fs.rmSync(root, { recursive: true, force: true }); } catch { failed(); }
  }
  receipt.counters.usedBefore = before; receipt.counters.usedAfter = after;
  if (before !== null) {
    try {
      const directory = privateDirectory(path.join(AUTHENTICATED_CAMPAIGN_DIRECTORY, 'receipts'));
      receipt.artifact = path.join(directory, `${randomUUID()}.json`);
      fs.writeFileSync(receipt.artifact, JSON.stringify(receipt, null, 2), { flag: 'wx', mode: 0o600 });
    } catch { receipt.status = 'failed'; receipt.failure = { phase: 'receipt', reason: 'write_failed' }; receipt.artifact = null; }
  }
  return receipt;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const receipt = await runAuthenticatedBotLifecycle(...process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(receipt)}\n`);
  process.exitCode = receipt.status === 'passed' ? 0 : 1;
}

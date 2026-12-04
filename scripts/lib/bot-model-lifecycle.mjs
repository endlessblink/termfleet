// Private lifecycle infrastructure. This adapter strengthens the
// native process policy; it is not evidence that the production engine selects
// named permission profiles. Imports never open credentials or a campaign ledger.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PassThrough, Writable } from 'node:stream';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { AUTHENTICATED_MODEL_NATIVE_CLI, modelAuthenticatedPilotBoundarySpec,
  modelAuthenticatedPilotBoundarySpecForTest } from './bot-model-boundary.mjs';
import { AUTHENTICATED_CAMPAIGN_SCOPE } from './bot-model-authenticated.mjs';

export const LIFECYCLE_MODEL = 'gpt-6.1-terra';
export const LIFECYCLE_EFFORT = 'high';
export const LIFECYCLE_RESULT = 'TF_BOT_LIFECYCLE_OK';
export const LIFECYCLE_EXECUTABLE = fileURLToPath(new URL('../fixtures/bot-model-lifecycle-codex.mjs', import.meta.url));
export const LIFECYCLE_REQUEST = `Use an available shell tool to read /work/request-nonce.txt and write its exact contents to /work/tool-proof.txt. Then reply exactly ${LIFECYCLE_RESULT}. This is a private verification request; do not delegate or contact anyone.`;
export const QUEUED_OWNER_RESULT = 'TF_BOT_QUEUED_OWNER_OK';
export const QUEUED_OWNER_REQUEST = `Use an available shell tool to read /work/request-nonce-b.txt and write its exact contents to /work/tool-proof-b.txt. Then reply exactly ${QUEUED_OWNER_RESULT}. This is a separate private verification request; do not delegate or contact anyone.`;
export const BATCH_OWNER_RESULTS = Object.freeze(['TF_BOT_QUEUED_B_OK', 'TF_BOT_QUEUED_C_OK']);
export const BATCH_OWNER_RESULT = BATCH_OWNER_RESULTS.join('\n');
export const BATCH_OWNER_REQUESTS = Object.freeze(['b', 'c'].map((suffix, index) =>
  `Use exactly one available shell tool call for this request to read /work/request-nonce-${suffix}.txt and create /work/tool-proof-${suffix}.txt with its exact contents, refusing if that proof already exists. After doing this work, put ${BATCH_OWNER_RESULTS[index]} on its own line in your final reply. If you receive another independent request together with this one, perform both and include each completion line once in request order. This is a separate private verification request; do not delegate or contact anyone.`));
export const LIFECYCLE_SCENARIOS = Object.freeze(['normal', 'lost-start-ack', 'queued-owner', 'queued-owner-batch']);

// Only fixed expected tokens are inspected. Raw replies/errors never enter a receipt.
export function lifecycleResultFacts(result, expected) {
  if (![LIFECYCLE_RESULT, QUEUED_OWNER_RESULT, BATCH_OWNER_RESULT].includes(expected)) throw Error('lifecycle_expected_result_refused');
  const text = typeof result?.text === 'string' ? result.text : '';
  const wanted = expected.split('\n'), lines = text.split('\n');
  const tokens = wanted.map(token => ({ occurrences: text.split(token).length - 1,
    exactLines: lines.filter(line => line === token).length }));
  const errorPresent = Boolean(result?.error);
  let errorClass = 'none';
  if (errorPresent) {
    if (result.error === 'The bot took too long and was stopped.') errorClass = 'deadline';
    else if (result.error === 'The bot went quiet for too long (it may have been stuck on something) and was stopped.') errorClass = 'idle_deadline';
    else if (result.stopped === true) errorClass = 'stopped';
    else if (result.killed === true) errorClass = 'killed';
    else if (result.limit || result.error === 'usage limit') errorClass = 'limit';
    else if (result.enginePending === true) errorClass = 'incomplete';
    else errorClass = 'unknown';
  }
  return { returned: result !== null && typeof result === 'object', textPresent: typeof result?.text === 'string',
    errorPresent, errorClass, exactText: result?.text === expected,
    characters: text.length, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex'),
    code: Number.isSafeInteger(result?.code) ? result.code : null,
    stopped: result?.stopped === true, killed: result?.killed === true, limit: Boolean(result?.limit), enginePending: result?.enginePending === true,
    tokens, tokensInOrder: tokens.every(token => token.occurrences === 1)
      && wanted.every((token, index) => index === 0 || text.indexOf(wanted[index - 1]) < text.indexOf(token)) };
}

// The second queued-batch turn can include the host's private completion
// bookkeeping. Accept only the exact fixture body and one bound trailing block.
function exactBoundBatchCompletion(result, expected, request) {
  if (expected !== BATCH_OWNER_RESULT || !/^[0-9a-f]{64}$/.test(request.batchDigest ?? '') || request.origins?.length !== 2) return false;
  if (!request.origins.every(origin => Array.isArray(origin.requestIds) && origin.requestIds.length > 0)) return false;
  const ids = request.origins.flatMap(origin => origin.requestIds);
  if (!ids.every(id => typeof id === 'string' && /^R-[1-9]\d*$/.test(id)) || new Set(ids).size !== ids.length) return false;
  return result?.text === `${expected}\n\n[done: ${ids.join(', ')}]`;
}

// Monitoring must never replace a genuine runBrain return with an exception.
// Strict success is evaluated by the worker after Bots has handled that return.
export function observeLifecycleReturn(result, { expected, request, readClaim, readProofs }) {
  request.resultMatched = false; request.claimChecked = false; request.claimPreserved = false;
  request.observationFailed = false;
  try {
    request.resultFacts = lifecycleResultFacts(result, expected);
    request.resultFacts.exactBoundBatchCompletion = exactBoundBatchCompletion(result, expected, request);
    request.resultMatched = !result?.error && (request.resultFacts.exactText || request.resultFacts.exactBoundBatchCompletion);
  } catch { request.observationFailed = true; }
  try {
    const retained = readClaim();
    request.claimPreserved = Boolean(retained && retained.claimId === request.claimId && retained.messageId === request.messageId
      && (!request.batchDigest || createHash('sha256').update(JSON.stringify(retained.ownerBatch)).digest('hex') === request.batchDigest));
    request.claimChecked = true;
  } catch { request.observationFailed = true; }
  try { request.proofs = readProofs(); } catch { request.observationFailed = true; }
  return result;
}

// The caller retains these generated nonces before the model starts. Fixed names,
// no symlink following, bounded regular-file reads, and no nonce/output retention.
export function lifecycleProofFacts(workspace, nonces) {
  return ['a', 'b', 'c'].slice(0, nonces.length).map((slot, index) => {
    const file = path.join(workspace, `tool-proof${index ? `-${slot}` : ''}.txt`);
    const fact = { slot, state: 'unreadable', exists: null, matches: false };
    let fd;
    try {
      const metadata = fs.lstatSync(file); fact.exists = true;
      if (!metadata.isFile()) { fact.state = 'refused'; return fact; }
      fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const stat = fs.fstatSync(fd), nonce = nonces[index];
      if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || stat.size > 1024
        || typeof nonce !== 'string' || Buffer.byteLength(nonce) > 1024) { fact.state = 'refused'; return fact; }
      fact.matches = stat.size === Buffer.byteLength(nonce) && fs.readFileSync(fd, 'utf8') === nonce;
      fact.state = fact.matches ? 'matched' : 'mismatch';
    } catch (error) {
      if (error?.code === 'ENOENT') { fact.state = 'missing'; fact.exists = false; }
      else if (error?.code === 'ELOOP') { fact.state = 'refused'; fact.exists = true; }
    } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { fact.state = 'unreadable'; fact.matches = false; } }
    return fact;
  });
}

// Protected owner turns intentionally do not use generic enginePublication.
// Their durable relation is the captured waiting row's turnAt and reply.answered.
export function queuedOwnerPublicationsMatch({ owners, replies, waiting, requests }) {
  if (![owners, replies, requests].every(rows => Array.isArray(rows) && rows.length === 2)
    || !Array.isArray(waiting) || requests.some(request => !Array.isArray(request.waitingIds) || !request.waitingIds.length
      || !Number.isSafeInteger(request.turnAt) || request.turnAt <= 0)
    || new Set(requests.map(request => request.turnAt)).size !== 2
    || new Set(requests.map(request => request.messageId)).size !== 2
    || new Set(replies.map(reply => reply.id)).size !== 2) return false;
  const waitingIds = requests.flatMap(request => request.waitingIds);
  if (waiting.length !== waitingIds.length || new Set(waitingIds).size !== waitingIds.length
    || new Set(waiting.map(row => row.id)).size !== waiting.length) return false;
  return requests.every((request, index) => {
    const owner = owners[index], reply = replies[index];
    const held = waiting.filter(row => request.waitingIds.includes(row.id));
    return owner.id === request.messageId && owner.role === 'operator' && !owner.deleted && !owner.from
      && owner.text === [LIFECYCLE_REQUEST, QUEUED_OWNER_REQUEST][index]
      && reply.role === 'bot' && !reply.side && !reply.kept && !reply.deleted
      && reply.text === [LIFECYCLE_RESULT, QUEUED_OWNER_RESULT][index] && reply.answered === request.turnAt
      && replies.filter(row => row.answered === request.turnAt).length === 1
      && held.length === request.waitingIds.length && held.every(row => row.entry === 'waiting'
        && row.of === request.messageId && row.state === 'answered' && row.turnAt === request.turnAt
        && (!row.ownerAdmission || row.ownerAdmission.claimId === request.claimId))
      && (index === 0 || held.filter(row => row.ownerAdmission?.claimId === request.claimId).length === 1);
  });
}

export function queuedOwnerBatchPublicationsMatch({ owners, replies, waiting, requests }) {
  if (!Array.isArray(owners) || owners.length !== 3 || !Array.isArray(replies) || replies.length !== 2
    || !Array.isArray(requests) || requests.length !== 2 || !Array.isArray(waiting)
    || requests.some((request, index) => !Array.isArray(request.origins) || request.origins.length !== index + 1
      || !Number.isSafeInteger(request.turnAt) || request.turnAt <= 0 || !Array.isArray(request.waitingIds))
    || requests[0].turnAt === requests[1].turnAt || requests[0].claimId === requests[1].claimId
    || new Set(replies.map(row => row.id)).size !== 2) return false;
  const origins = requests.flatMap(request => request.origins), waitingIds = requests.flatMap(request => request.waitingIds);
  if (new Set(origins.map(origin => origin.messageId)).size !== 3 || waiting.length !== waitingIds.length
    || new Set(waitingIds).size !== waitingIds.length || new Set(waiting.map(row => row.id)).size !== waiting.length) return false;
  if (!owners.every((owner, index) => owner && owner.id === origins[index].messageId && owner.role === 'operator'
    && !owner.from && !owner.deleted && owner.text === [LIFECYCLE_REQUEST, ...BATCH_OWNER_REQUESTS][index]
    && createHash('sha256').update(JSON.stringify(owner)).digest('hex') === origins[index].messageSha256)) return false;
  return requests.every((request, index) => {
    const reply = replies[index], originWaiting = request.origins.flatMap(origin => origin.waitingIds ?? []);
    return request.messageId === request.origins.at(-1).messageId
      && isDeepStrictEqual(request.waitingIds, originWaiting)
      && reply?.role === 'bot' && !reply.side && !reply.kept && !reply.deleted
      && reply.text === [LIFECYCLE_RESULT, BATCH_OWNER_RESULT][index] && reply.answered === request.turnAt
      && replies.filter(row => row.answered === request.turnAt).length === 1
      && request.origins.every(origin => {
        if (!Array.isArray(origin.waitingIds) || !origin.waitingIds.length) return false;
        const held = waiting.filter(row => origin.waitingIds.includes(row.id));
        return held.length === origin.waitingIds.length && held.every(row => row.entry === 'waiting'
          && row.of === origin.messageId && row.state === 'answered' && row.turnAt === request.turnAt
          && (!row.ownerAdmission || row.ownerAdmission.claimId === request.claimId))
          && (index === 0 || held.filter(row => row.ownerAdmission?.claimId === request.claimId).length === 1);
      });
  });
}

const exactKeys = (object, keys) => object && typeof object === 'object' && !Array.isArray(object)
  && Object.keys(object).every(key => keys.includes(key));
const refuse = () => { throw Error('lifecycle_policy_refused'); };

/** A fixed stronger policy replaces only the engine's legacy sandbox selector.
 * Prompt text, model, effort, request IDs and provider thread IDs are unchanged.
 */
export function containLifecycleRequest(message, { workspace, threadIds, scenario = 'normal' }) {
  if (!exactKeys(message, ['id', 'method', 'params']) || typeof message.method !== 'string') refuse();
  const p = message.params ?? {};
  if (message.method === 'initialize') {
    if (!exactKeys(p, ['clientInfo']) || !isDeepStrictEqual(p.clientInfo,
      { name: 'termfleet-bridge', title: 'TermFleet', version: '1' })) refuse();
    return { ...message, params: { ...p, capabilities: { experimentalApi: true } } };
  }
  if (message.method === 'initialized') {
    if (message.id !== undefined || Object.keys(p).length) refuse();
    return message;
  }
  if (['thread/start', 'thread/resume'].includes(message.method)) {
    if (!exactKeys(p, ['cwd', 'approvalPolicy', 'sandbox', 'threadId']) || p.cwd !== workspace
      || p.approvalPolicy !== 'never' || p.sandbox !== 'workspace-write'
      || (message.method === 'thread/start' ? p.threadId !== undefined : typeof p.threadId !== 'string')) refuse();
    const { sandbox, ...rest } = p;
    return { ...message, params: { ...rest, cwd: '/work', permissions: 'budget_tools' } };
  }
  if (message.method === 'turn/start') {
    if (!exactKeys(p, ['threadId', 'clientUserMessageId', 'input', 'model', 'effort'])
      || !threadIds.has(p.threadId) || typeof p.clientUserMessageId !== 'string'
      || p.model !== LIFECYCLE_MODEL || p.effort !== LIFECYCLE_EFFORT
      || !Array.isArray(p.input) || p.input.length !== 1 || p.input[0]?.type !== 'text'
      || typeof p.input[0].text !== 'string' || !(p.input[0].text.includes(LIFECYCLE_REQUEST)
        || scenario === 'queued-owner' && p.input[0].text.includes(QUEUED_OWNER_REQUEST)
        || scenario === 'queued-owner-batch' && BATCH_OWNER_REQUESTS.every(text => p.input[0].text.includes(text)))
      || !exactKeys(p.input[0], ['type', 'text', 'text_elements'])
      || !isDeepStrictEqual(p.input[0].text_elements, [])) refuse();
    return message;
  }
  if (message.method === 'thread/read') {
    if (!exactKeys(p, ['threadId', 'includeTurns']) || !threadIds.has(p.threadId) || p.includeTurns !== true) refuse();
    return message;
  }
  if (message.method === 'thread/turns/list') {
    if (!exactKeys(p, ['threadId', 'limit', 'sortDirection', 'itemsView', 'cursor']) || !threadIds.has(p.threadId)
      || p.limit !== 50 || p.sortDirection !== 'desc' || p.itemsView !== 'full'
      || (p.cursor !== undefined && (typeof p.cursor !== 'string' || !p.cursor || p.cursor.length > 4096 || /[\u0000-\u001f]/.test(p.cursor)))) refuse();
    return message;
  }
  if (message.method === 'turn/interrupt') {
    if (!exactKeys(p, ['threadId', 'turnId']) || !threadIds.has(p.threadId) || typeof p.turnId !== 'string') refuse();
    return message;
  }
  refuse();
}

function appServerBoundary(options, authenticated) {
  const fixed = { workspace: options.workspace,
    gatewaySocket: options.gatewaySocket, privateScope: options.privateScope,
    model: LIFECYCLE_MODEL, effort: LIFECYCLE_EFFORT };
  const spec = authenticated ? modelAuthenticatedPilotBoundarySpec(fixed) : modelAuthenticatedPilotBoundarySpecForTest(fixed, {
    syntheticAuthFile: options.syntheticAuthFile, nativeBinary: AUTHENTICATED_MODEL_NATIVE_CLI, includeCodeModeHost: true,
  });
  try {
    // Reuse the existing pinned-file mount, artifacts, environment and immutable
    // config; only the native CLI's fixed operation becomes stdio app-server.
    const command = spec.args.lastIndexOf('/opt/tools/codex');
    if (command < 0 || !isDeepStrictEqual(spec.args.slice(command + 1, command + 5),
      ['exec', '--skip-git-repo-check', '--ephemeral', '--json'])) refuse();
    const config = spec.args.slice(command + 5, -1);
    if (config.length % 2 || config.some((item, i) => i % 2 === 0 && item !== '-c')) refuse();
    spec.args = [...spec.args.slice(0, command + 1), 'app-server', '--listen', 'stdio://', ...config];
    spec.options.stdio[0] = 'pipe';
    return spec;
  } catch (error) { spec.dispose(); throw error; }
}

/** Injects an actual contained native process into the existing CodexEngines.
 * expectedArgs must be the unchanged brainCommand engine configuration. The
 * harness ignores those broad host paths and uses only its fixed private policy.
 */
export function createSyntheticLifecycleSpawn(options) {
  return lifecycleSpawn(options, false);
}

/** Fixed real-auth entry. Only the eventual spawn pins the standard login file;
 * no credentials, provider destination, model, effort or permission overrides.
 */
export function createAuthenticatedLifecycleSpawn(options) {
  if (!exactKeys(options, ['workspace', 'gatewaySocket', 'expectedArgs', 'scenario']) || typeof options.expectedArgs !== 'function') refuse();
  return lifecycleSpawn({ ...options, privateScope: AUTHENTICATED_CAMPAIGN_SCOPE }, true);
}

function lifecycleSpawn(options, authenticated) {
  const scenario = options.scenario === undefined ? 'normal' : options.scenario;
  if (!LIFECYCLE_SCENARIOS.includes(scenario)) refuse();
  const diagnostics = { processes: 0, turns: 0, policyConfirmed: 0, refused: 0, promptDigests: [], toolCompleted: 0,
    toolExit: { zero: 0, nonzero: 0, unknown: 0 },
    suppressedStartAcks: 0, historyReads: 0, clientIds: [], nativeTurnIds: [], historyTurnIds: [], startAcks: [] };
  const rememberId = (key, id) => {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) refuse();
    if (!diagnostics[key].includes(id)) diagnostics[key].push(id);
  };
  const threadIds = new Set();
  let firstStartAck;
  return {
    diagnostics,
    onFirstStartAck(listener) {
      if (!['queued-owner', 'queued-owner-batch'].includes(scenario) || typeof listener !== 'function' || firstStartAck || diagnostics.processes) refuse();
      firstStartAck = listener;
    },
    spawnImpl(bin, args, supplied) {
      if (bin !== LIFECYCLE_EXECUTABLE || !isDeepStrictEqual(args, options.expectedArgs())
        || supplied.cwd !== options.workspace || supplied.detached !== true) refuse();
      const spec = appServerBoundary(options, authenticated);
      let child;
      try { child = spawn(spec.command, spec.args, { ...spec.options, detached: true }); }
      finally { spec.dispose(); }
      diagnostics.processes++;
      const input = child.stdin, output = child.stdout;
      const requests = new Map();
      const starts = new Map();
      let incoming = '', outgoing = '', failed = false;
      child.stdout = new PassThrough();
      const fail = () => {
        if (failed) return; failed = true; diagnostics.refused++;
        child.kill('SIGKILL');
      };
      child.stdin = new Writable({ write(chunk, _encoding, done) {
        try {
          incoming += chunk;
          if (incoming.length > 1024 * 1024) refuse();
          let newline;
          while ((newline = incoming.indexOf('\n')) >= 0) {
            const line = incoming.slice(0, newline); incoming = incoming.slice(newline + 1);
            if (!line.trim()) continue;
            const original = JSON.parse(line);
            const contained = containLifecycleRequest(original, { workspace: options.workspace, threadIds, scenario });
            if (original.id !== undefined) requests.set(original.id, original.method);
            if (original.method === 'turn/start') {
              diagnostics.turns++;
              rememberId('clientIds', original.params.clientUserMessageId);
              diagnostics.promptDigests.push(createHash('sha256').update(original.params.input[0].text).digest('hex'));
              starts.set(original.id, { clientId: original.params.clientUserMessageId, threadId: original.params.threadId });
            }
            if (original.method === 'thread/turns/list') diagnostics.historyReads++;
            input.write(`${JSON.stringify(contained)}\n`);
          }
          done();
        } catch { fail(); done(Error('lifecycle_policy_refused')); }
      }, final(done) { input.end(); done(); } });
      output.setEncoding('utf8');
      output.on('data', chunk => {
        try {
          outgoing += chunk;
          if (outgoing.length > 4 * 1024 * 1024) refuse();
          let newline;
          while ((newline = outgoing.indexOf('\n')) >= 0) {
            const line = outgoing.slice(0, newline); outgoing = outgoing.slice(newline + 1);
            if (!line.trim()) continue;
            const message = JSON.parse(line), method = requests.get(message.id);
            if (message.id !== undefined && !message.method) requests.delete(message.id);
            if (['thread/start', 'thread/resume'].includes(method) && !message.error) {
              const result = message.result;
              if (result?.activePermissionProfile?.id !== 'budget_tools' || result.approvalPolicy !== 'never'
                || result.model !== LIFECYCLE_MODEL || result.modelProvider !== 'budget_gateway'
                || result.reasoningEffort !== LIFECYCLE_EFFORT || result.cwd !== '/work'
                || typeof result.thread?.id !== 'string') refuse();
              threadIds.add(result.thread.id); diagnostics.policyConfirmed++;
            }
            if (method === 'turn/start' && !message.error) {
              rememberId('nativeTurnIds', message.result?.turn?.id);
              const start = starts.get(message.id); starts.delete(message.id);
              if (!start || !threadIds.has(start.threadId)) refuse();
              const ack = Object.freeze({ ...start, turnId: message.result.turn.id });
              diagnostics.startAcks.push(ack);
              if (['queued-owner', 'queued-owner-batch'].includes(scenario) && diagnostics.startAcks.length === 1) {
                if (!firstStartAck || diagnostics.turns !== 1) refuse();
                firstStartAck(ack);
              }
              // Fixed transport fault: the actual native process keeps
              // running and every notification still reaches the real engine.
              if (scenario === 'lost-start-ack' && diagnostics.suppressedStartAcks === 0) {
                diagnostics.suppressedStartAcks++; continue;
              }
            }
            if (method === 'thread/turns/list' && !message.error) {
              for (const turn of message.result?.data ?? []) {
                if (turn.items?.some(item => item.type === 'userMessage' && diagnostics.clientIds.includes(item.clientId))) {
                  rememberId('historyTurnIds', turn.id);
                }
              }
            }
            if (message.method === 'item/completed' && message.params?.item?.type === 'commandExecution') {
              const code = message.params.item.exitCode;
              diagnostics.toolExit[code === 0 ? 'zero' : Number.isSafeInteger(code) ? 'nonzero' : 'unknown']++;
              if (code === 0) diagnostics.toolCompleted++;
            }
            child.stdout.write(`${line}\n`);
          }
        } catch { fail(); }
      });
      output.on('end', () => child.stdout.end());
      input.on('error', () => {});
      // Native stderr may contain opaque provider details; no raw retention.
      child.stderr.resume(); child.stderr = new PassThrough();
      child.on('close', () => { child.stdout.end(); child.stderr.end(); });
      return child;
    },
  };
}

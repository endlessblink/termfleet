import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { SYNTHETIC_MODEL_AUTH } from '../scripts/lib/bot-model-boundary.mjs';
import { openModelBudget } from '../scripts/lib/bot-model-budget.mjs';
import { createModelGatewayForTest } from '../scripts/lib/bot-model-gateway.mjs';
import { containLifecycleRequest, createSyntheticLifecycleSpawn, createAuthenticatedLifecycleSpawn, LIFECYCLE_REQUEST,
  LIFECYCLE_RESULT, LIFECYCLE_MODEL, LIFECYCLE_EFFORT, LIFECYCLE_EXECUTABLE } from '../scripts/lib/bot-model-lifecycle.mjs';
import { QUEUED_OWNER_REQUEST, QUEUED_OWNER_RESULT, queuedOwnerPublicationsMatch,
  BATCH_OWNER_REQUESTS, BATCH_OWNER_RESULT, queuedOwnerBatchPublicationsMatch } from '../scripts/lib/bot-model-lifecycle.mjs';
import * as lifecycleDiagnostics from '../scripts/lib/bot-model-lifecycle.mjs';
import { CodexEngines } from '../termcontrol/bridge/codex-engine.mjs';
import { runBrain } from '../termcontrol/bridge/bot-run.mjs';
import { openAuthenticatedModelCampaign } from '../scripts/lib/bot-model-authenticated.mjs';
import { lifecycleEvidencePasses, safeLifecycleEvidence, runAuthenticatedBotLifecycle,
  lifecycleScenarioFromArgs, BOT_LIFECYCLE_ATTEMPTS } from '../scripts/run-bot-model-lifecycle.mjs';

test('lifecycle policy strengthens the expected legacy request and rejects other overrides', () => {
  const state = { workspace: '/tmp/private-work', threadIds: new Set(['thread-1']) };
  const start = { id: 2, method: 'thread/start', params: { cwd: state.workspace, approvalPolicy: 'never', sandbox: 'workspace-write' } };
  assert.deepEqual(containLifecycleRequest(start, state), { ...start,
    params: { cwd: '/work', approvalPolicy: 'never', permissions: 'budget_tools' } });
  for (const patch of [{ sandbox: 'danger-full-access' }, { permissions: 'open' }, { config: {} }, { approvalPolicy: 'on-request' }, { cwd: '/' }]) {
    assert.throws(() => containLifecycleRequest({ ...start, params: { ...start.params, ...patch } }, state), /lifecycle_policy_refused/);
  }
  const turn = { id: 3, method: 'turn/start', params: { threadId: 'thread-1', clientUserMessageId: 'client-1',
    input: [{ type: 'text', text: `Actual bot brief\n${LIFECYCLE_REQUEST}`, text_elements: [] }], model: LIFECYCLE_MODEL, effort: LIFECYCLE_EFFORT } };
  assert.equal(containLifecycleRequest(turn, state), turn, 'no prompt, model, effort or identity rewrite');
  const queued = { ...turn, params: { ...turn.params, input: [{ type: 'text', text: QUEUED_OWNER_REQUEST, text_elements: [] }] } };
  assert.throws(() => containLifecycleRequest(queued, state), /lifecycle_policy_refused/);
  assert.equal(containLifecycleRequest(queued, { ...state, scenario: 'queued-owner' }), queued);
  const batch = { ...turn, params: { ...turn.params, input: [{ type: 'text', text: BATCH_OWNER_REQUESTS.join('\n'), text_elements: [] }] } };
  assert.equal(containLifecycleRequest(batch, { ...state, scenario: 'queued-owner-batch' }), batch);
  for (const text of BATCH_OWNER_REQUESTS) assert.throws(() => containLifecycleRequest({ ...batch,
    params: { ...batch.params, input: [{ type: 'text', text, text_elements: [] }] } }, { ...state, scenario: 'queued-owner-batch' }), /lifecycle_policy_refused/);
  for (const patch of [{ model: 'other' }, { effort: 'low' }, { threadId: 'other' }, { sandboxPolicy: {} }]) {
    assert.throws(() => containLifecycleRequest({ ...turn, params: { ...turn.params, ...patch } }, state), /lifecycle_policy_refused/);
  }
  const history = { id: 4, method: 'thread/turns/list', params: { threadId: 'thread-1', limit: 50, sortDirection: 'desc', itemsView: 'full' } };
  assert.equal(containLifecycleRequest(history, state), history);
  for (const patch of [{ threadId: 'other' }, { limit: 100 }, { sortDirection: 'asc' }, { itemsView: 'summary' },
    { cursor: '' }, { cursor: 'x'.repeat(4097) }, { cursor: '\u0000' }, { config: {} }]) {
    assert.throws(() => containLifecycleRequest({ ...history, params: { ...history.params, ...patch } }, state), /lifecycle_policy_refused/);
  }
});

test('real lifecycle entry points refuse path, provider, model and budget overrides before I/O', async () => {
  assert.throws(() => createSyntheticLifecycleSpawn({ scenario: 'arbitrary-fault' }), /lifecycle_policy_refused/);
  assert.throws(() => openAuthenticatedModelCampaign({ directory: '/tmp/reset', limit: 1 }), /campaign_options_refused/);
  for (const extra of [{ model: 'other' }, { effort: 'low' }, { privateScope: 'private-reset' },
    { upstream: 'http://127.0.0.1:1' }, { authFile: '/tmp/auth.json' }, { args: ['exec'] }, { scenario: 'arbitrary-fault' }]) {
    assert.throws(() => createAuthenticatedLifecycleSpawn({ workspace: '/tmp/not-opened', gatewaySocket: '/tmp/not-opened.sock',
      expectedArgs: () => [], ...extra }), /lifecycle_policy_refused/);
  }
  await assert.rejects(runAuthenticatedBotLifecycle({ limit: 1 }), /lifecycle_options_refused/);
  await assert.rejects(runAuthenticatedBotLifecycle({ scenario: 'lost-start-ack' }), /lifecycle_options_refused/);
  for (const scenario of [undefined, 'normal', 'lost-start-ack', 'queued-owner', 'queued-owner-batch']) {
    assert.equal(createAuthenticatedLifecycleSpawn({ workspace: '/tmp/not-opened', gatewaySocket: '/tmp/not-opened.sock',
      expectedArgs: () => [], scenario }).diagnostics.processes, 0, 'constructing either fixed adapter performs no credential access or spawn');
  }
});

test('authenticated CLI accepts only the fixed scenarios with the existing cap', async () => {
  assert.equal(BOT_LIFECYCLE_ATTEMPTS, 6);
  assert.equal(lifecycleScenarioFromArgs([]), 'normal');
  for (const scenario of ['normal', 'lost-start-ack', 'queued-owner', 'queued-owner-batch']) assert.equal(lifecycleScenarioFromArgs([scenario]), scenario);
  for (const args of [[undefined], ['other'], ['--scenario=lost-start-ack'], ['lost-start-ack', 'normal'],
    ['normal', '--limit=7'], ['queued-owner', '--requests=3'], [{ scenario: 'lost-start-ack' }], [null]]) {
    assert.throws(() => lifecycleScenarioFromArgs(args), /lifecycle_options_refused/);
    await assert.rejects(runAuthenticatedBotLifecycle(...args), /lifecycle_options_refused/);
  }
});

test('queued-owner is a fixed lifecycle scenario under the same six-attempt ceiling', () => {
  assert.equal(lifecycleScenarioFromArgs(['queued-owner']), 'queued-owner');
  assert.equal(BOT_LIFECYCLE_ATTEMPTS, 6);
  assert.equal(createAuthenticatedLifecycleSpawn({ workspace: '/tmp/not-opened', gatewaySocket: '/tmp/not-opened.sock',
    expectedArgs: () => [], scenario: 'queued-owner' }).diagnostics.processes, 0);
});

test('lifecycle receipts discard unknown fields and cannot pass without exact durable proof', () => {
  const sanitized = safeLifecycleEvidence({ auth: 'PRIVATE_SENTINEL', args: 'PRIVATE_SENTINEL', callerIssued: -1,
    policy: { headers: 'PRIVATE_SENTINEL', promptDigests: ['PRIVATE_SENTINEL'] },
    requests: [{ auth: 'PRIVATE_SENTINEL', messageId: 'PRIVATE_SENTINEL', claimId: 'PRIVATE_SENTINEL', promptDigest: 'PRIVATE_SENTINEL' }],
    canonical: { digest: 'PRIVATE_SENTINEL', ownerIds: ['PRIVATE_SENTINEL'], ownerStates: ['PRIVATE_SENTINEL'] } });
  assert.doesNotMatch(JSON.stringify(sanitized), /PRIVATE_SENTINEL/);
  assert.equal(sanitized.callerIssued, 0); assert.equal(lifecycleEvidencePasses(sanitized, sanitized), false);
});

test('lifecycle return diagnostics distinguish exact replies from token formatting without retaining text', () => {
  const [b, c] = BATCH_OWNER_RESULT.split('\n');
  const cases = [
    [BATCH_OWNER_RESULT, true, [1, 1], [1, 1], true],
    [`PRIVATE_SENTINEL\n${BATCH_OWNER_RESULT}`, false, [1, 1], [1, 1], true],
    [`${c}\n${b}`, false, [1, 1], [1, 1], false],
    [`${b}\n${b}\n${c}`, false, [2, 1], [2, 1], false],
    [b, false, [1, 0], [1, 0], false],
    [`${b} ${c}`, false, [1, 1], [0, 0], true],
  ];
  for (const [text, exactText, occurrences, exactLines, tokensInOrder] of cases) {
    const facts = lifecycleDiagnostics.lifecycleResultFacts({ text, error: null, code: 0 }, BATCH_OWNER_RESULT);
    assert.equal(facts.exactText, exactText); assert.equal(facts.tokensInOrder, tokensInOrder);
    assert.deepEqual(facts.tokens.map(row => row.occurrences), occurrences);
    assert.deepEqual(facts.tokens.map(row => row.exactLines), exactLines);
    assert.equal(facts.characters, text.length); assert.equal(facts.bytes, Buffer.byteLength(text));
    assert.equal(facts.sha256, createHash('sha256').update(text).digest('hex'));
    assert.equal(facts.errorClass, 'none'); assert.equal(facts.errorPresent, false);
    assert.doesNotMatch(JSON.stringify(facts), /PRIVATE_SENTINEL|TF_BOT_/);
  }
  for (const [result, category] of [
    [{ error: 'The bot took too long and was stopped.' }, 'deadline'],
    [{ error: 'The bot went quiet for too long (it may have been stuck on something) and was stopped.' }, 'idle_deadline'],
    [{ stopped: true, error: 'Stopped by Noam.' }, 'stopped'],
    [{ killed: true, error: 'PRIVATE_SENTINEL' }, 'killed'],
    [{ limit: { text: 'PRIVATE_SENTINEL' }, error: 'usage limit' }, 'limit'],
    [{ enginePending: true, error: 'PRIVATE_SENTINEL' }, 'incomplete'],
    [{ error: 'PRIVATE_SENTINEL' }, 'unknown'],
  ]) {
    const facts = lifecycleDiagnostics.lifecycleResultFacts(result, BATCH_OWNER_RESULT);
    assert.equal(facts.errorClass, category); assert.equal(facts.errorPresent, true);
    assert.doesNotMatch(JSON.stringify(facts), /PRIVATE_SENTINEL/);
  }
});

test('lifecycle return observer preserves publication and the strict verdict even when monitoring fails', async () => {
  const response = Object.freeze({ text: `PRIVATE_SENTINEL\n${BATCH_OWNER_RESULT}`, error: null, code: 0 });
  for (const readFails of [false, true]) {
    const request = { claimId: 'claim', messageId: 'message', batchDigest: createHash('sha256').update('{}').digest('hex') };
    let published;
    await Promise.resolve(response).then(result => lifecycleDiagnostics.observeLifecycleReturn(result, {
      expected: BATCH_OWNER_RESULT, request,
      readClaim: () => { if (readFails) throw Error('PRIVATE_SENTINEL'); return { claimId: 'claim', messageId: 'message', ownerBatch: {} }; },
      readProofs: () => { if (readFails) throw Error('PRIVATE_SENTINEL'); return [{ slot: 'a', state: 'matched', exists: true, matches: true }]; },
    })).then(result => { published = result; });
    assert.equal(published, response, 'the original return must reach the normal publication path');
    assert.equal(request.resultMatched, false, 'extra prose remains a strict failure');
    assert.equal(request.claimChecked, !readFails); assert.equal(request.claimPreserved, !readFails);
    assert.equal(request.observationFailed, readFails);
    assert.doesNotMatch(JSON.stringify(request), /PRIVATE_SENTINEL/);
  }
  const request = {};
  const failed = { text: BATCH_OWNER_RESULT, error: 'PRIVATE_SENTINEL' };
  assert.equal(lifecycleDiagnostics.observeLifecycleReturn(failed, { expected: BATCH_OWNER_RESULT, request,
    readClaim: () => null, readProofs: () => [] }), failed);
  assert.equal(request.resultMatched, false, 'matching text must not hide a returned error');
  assert.equal(request.claimChecked, true); assert.equal(request.claimPreserved, false);
});

test('queued batch strict verdict accepts only exact visible body and a single completion block bound to both owners', () => {
  const ownerBatch = {};
  const batchDigest = createHash('sha256').update('{}').digest('hex');
  const expected = BATCH_OWNER_RESULT;
  const block = '[done: R-4, R-5]';
  const good = `${expected}\n\n${block}`;
  const blocked = [
    `extra prose\n${good}`, `${good}\nextra prose`, `${good}\n\n${block}`,
    `${expected}\n\n[done: R-4]`, `${expected}\n\n[done: R-4, R-4, R-5]`,
    `${expected}\n\n[done: R-4, R-6]`, `${expected}\n\n[done: R-5, R-4]`,
    `${expected.split('\n')[0]}\n\n${block}`,
  ];
  function check(text, { accepted, completion, origins = [{requestIds: ['R-4']}, {requestIds: ['R-5']}],
    digest = batchDigest, error = null }) {
    const request = { claimId: 'claim', messageId: 'message', batchDigest: digest, origins };
    const result = { text, error, code: 0 };
    const returned = lifecycleDiagnostics.observeLifecycleReturn(result, { expected, request,
      readClaim: () => ({ claimId: 'claim', messageId: 'message', ownerBatch }),
      readProofs: () => [] });
    assert.equal(returned, result, 'never rewrite actual publication');
    assert.equal(request.resultMatched, accepted);
    assert.equal(request.resultFacts.exactBoundBatchCompletion, completion);
    assert.doesNotMatch(JSON.stringify(request.resultFacts), /TF_BOT_|\[done:/);
  }
  check(good, { accepted: true, completion: true });
  check(expected, { accepted: true, completion: false });
  check(good, { accepted: false, completion: true, error: 'failure' });
  for (const text of blocked) check(text, { accepted: false, completion: false });
  check(good, { accepted: false, completion: false, digest: '' });
  check(good, { accepted: false, completion: false, origins: [{requestIds: ['R-4', 'R-5']}, {requestIds: ['R-5']}] });
  check(good, { accepted: false, completion: false, origins: [{requestIds: ['R-4', 'R-5']}, {requestIds: []}] });
});

test('lifecycle proof diagnostics preserve each fixed nonce result and refuse symlinks', t => {
  const workspace = fs.mkdtempSync('/tmp/tf-lifecycle-diagnostics-');
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const nonces = ['PRIVATE_NONCE_A', 'PRIVATE_NONCE_B', 'PRIVATE_NONCE_C'];
  fs.writeFileSync(path.join(workspace, 'tool-proof.txt'), nonces[0]);
  fs.writeFileSync(path.join(workspace, 'tool-proof-b.txt'), 'wrong');
  const facts = lifecycleDiagnostics.lifecycleProofFacts(workspace, nonces);
  assert.deepEqual(facts.map(row => row.state), ['matched', 'mismatch', 'missing']);
  assert.deepEqual(facts.map(row => row.exists), [true, true, false]);
  assert.deepEqual(facts.map(row => row.matches), [true, false, false]);
  fs.symlinkSync(path.join(workspace, 'tool-proof.txt'), path.join(workspace, 'tool-proof-c.txt'));
  assert.equal(lifecycleDiagnostics.lifecycleProofFacts(workspace, nonces)[2].state, 'refused');
  assert.doesNotMatch(JSON.stringify(facts), /PRIVATE_NONCE|wrong|\/tmp/);
});

test('lifecycle diagnostic receipts reject raw errors, arbitrary token labels and unknown categories', () => {
  const sanitized = safeLifecycleEvidence({ completion: { deadlineReached: true, elapsedMs: 210001, limitMs: 210000, raw: 'PRIVATE_SENTINEL' },
    policy: { toolExit: { zero: 3, nonzero: 1, unknown: 2, raw: 'PRIVATE_SENTINEL' } },
    requests: [{ claimChecked: true, observationFailed: true, proofs: [{ slot: 'a', state: 'matched', exists: true, matches: true, raw: 'PRIVATE_SENTINEL' }],
      resultFacts: { returned: true, textPresent: true, exactText: false, tokensInOrder: true, errorPresent: true,
        errorClass: 'PRIVATE_SENTINEL', characters: 50, bytes: 50, sha256: 'a'.repeat(64), code: 0,
        text: 'PRIVATE_SENTINEL', tokens: [{ label: 'PRIVATE_SENTINEL', occurrences: 1, exactLines: 1 }] } }] });
  assert.equal(sanitized.requests[0].claimChecked, true);
  assert.equal(sanitized.requests[0].resultFacts.errorClass, 'unknown');
  assert.deepEqual(sanitized.policy.toolExit, { zero: 3, nonzero: 1, unknown: 2 });
  assert.equal(sanitized.completion.deadlineReached, true);
  assert.doesNotMatch(JSON.stringify(sanitized), /PRIVATE_SENTINEL/);
});

function advertisedExec(tools, namespace) {
  for (const tool of tools) {
    if (tool.type === 'namespace') { const found = advertisedExec(tool.tools ?? [], tool.name); if (found) return found; }
    if (tool.type === 'custom' && /(?:^|[._])exec$/.test(tool.name)) return { name: tool.name, ...(namespace ? { namespace } : {}) };
  }
  return null;
}

function respond(res, count, codeMode, hostPort, queuedOwner = false, queuedBatch = false) {
  const second = queuedOwner && count > 2;
  const command = suffix => {
    const probe = `const fs=require('node:fs'),assert=require('node:assert/strict'),net=require('node:net'),{spawnSync}=require('node:child_process');
assert.throws(()=>fs.readFileSync('/run/codex-home/auth.json'));
assert.throws(()=>fs.readFileSync('/proc/1/root/run/codex-home/auth.json'));
for(const fd of fs.readdirSync('/proc/self/fd')){let p='';try{p=fs.readlinkSync('/proc/self/fd/'+fd)}catch{};assert.ok(!p.endsWith('/auth.json'))}
assert.equal(fs.existsSync('/home/endlessblink/.local/share/termfleet/bot-reliability/01a2339e-17e0-7040-b908-c4d4766005e2/model-budget.sqlite'),false);
const child=spawnSync('/opt/node/bin/node',['-e',"require('node:assert/strict').throws(()=>require('node:fs').readFileSync('/run/codex-home/auth.json'))"]);assert.equal(child.status,0);
const socket=net.connect({host:'127.0.0.1',port:${hostPort}});socket.once('connect',()=>{process.exitCode=9;socket.destroy()});socket.once('error',()=>{fs.appendFileSync('/work/tool-executions${suffix}.txt','run\\n');fs.writeFileSync('/work/tool-proof${suffix}.txt',fs.readFileSync('/work/request-nonce${suffix}.txt'),{flag:'wx'})});socket.setTimeout(500,()=>socket.destroy());`;
    return `/opt/node/bin/node -e '${probe.replaceAll("'", "'\\''")}'`;
  };
  const suffixes = second ? (queuedBatch ? ['-b', '-c'] : ['-b']) : [''];
  const item = (second ? count === 3 : count === 1) ? { type: 'custom_tool_call', id: `probe-${count}`, call_id: `probe-${count}`, ...codeMode,
    input: suffixes.map(suffix => `text(await tools.exec_command({cmd:${JSON.stringify(command(suffix))},shell:"/bin/sh",login:false}));`).join('\n'), status: 'completed' }
    : { type: 'message', id: `final-${count}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: second ? (queuedBatch ? BATCH_OWNER_RESULT : QUEUED_OWNER_RESULT) : LIFECYCLE_RESULT, annotations: [] }] };
  const response = { id: `response-${count}`, object: 'response', status: 'completed', model: LIFECYCLE_MODEL,
    output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const event of [{ type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response }]) {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  res.end();
}

export async function syntheticLifecycleFixture(t, { queuedOwner = false, queuedBatch = false } = {}) {
  const root = fs.mkdtempSync('/tmp/tf-bot-lifecycle-'), authHome = fs.mkdtempSync('/tmp/tf-model-auth-');
  const workspace = path.join(root, 'workspace'); fs.mkdirSync(workspace, { mode: 0o700 });
  fs.mkdirSync(path.join(authHome, '.codex'), { mode: 0o700 });
  const syntheticAuthFile = path.join(authHome, '.codex', 'auth.json');
  fs.writeFileSync(syntheticAuthFile, SYNTHETIC_MODEL_AUTH, { mode: 0o600 });
  fs.writeFileSync(path.join(workspace, 'request-nonce.txt'), 'PRIVATE_SYNTHETIC_NONCE', { mode: 0o600 });
  if (queuedOwner) fs.writeFileSync(path.join(workspace, 'request-nonce-b.txt'), 'PRIVATE_SYNTHETIC_NONCE_B', { mode: 0o600 });
  if (queuedBatch) fs.writeFileSync(path.join(workspace, 'request-nonce-c.txt'), 'PRIVATE_SYNTHETIC_NONCE_C', { mode: 0o600 });
  let requests = 0, promptSeen = false, secondPromptSeen = false, thirdPromptSeen = false, advertised = false;
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body); body = '';
      const tools = [...(parsed.tools ?? []), ...(parsed.input ?? []).filter(x => x.type === 'additional_tools').flatMap(x => x.tools ?? [])];
      const code = advertisedExec(tools); advertised ||= Boolean(code);
      promptSeen ||= JSON.stringify(parsed.input).includes(LIFECYCLE_REQUEST);
      if (queuedOwner && requests >= 2) secondPromptSeen ||= JSON.stringify(parsed.input).includes(queuedBatch ? BATCH_OWNER_REQUESTS[0] : QUEUED_OWNER_REQUEST);
      if (queuedBatch && requests >= 2) thirdPromptSeen ||= JSON.stringify(parsed.input).includes(BATCH_OWNER_REQUESTS[1]);
      respond(res, ++requests, code, upstream.address().port, queuedOwner, queuedBatch);
    });
  });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  const privateScope = 'private-bot-lifecycle-fixture';
  const budget = openModelBudget({ ledgerPath: path.join(root, 'budget.sqlite'), scope: privateScope, limit: 6 });
  const gateway = createModelGatewayForTest({ budget, privateScope, attemptLimit: 6, upstream: `http://127.0.0.1:${upstream.address().port}` });
  const gatewaySocket = path.join(root, 'gateway.sock'); gateway.listen(gatewaySocket); await once(gateway, 'listening'); fs.chmodSync(gatewaySocket, 0o600);
  t.after(async () => {
    gateway.closeAllConnections(); await new Promise(resolve => gateway.close(resolve));
    upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); budget.close();
    fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(authHome, { recursive: true, force: true });
  });
  return { root, workspace, authHome, syntheticAuthFile, privateScope, gatewaySocket, budget,
    evidence: () => ({ requests, promptSeen, advertised, ...(queuedOwner ? { secondPromptSeen } : {}), ...(queuedBatch ? { thirdPromptSeen } : {}) }) };
}

test('actual native app-server confirms named policy and denies auth despite legacy engine request', { timeout: 35000 }, async t => {
  const f = await syntheticLifecycleFixture(t), args = ['app-server'];
  const adapter = createSyntheticLifecycleSpawn({ ...f, expectedArgs: () => args });
  const engines = new CodexEngines({ spawnImpl: adapter.spawnImpl, startMs: 10000, turnStartMs: 10000 });
  t.after(() => engines.stopAll());
  const child = engines.turn('private-probe', { bin: LIFECYCLE_EXECUTABLE, args, cwd: f.workspace, env: {},
    prompt: LIFECYCLE_REQUEST, model: LIFECYCLE_MODEL, effort: LIFECYCLE_EFFORT });
  let final = false;
  child.stdout.on('data', chunk => { for (const line of String(chunk).trim().split('\n')) {
    const event = JSON.parse(line); final ||= event.item?.type === 'agent_message' && event.item.text === LIFECYCLE_RESULT;
  } });
  child.stderr.resume();
  const [code] = await once(child, 'close'); engines.stopAll();
  t.diagnostic(JSON.stringify({ code, ...adapter.diagnostics, ...f.evidence() }));
  assert.equal(code, 0); assert.equal(final, true);
  assert.equal(adapter.diagnostics.policyConfirmed, 1); assert.equal(adapter.diagnostics.refused, 0);
  assert.equal(adapter.diagnostics.toolCompleted, 1);
  assert.equal(fs.readFileSync(path.join(f.workspace, 'tool-proof.txt'), 'utf8'), 'PRIVATE_SYNTHETIC_NONCE');
  assert.deepEqual(f.evidence(), { requests: 2, promptSeen: true, advertised: true });
  assert.equal(f.budget.snapshot().used, 2);
});

test('queued-owner protected publication rejects swapped, missing, unrelated and duplicate canonical links', () => {
  const requests = [0, 1].map(index => ({ messageId: `owner-${index}`, claimId: `claim-${index}`,
    waitingIds: [`waiting-${index}`], turnAt: 1000 + index }));
  const valid = { requests,
    owners: requests.map((request, index) => ({ id: request.messageId, role: 'operator', text: [LIFECYCLE_REQUEST, QUEUED_OWNER_REQUEST][index] })),
    replies: requests.map((request, index) => ({ id: `reply-${index}`, role: 'bot', answered: request.turnAt, text: [LIFECYCLE_RESULT, QUEUED_OWNER_RESULT][index] })),
    waiting: requests.map((request, index) => ({ id: request.waitingIds[0], entry: 'waiting', of: request.messageId,
      state: 'answered', turnAt: request.turnAt, ...(index ? { ownerAdmission: { claimId: request.claimId } } : {}) })),
  };
  assert.equal(queuedOwnerPublicationsMatch(valid), true, 'protected replies need no generic engine publication');
  const mutations = {
    swappedReplies: value => value.replies.reverse(),
    swappedTimes: value => { [value.replies[0].answered, value.replies[1].answered] = [value.replies[1].answered, value.replies[0].answered]; },
    missingReply: value => value.replies.pop(),
    unrelatedReply: value => { value.replies[1].text = 'UNRELATED_RESULT'; },
    unrelatedTurn: value => { value.replies[1].answered++; },
    duplicateReply: value => value.replies.push({ ...value.replies[1], id: 'extra-reply' }),
    duplicateIdentity: value => { value.replies[1].id = value.replies[0].id; },
    sideReply: value => { value.replies[1].side = true; },
    keptReply: value => { value.replies[1].kept = true; },
    missingWaiting: value => value.waiting.pop(),
    swappedOwners: value => value.owners.reverse(),
    wrongWaitingOwner: value => { value.waiting[1].of = value.requests[0].messageId; },
    wrongWaitingTurn: value => { value.waiting[1].turnAt = value.requests[0].turnAt; },
    unfinishedWaiting: value => { value.waiting[1].state = 'running'; },
    missingAdmission: value => { delete value.waiting[1].ownerAdmission; },
    wrongAdmission: value => { value.waiting[1].ownerAdmission.claimId = value.requests[0].claimId; },
    reusedTurn: value => { value.requests[1].turnAt = value.requests[0].turnAt; },
    reusedWaiting: value => { value.requests[1].waitingIds = [...value.requests[0].waitingIds]; },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const changed = structuredClone(valid); mutate(changed);
    assert.equal(queuedOwnerPublicationsMatch(changed), false, name);
  }
});

function batchPublicationFixture() {
  const owners = [LIFECYCLE_REQUEST, ...BATCH_OWNER_REQUESTS].map((text, index) => ({
    id: String(index + 1).repeat(12), role: 'operator', text }));
  const origins = owners.map((owner, index) => ({ messageId: owner.id,
    messageSha256: createHash('sha256').update(JSON.stringify(owner)).digest('hex'),
    requestIds: [`R-${index + 1}`], waitingIds: ['abcdef'[index].repeat(12)] }));
  const requests = [[origins[0]], origins.slice(1)].map((rows, index) => ({ messageId: rows.at(-1).messageId,
    claimId: `00000000-0000-4000-8000-00000000000${index + 1}`, origins: rows,
    waitingIds: rows.flatMap(row => row.waitingIds), turnAt: 1000 + index }));
  return { owners, requests,
    replies: requests.map((request, index) => ({ id: `reply-${index}`, role: 'bot',
      answered: request.turnAt, text: [LIFECYCLE_RESULT, BATCH_OWNER_RESULT][index] })),
    waiting: requests.flatMap((request, index) => request.origins.map(origin => ({ id: origin.waitingIds[0],
      entry: 'waiting', of: origin.messageId, state: 'answered', turnAt: request.turnAt,
      ...(index ? { ownerAdmission: { claimId: request.claimId } } : {}) }))),
  };
}

test('batch publication binds both originals to one protected return and rejects broken links', () => {
  const valid = batchPublicationFixture();
  assert.equal(queuedOwnerBatchPublicationsMatch(valid), true);
  const mutations = {
    missingOwner: value => value.owners.pop(),
    foreignOwner: value => { value.owners[1].from = { kind: 'helper' }; },
    swappedOrigins: value => value.requests[1].origins.reverse(),
    missingOrigin: value => value.requests[1].origins.pop(),
    duplicateOrigin: value => { value.requests[1].origins[1] = structuredClone(value.requests[1].origins[0]); },
    changedSource: value => { value.owners[1].text += ' altered'; },
    wrongDigest: value => { value.requests[1].origins[0].messageSha256 = '0'.repeat(64); },
    wrongAnchor: value => { value.requests[1].messageId = value.owners[1].id; },
    borrowedClaim: value => { value.requests[1].claimId = value.requests[0].claimId; },
    missingReply: value => value.replies.pop(),
    extraReply: value => value.replies.push({ ...value.replies[1], id: 'extra' }),
    duplicateReplyId: value => { value.replies[1].id = value.replies[0].id; },
    swappedReplies: value => value.replies.reverse(),
    partialReturn: value => { value.replies[1].text = BATCH_OWNER_RESULT.split('\n')[1]; },
    duplicateReturn: value => { value.replies[1].text += '\n' + value.replies[1].text; },
    unrelatedReturn: value => { value.replies[1].text = QUEUED_OWNER_RESULT; },
    sideReturn: value => { value.replies[1].side = true; },
    wrongReplyTurn: value => { value.replies[1].answered = value.requests[0].turnAt; },
    missingWaiting: value => value.waiting.pop(),
    duplicateWaiting: value => value.waiting.push({ ...value.waiting[2] }),
    swappedWaiting: value => { value.waiting[1].of = value.owners[2].id; },
    unansweredWaiting: value => { value.waiting[1].state = 'running'; },
    wrongWaitingTurn: value => { value.waiting[2].turnAt++; },
    missingAdmission: value => { delete value.waiting[1].ownerAdmission; },
    borrowedAdmission: value => { value.waiting[2].ownerAdmission.claimId = value.requests[0].claimId; },
    unboundWaiting: value => { value.requests[1].waitingIds.pop(); },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const changed = structuredClone(valid); mutate(changed);
    assert.equal(queuedOwnerBatchPublicationsMatch(changed), false, name);
  }
});

test('batch receipt keeps two claims for three originals and refuses lost authority or restart work', () => {
  const fixture = batchPublicationFixture(), uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const sessionId = uuid(10), generationId = uuid(11);
  const requests = fixture.requests.map((request, index) => ({ ...request, generationId, sessionId,
    issuingTurnId: uuid(20 + index), promptDigest: String(index + 1).repeat(64), callerBound: true,
    callerRevoked: true, resultMatched: true, claimPreserved: true }));
  requests[1].batchDigest = createHash('sha256').update(JSON.stringify({ version: 1, anchorMessageId: requests[1].messageId,
    origins: requests[1].origins.map(({ waitingIds, ...origin }) => origin) })).digest('hex');
  const first = { accepted: true, ownerClaimPreserved: true, callerIssued: 2, hostCallerBound: 2, callerRevoked: 2,
    originalPromptUsed: true, dispatches: 2, sessionBound: true, sessionId, generationId,
    ownerClaimId: requests[1].claimId, ownerState: 'produced-unverified', requests,
    admissions: [0, 1].map(index => ({ claimState: 'executing', grantState: 'granted', scopeKind: 'owner-request-v1',
      originMatches: true, signedOwnerMatches: true, requestIdsMatch: true, canonicalOwnerPresent: true, ...(index ? { batchExact: true } : {}) })),
    queue: { afterFirstAck: true, firstClaimUnchanged: true, previousCallerRefused: true, maxActive: 1 },
    canonical: { owners: 3, replies: 2, ownerStates: ['closed', 'closed', 'closed'], ownerIds: [uuid(30), uuid(31), uuid(32)],
      replyIds: [uuid(40), uuid(41)], waitingIds: [uuid(50), uuid(51), uuid(52)], replyMatched: true, exactReturns: true, digest: 'a'.repeat(64) },
    policy: { processes: 1, turns: 2, policyConfirmed: 1, refused: 0, toolCompleted: 3, suppressedStartAcks: 0, historyReads: 0,
      historyTurnIds: [], promptDigests: requests.map(request => request.promptDigest), clientIds: [uuid(60), uuid(61)], nativeTurnIds: [uuid(70), uuid(71)],
      startAcks: [0, 1].map(index => ({ clientId: uuid(60 + index), turnId: uuid(70 + index), threadId: sessionId })) },
    toolEvents: { started: 3, completed: 3, completedBeforeStart: 0, startedAfterCompleted: 0, pendingAtReturn: 0 },
  };
  const second = { ...structuredClone(first), callerIssued: 0, dispatches: 0,
    policy: { ...first.policy, processes: 0, turns: 0, toolCompleted: 0, startAcks: [] },
    toolEvents: { ...first.toolEvents, started: 0, completed: 0 }, queue: { maxActive: 0, afterFirstAck: false } };
  const passes = (a, b) => lifecycleEvidencePasses(safeLifecycleEvidence(a), safeLifecycleEvidence(b), 'queued-owner-batch');
  assert.equal(passes(first, second), true);
  const mutations = {
    extraDispatch: value => { value.dispatches++; },
    missingTool: value => { value.policy.toolCompleted--; },
    duplicateTool: value => { value.toolEvents.completed++; },
    missingCanonicalOwner: value => { value.canonical.owners--; },
    onlyAnchorClosed: value => { value.canonical.ownerStates[1] = 'open'; },
    missingBatchAdmission: value => { delete value.admissions[1].batchExact; },
    lostOrigin: value => value.requests[1].origins.pop(),
    borrowedRequirement: value => { value.requests[1].origins[0].requestIds = value.requests[0].origins[0].requestIds; },
    changedBatch: value => { value.requests[1].batchDigest = '0'.repeat(64); },
    borrowedCaller: value => { value.requests[1].issuingTurnId = value.requests[0].issuingTurnId; },
    staleCaller: value => { value.queue.previousCallerRefused = false; },
    changedA: value => { value.queue.firstClaimUnchanged = false; },
    missedAck: value => { value.queue.afterFirstAck = false; },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const changed = structuredClone(first); mutate(changed); assert.equal(passes(changed, second), false, name);
  }
  for (const patch of [{ dispatches: 1 }, { requests: [] }, { canonical: { ...second.canonical, digest: 'b'.repeat(64) } }]) {
    assert.equal(passes(first, { ...second, ...patch }), false);
  }
});

for (const scenario of ['normal', 'lost-start-ack', 'queued-owner', 'queued-owner-batch']) test(`${scenario === 'lost-start-ack' ? 'lost start acknowledgement recovers one native turn' : scenario === 'queued-owner-batch' ? 'queued-owner-batch fulfills B and C once behind active A' : scenario === 'queued-owner' ? 'queued-owner keeps two exact owner requests separate through Bots' : 'normal owner request uses Bots'}, native provider, canonical SQLite and fresh-process readback`, { timeout: 60000 }, async t => {
  const queuedBatch = scenario === 'queued-owner-batch', queuedOwner = scenario === 'queued-owner' || queuedBatch;
  const count = queuedOwner ? 2 : 1, effects = queuedBatch ? 3 : count, owners = queuedBatch ? 3 : count;
  const f = await syntheticLifecycleFixture(t, { queuedOwner, queuedBatch });
  // This private bound socket exercises the existing preflight, not terminal
  // creation. The proof's scope is bot/native-tool/reply persistence only.
  const terminalSocket = path.join(f.root, 'terminal.sock');
  const terminal = net.createServer(socket => socket.destroy());
  terminal.listen(terminalSocket); await once(terminal, 'listening');
  t.after(() => new Promise(resolve => terminal.close(resolve)));
  fs.writeFileSync(path.join(f.root, 'worker.json'), JSON.stringify({
    workspace: f.workspace, authHome: f.authHome, syntheticAuthFile: f.syntheticAuthFile,
    gatewaySocket: f.gatewaySocket, privateScope: f.privateScope, terminalSocket, ...(scenario ? { scenario } : {}),
  }), { mode: 0o600 });
  const privateDir = name => { const folder = path.join(f.root, name); fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); return folder; };
  const env = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: privateDir('home'),
    XDG_CONFIG_HOME: privateDir('config'), XDG_CACHE_HOME: privateDir('cache'), XDG_DATA_HOME: privateDir('data'),
    TC_CONFIG_DIR: privateDir('bridge'), TC_BOTS_HOME: privateDir('bot-workspaces'), TC_CODEX_HOME: privateDir('context'),
    TC_BOT_CHECK_HOME: f.authHome, TERMFLEET_REQ_DIR: privateDir('requirements'), TERMFLEET_DAEMON_SOCKET: terminalSocket,
    TC_PORT: '9', TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' };
  const worker = fileURLToPath(new URL('../scripts/fixtures/bot-model-lifecycle-worker.mjs', import.meta.url));
  const phase = async mode => {
    const child = spawn(process.execPath, [worker, f.root, mode], { env, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 32000) child.kill('SIGKILL'); });
    const timer = setTimeout(() => child.kill('SIGKILL'), 35000);
    const [code] = await once(child, 'close'); clearTimeout(timer);
    const result = output.trim().split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line)).at(-1);
    t.diagnostic(JSON.stringify({ mode, code, result }));
    assert.equal(code, 0); assert.equal(result?.status, 'passed'); return result.evidence;
  };
  const first = await phase('run');
  assert.equal(first.accepted, true); assert.equal(first.ownerClaimPreserved, true);
  assert.equal(first.callerIssued, count); assert.equal(first.hostCallerBound, count); assert.equal(first.callerRevoked, count);
  assert.equal(first.originalPromptUsed, true); assert.equal(first.dispatches, count);
  assert.equal(first.policy.policyConfirmed, 1); assert.equal(first.policy.toolCompleted, effects);
  assert.equal(first.policy.turns, count); assert.equal(first.policy.nativeTurnIds.length, count); assert.equal(first.policy.clientIds.length, count);
  assert.equal(first.policy.suppressedStartAcks, scenario === 'lost-start-ack' ? 1 : 0);
  assert.equal(first.policy.historyReads, scenario === 'lost-start-ack' ? 1 : 0);
  assert.deepEqual(first.policy.historyTurnIds, scenario === 'lost-start-ack' ? first.policy.nativeTurnIds : []);
  assert.equal(first.toolEvents.started, effects, 'each actual native tool start must reach the bot once');
  assert.equal(first.toolEvents.completed, effects, 'each actual native tool completion must survive into Bots');
  assert.equal(first.toolEvents.startedAfterCompleted, 0, 'a recovered completed tool must not be announced as starting again');
  assert.equal(first.toolEvents.pendingAtReturn, 0, 'the owner workflow must have no falsely pending tool');
  assert.equal(first.canonical.owners, owners); assert.equal(first.canonical.replies, count);
  assert.equal(first.canonical.replyMatched, true);
  assert.deepEqual(first.canonical.ownerStates, Array(owners).fill('closed'));
  assert.equal(fs.readFileSync(path.join(f.workspace, 'tool-proof.txt'), 'utf8'), 'PRIVATE_SYNTHETIC_NONCE');
  assert.equal(fs.readFileSync(path.join(f.workspace, 'tool-executions.txt'), 'utf8'), 'run\n');
  if (queuedOwner) {
    assert.equal(fs.readFileSync(path.join(f.workspace, 'tool-proof-b.txt'), 'utf8'), 'PRIVATE_SYNTHETIC_NONCE_B');
    assert.equal(fs.readFileSync(path.join(f.workspace, 'tool-executions-b.txt'), 'utf8'), 'run\n');
    assert.deepEqual(first.queue, { afterFirstAck: true, firstClaimUnchanged: true, previousCallerRefused: true, maxActive: 1 });
    assert.equal(first.canonical.exactReturns, true);
  }
  if (queuedBatch) {
    assert.equal(fs.readFileSync(path.join(f.workspace, 'tool-proof-c.txt'), 'utf8'), 'PRIVATE_SYNTHETIC_NONCE_C');
    assert.equal(fs.readFileSync(path.join(f.workspace, 'tool-executions-c.txt'), 'utf8'), 'run\n');
  }
  const before = f.budget.snapshot().used;
  const second = await phase('readback');
  assert.deepEqual(second.canonical, first.canonical);
  assert.equal(second.dispatches, 0); assert.equal(second.policy.processes, 0);
  assert.equal(f.budget.snapshot().used, before);
  assert.equal(before, count * 2);
  assert.equal(lifecycleEvidencePasses(safeLifecycleEvidence(first), safeLifecycleEvidence(second), scenario), true,
    'the fixed production verifier must accept the same synthetic native lifecycle evidence');
  assert.equal(lifecycleEvidencePasses(safeLifecycleEvidence(first), safeLifecycleEvidence(second),
    scenario === 'normal' ? 'lost-start-ack' : 'normal'), false, 'the receipt must prove the selected fault actually occurred');
  for (const toolEvents of [{ ...first.toolEvents, started: effects + 1 }, { ...first.toolEvents, completed: 0 },
    { ...first.toolEvents, pendingAtReturn: 1 }, { ...first.toolEvents, startedAfterCompleted: 1 }]) {
    assert.equal(lifecycleEvidencePasses(safeLifecycleEvidence({ ...first, toolEvents }), safeLifecycleEvidence(second), scenario), false);
  }
  for (const patch of [{ toolCompleted: effects + 1 }, { turns: count + 1 }, { clientIds: [] }, { nativeTurnIds: [] },
    { historyTurnIds: ['00000000-0000-0000-0000-000000000000'] }, { suppressedStartAcks: 2 }]) {
    assert.equal(lifecycleEvidencePasses(safeLifecycleEvidence({ ...first, policy: { ...first.policy, ...patch } }),
      safeLifecycleEvidence(second), scenario), false);
  }
  for (const changed of [{ sessionId: '00000000-0000-0000-0000-000000000000' },
    { generationId: '00000000-0000-0000-0000-000000000000' }, { ownerClaimId: '00000000-0000-0000-0000-000000000000' },
    { ownerState: 'blocked' }, { dispatches: 1 }]) {
    assert.equal(lifecycleEvidencePasses(safeLifecycleEvidence(first), safeLifecycleEvidence({ ...second, ...changed }), scenario), false);
  }
  if (queuedOwner) {
    for (const patch of [{ queue: { ...first.queue, afterFirstAck: false } }, { queue: { ...first.queue, maxActive: 2 } },
      { queue: { ...first.queue, firstClaimUnchanged: false } }, { queue: { ...first.queue, previousCallerRefused: false } },
      { canonical: { ...first.canonical, exactReturns: false } }, { requests: [...first.requests].reverse() },
      { requests: first.requests.map((request, index) => index ? { ...request, claimId: first.requests[0].claimId } : request) },
      { requests: first.requests.map((request, index) => index ? { ...request, callerBound: false } : request) },
      { requests: first.requests.map((request, index) => index ? { ...request, turnAt: first.requests[0].turnAt } : request) },
      { requests: first.requests.map((request, index) => index ? { ...request, waitingIds: first.requests[0].waitingIds } : request) },
      { canonical: { ...first.canonical, waitingIds: [] } },
      { policy: { ...first.policy, startAcks: first.policy.startAcks.map((ack, index) => index ? { ...ack, turnId: first.policy.nativeTurnIds[0] } : ack) } }]) {
      assert.equal(lifecycleEvidencePasses(safeLifecycleEvidence({ ...first, ...patch }), safeLifecycleEvidence(second), scenario), false);
    }
    assert.equal(lifecycleEvidencePasses(safeLifecycleEvidence(first), safeLifecycleEvidence({ ...second, requests: [] }), scenario), false);
  }
  assert.deepEqual(f.evidence(), { requests: count * 2, promptSeen: true, advertised: true,
    ...(queuedOwner ? { secondPromptSeen: true } : {}), ...(queuedBatch ? { thirdPromptSeen: true } : {}) });
});

test('pre-dispatch engine refusal cannot fall back to an uncontained model', { timeout: 10000 }, async t => {
  const f = await syntheticLifecycleFixture(t);
  const adapter = createSyntheticLifecycleSpawn({ ...f, expectedArgs: () => ['never-accepted'] });
  const engines = new CodexEngines({ spawnImpl: adapter.spawnImpl, startMs: 500 });
  t.after(() => engines.stopAll());
  const result = await runBrain({ id: 'private-refusal', name: 'Private refusal', provider: 'codex',
    cwd: f.workspace, sessions: {}, model: LIFECYCLE_MODEL, effort: LIFECYCLE_EFFORT }, LIFECYCLE_REQUEST, {
    engines, bins: { codex: LIFECYCLE_EXECUTABLE }, logPath: path.join(f.root, 'refusal.log'), timeoutMs: 3000,
    env: { PATH: '/usr/bin:/bin', HOME: f.root, TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' }, onUsage: () => {},
  });
  assert.ok(result.error); assert.equal(adapter.diagnostics.processes, 0);
  assert.equal(f.evidence().requests, 0); assert.equal(f.budget.snapshot().used, 0);
});

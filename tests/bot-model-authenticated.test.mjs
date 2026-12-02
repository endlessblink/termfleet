import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { AUTHENTICATED_MODEL_AUTH_FILE, AUTHENTICATED_MODEL_RESULT, SYNTHETIC_MODEL_AUTH,
  validateStandardModelAuthMetadataForTest } from '../scripts/lib/bot-model-boundary.mjs';
import { AUTHENTICATED_CAMPAIGN_DIRECTORY, AUTHENTICATED_CAMPAIGN_SCOPE, AUTHENTICATED_PILOT_ATTEMPTS,
  createAuthenticatedModelPilotForTest } from '../scripts/lib/bot-model-authenticated.mjs';

async function request(socketPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: '/backend-api/codex/responses', method: 'POST' }, response => {
      response.resume(); response.once('end', () => resolve(response.statusCode));
    });
    req.once('error', reject); req.end('{}');
  });
}

async function fixture(t, runProcess) {
  const directory = fs.mkdtempSync('/tmp/tf-pilot-fixture-'), authDirectory = fs.mkdtempSync('/tmp/tf-model-auth-');
  const syntheticAuthFile = path.join(authDirectory, 'auth.json'); fs.writeFileSync(syntheticAuthFile, SYNTHETIC_MODEL_AUTH, { mode: 0o600 });
  let forwarded = 0;
  const upstream = http.createServer((req, res) => { forwarded++; req.resume(); res.end('{}'); });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  const options = { directory, upstream: `http://127.0.0.1:${upstream.address().port}`, syntheticAuthFile,
    nativeBinary: fs.realpathSync('/usr/bin/true'), runProcess };
  t.after(async () => {
    upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true }); fs.rmSync(authDirectory, { recursive: true, force: true });
  });
  return { directory, options, run: createAuthenticatedModelPilotForTest(options), forwarded: () => forwarded };
}

test('standard auth validation uses metadata only and rejects unsafe metadata', () => {
  const reads = [], file = { isFile: () => true, uid: process.getuid(), nlink: 1, mode: 0o100600, size: 1234 };
  const directory = { isDirectory: () => true, uid: process.getuid(), mode: 0o40700 };
  const metadata = {
    lstatSync(filename) { reads.push(['lstat', filename]); return filename === AUTHENTICATED_MODEL_AUTH_FILE ? file : directory; },
    realpathSync(filename) { reads.push(['realpath', filename]); return filename; },
    readFileSync() { assert.fail('Authentication contents must never be read'); },
  };
  validateStandardModelAuthMetadataForTest(metadata);
  directory.mode = 0o40775;
  validateStandardModelAuthMetadataForTest(metadata);
  assert.ok(reads.every(([, name]) => [AUTHENTICATED_MODEL_AUTH_FILE, path.dirname(AUTHENTICATED_MODEL_AUTH_FILE)].includes(name)));
  for (const [key, value] of [['mode', 0o100644], ['nlink', 2], ['size', 0], ['uid', process.getuid() + 1]]) {
    const previous = file[key]; file[key] = value;
    assert.throws(() => validateStandardModelAuthMetadataForTest(metadata), /metadata/); file[key] = previous;
  }
  assert.throws(() => validateStandardModelAuthMetadataForTest({ ...metadata, realpathSync: () => '/other/auth.json' }), /metadata/);
});

test('fixed pilot wiring counts all fake attempts and preserves one ledger across runs', async t => {
  const seen = [];
  const f = await fixture(t, async (spec, state) => {
    seen.push({ spec, ...state });
    assert.equal(spec.command, '/usr/bin/bwrap');
    assert.ok(spec.args.includes('--unshare-all')); assert.ok(!spec.args.includes('--disable-userns'));
    assert.ok(spec.args.includes('default_permissions="budget_tools"'));
    assert.ok(spec.args.includes('permissions.budget_tools.filesystem={":root"="read","/work"="write","/tmp"="write","/run/codex-home"="deny"}'));
    for (const config of ['approval_policy="never"', 'cli_auth_credentials_store="file"', 'features.apps=false', 'features.plugins=false', 'web_search="disabled"']) assert.ok(spec.args.includes(config));
    const provider = spec.args.find(value => value.startsWith('model_providers.budget_gateway='));
    assert.match(provider, /requires_openai_auth=true/); assert.match(provider, /supports_websockets=false/);
    assert.match(provider, /request_max_retries=0,stream_max_retries=0/);
    assert.ok(!spec.args.some(value => value.includes('dangerously-bypass') || value.includes('external-sandbox')));
    assert.deepEqual((await Promise.all([request(state.gatewaySocket), request(state.gatewaySocket), request(state.gatewaySocket)])).sort(), [200, 200, 429]);
    fs.writeFileSync(path.join(state.workspace, 'tool-proof.txt'), AUTHENTICATED_MODEL_RESULT);
    return { code: 0, finalMatched: true, toolCompleted: true };
  });
  const first = await f.run({ model: 'gpt-5.3-codex', effort: 'high' });
  const second = await f.run({ model: 'gpt-5.3-codex', effort: 'high' });
  assert.equal(first.status, 'passed'); assert.equal(second.status, 'passed');
  assert.deepEqual(first.counters, { campaignLimit: 10000, usedBefore: 0, usedAfter: 2, pilotLimit: 2 });
  assert.deepEqual(second.counters, { campaignLimit: 10000, usedBefore: 2, usedAfter: 4, pilotLimit: 2 });
  assert.equal(f.forwarded(), 4);
  assert.equal(fs.statSync(f.directory).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(f.directory, 'model-budget.sqlite')).mode & 0o777, 0o600);
  for (const receipt of [first, second]) {
    assert.equal(fs.statSync(receipt.artifact).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(fs.readFileSync(receipt.artifact, 'utf8')), receipt);
    assert.ok(!JSON.stringify(receipt).includes('authorization'));
    assert.ok(!JSON.stringify(receipt).includes('SYNTHETIC_NOT_A_CREDENTIAL'));
  }
  for (const state of seen) { assert.ok(!fs.existsSync(state.workspace)); assert.ok(!fs.existsSync(state.gatewaySocket)); }
});

test('campaign refuses missing or reset ledger after initialization', async t => {
  let ran = 0;
  const f = await fixture(t, async (_spec, state) => { ran++; await request(state.gatewaySocket); return { code: 1 }; });
  await f.run();
  const ledger = path.join(f.directory, 'model-budget.sqlite'); fs.unlinkSync(ledger);
  assert.equal((await f.run()).status, 'campaign_ledger_missing');
  assert.equal(ran, 1); assert.equal(f.forwarded(), 1);
  fs.writeFileSync(ledger, '', { mode: 0o600 });
  assert.equal((await f.run()).status, 'campaign_file_refused');
  assert.equal(ran, 1);
});

test('campaign refuses a missing counter row instead of recreating a zero budget', async t => {
  let ran = 0;
  const f = await fixture(t, async () => { ran++; return { code: 1 }; });
  await f.run();
  const db = new DatabaseSync(path.join(f.directory, 'model-budget.sqlite'));
  db.exec('DELETE FROM model_budget'); db.close();
  assert.equal((await f.run()).status, 'campaign_ledger_refused'); assert.equal(ran, 1);
});

test('campaign refuses a valid replacement ledger instead of resetting its counter', async t => {
  let ran = 0;
  const f = await fixture(t, async (_spec, state) => { ran++; await request(state.gatewaySocket); return { code: 1 }; });
  await f.run();
  const ledger = path.join(f.directory, 'model-budget.sqlite'), replacement = path.join(f.directory, 'replacement.sqlite');
  const db = new DatabaseSync(replacement);
  db.exec("CREATE TABLE model_budget(id INTEGER PRIMARY KEY,scope TEXT,cap INTEGER,used INTEGER); INSERT INTO model_budget VALUES(1,'private-fake-authenticated-pilot',10000,0)");
  db.close(); fs.chmodSync(replacement, 0o600); fs.renameSync(replacement, ledger);
  assert.equal((await f.run()).status, 'campaign_ledger_replaced'); assert.equal(ran, 1);
  assert.equal((await f.run()).status, 'campaign_ledger_replaced'); assert.equal(f.forwarded(), 1);
});

test('incomplete initialization and corrupt marker fail closed before any fake request', async t => {
  let ran = 0;
  const f = await fixture(t, async () => { ran++; return { code: 1 }; });
  const marker = path.join(f.directory, 'campaign.json');
  fs.writeFileSync(marker, JSON.stringify({ version: 2, scope: 'private-fake-authenticated-pilot', limit: 10000, ledger: null }), { mode: 0o600 });
  assert.equal((await f.run()).status, 'campaign_initialization_incomplete');
  fs.writeFileSync(marker, '{incomplete');
  assert.equal((await f.run()).status, 'pilot_setup_or_execution_failed'); assert.equal(ran, 0); assert.equal(f.forwarded(), 0);
});

test('failure cleanup and receipt discard private error output', async t => {
  let location, descriptor;
  const f = await fixture(t, async (spec, state) => { location = state; descriptor = spec.options.stdio[3]; await request(state.gatewaySocket); throw new Error('PRIVATE_CREDENTIAL_SENTINEL'); });
  const receipt = await f.run();
  assert.equal(receipt.status, 'pilot_setup_or_execution_failed');
  assert.deepEqual(receipt.failure, { phase: 'process', reason: 'operation_failed' });
  assert.equal(receipt.counters.usedAfter, 1);
  assert.ok(!fs.existsSync(location.workspace)); assert.ok(!fs.existsSync(location.gatewaySocket));
  assert.ok(!JSON.stringify(receipt).includes('PRIVATE_CREDENTIAL_SENTINEL'));
  assert.ok(!fs.readFileSync(receipt.artifact, 'utf8').includes('PRIVATE_CREDENTIAL_SENTINEL'));
  assert.throws(() => fs.fstatSync(descriptor), { code: 'EBADF' });
  const ledger = new DatabaseSync(path.join(f.directory, 'model-budget.sqlite')); ledger.close();
});

test('host proof read-back refuses a tool-created symlink', async t => {
  const f = await fixture(t, async (_spec, state) => {
    fs.symlinkSync(path.join(f.directory, 'safe-target.txt'), path.join(state.workspace, 'tool-proof.txt'));
    return { code: 0, toolCompleted: true, finalMatched: true };
  });
  fs.writeFileSync(path.join(f.directory, 'safe-target.txt'), AUTHENTICATED_MODEL_RESULT);
  const receipt = await f.run();
  assert.equal(receipt.status, 'pilot_failed'); assert.equal(receipt.result.proofMatched, false);
});

test('production identity and settings cannot be overridden by pilot options or fake environment', async t => {
  const f = await fixture(t, async () => assert.fail('Invalid overrides must fail before running a process'));
  for (const options of [{ args: ['--dangerously-bypass-approvals-and-sandbox'] }, { scope: 'private-reset' }, { directory: '/tmp/reset' },
    { attemptLimit: 10000 }, { upstream: 'http://127.0.0.1' }, { authFile: '/other/auth.json' }, { codeMode: 'only' }]) {
    assert.equal((await f.run(options)).status, 'pilot_options_refused');
  }
  assert.equal(AUTHENTICATED_PILOT_ATTEMPTS, 2);
  assert.equal(AUTHENTICATED_CAMPAIGN_SCOPE, 'private-bot-reliability-01a2339e-17e0-7040-b908-c4d4766005e2');
  assert.equal(AUTHENTICATED_CAMPAIGN_DIRECTORY, '/home/endlessblink/.local/share/termfleet/bot-reliability/01a2339e-17e0-7040-b908-c4d4766005e2');
  assert.ok(!fs.existsSync(path.join(f.directory, 'campaign.json')));
  assert.throws(() => createAuthenticatedModelPilotForTest({ ...f.options, upstream: 'https://chatgpt.com' }), /fake loopback/);
  assert.throws(() => createAuthenticatedModelPilotForTest({ ...f.options, directory: AUTHENTICATED_CAMPAIGN_DIRECTORY }), /private fake/);
});

test('executable fake CLI exercises actual private process, output parser, and safe receipt', async t => {
  const f = await fixture(t);
  const nativeBinary = path.join(path.dirname(f.options.syntheticAuthFile), 'fake-codex');
  fs.writeFileSync(nativeBinary, `#!/opt/node/bin/node
import fs from 'node:fs'; import http from 'node:http';
for(const fd of fs.readdirSync('/proc/self/fd')) { let target='';try{target=fs.readlinkSync('/proc/self/fd/'+fd)}catch{};if(target.endsWith('/auth.json'))throw new Error('Pinned auth descriptor leaked past bwrap'); }
const request=()=>new Promise((resolve,reject)=>{const req=http.request({socketPath:process.env.TF_MODEL_GATEWAY_SOCKET,path:'/backend-api/codex/responses',method:'POST'},res=>{res.resume();res.once('end',()=>resolve(res.statusCode))});req.once('error',reject);req.end('{}')});
if(await request()!==200 || await request()!==200) process.exit(1);
fs.writeFileSync('/work/tool-proof.txt','TF_AUTH_PILOT_OK');
console.log('PRIVATE_STDOUT_SENTINEL');console.error('PRIVATE_STDERR_SENTINEL');
console.log(JSON.stringify({type:'item.completed',item:{type:'command_execution',status:'completed',exit_code:0}}));
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'TF_AUTH_PILOT_OK'}}));
`, { mode: 0o700 });
  const run = createAuthenticatedModelPilotForTest({ ...f.options, nativeBinary });
  const receipt = await run();
  assert.equal(receipt.status, 'passed', JSON.stringify(receipt));
  assert.equal(receipt.counters.usedAfter, 2); assert.equal(f.forwarded(), 2);
  assert.deepEqual(receipt.result, { toolCompleted: true, finalMatched: true, proofMatched: true });
  assert.ok(!fs.readFileSync(receipt.artifact, 'utf8').includes('PRIVATE_'));
});

test('setup refusal returns only an enumerated phase and reason without credential contents', async t => {
  const f = await fixture(t, async () => assert.fail('Invalid model must not start a process'));
  const receipt = await f.run({ model: 'PRIVATE SENTINEL' });
  assert.equal(receipt.status, 'pilot_setup_or_execution_failed');
  assert.deepEqual(receipt.failure, { phase: 'boundary', reason: 'model_or_effort_invalid' });
  assert.equal(receipt.counters.usedAfter, 0); assert.ok(!JSON.stringify(receipt).includes('PRIVATE SENTINEL'));
});

test('actual process output overflow terminates the owned boundary and produces a safe failure', async t => {
  const f = await fixture(t);
  const nativeBinary = path.join(path.dirname(f.options.syntheticAuthFile), 'fake-codex');
  fs.writeFileSync(nativeBinary, `#!/opt/node/bin/node
process.stdout.write('PRIVATE_'.repeat(20000));setInterval(()=>{},1000);
`, { mode: 0o700 });
  const receipt = await createAuthenticatedModelPilotForTest({ ...f.options, nativeBinary })();
  assert.equal(receipt.status, 'pilot_output_refused');
  assert.equal(receipt.counters.usedAfter, 0); assert.equal(f.forwarded(), 0);
  assert.ok(!fs.readFileSync(receipt.artifact, 'utf8').includes('PRIVATE_'));
});

test('actual CLI JSON failures retain only six approved error categories', async t => {
  const f = await fixture(t);
  const nativeBinary = path.join(path.dirname(f.options.syntheticAuthFile), 'fake-codex');
  const events = [
    { type: 'error', message: '401 authentication failed PRIVATE_AUTH_SENTINEL' },
    { type: 'turn.failed', error: { message: 'model_not_found PRIVATE_MODEL_SENTINEL' } },
    { type: 'item.completed', item: { type: 'error', message: '429 quota exceeded PRIVATE_LIMIT_SENTINEL' } },
    { type: 'error', message: 'stream disconnected: error sending request PRIVATE_NETWORK_SENTINEL' },
    { type: 'error', message: '403 permission denied PRIVATE_POLICY_SENTINEL' },
    { type: 'error', message: 'PRIVATE_UNKNOWN_SENTINEL' },
    { type: 'item.completed', item: { type: 'agent_message', text: '401 429 403 PRIVATE_NON_ERROR_SENTINEL' } },
    { type: 'error', message: 'Model metadata not found. Defaulting to fallback metadata PRIVATE_METADATA_SENTINEL' },
  ];
  fs.writeFileSync(nativeBinary, `#!/opt/node/bin/node
console.error('PRIVATE_STDERR_SENTINEL');
console.log('null');console.log('PRIVATE_INVALID_JSON_SENTINEL');
process.stdout.write(${JSON.stringify(events.map(event => JSON.stringify(event)).join('\n'))});
process.exitCode=1;
`, { mode: 0o700 });
  const receipt = await createAuthenticatedModelPilotForTest({ ...f.options, nativeBinary })();
  assert.equal(receipt.status, 'pilot_failed');
  assert.deepEqual(receipt.failure, { phase: 'process', reason: 'exit_failed' });
  assert.deepEqual(receipt.diagnostics.cliErrors, { auth: 1, model_unavailable: 1, rate_limit: 1,
    transport: 1, policy: 1, unknown: 2 });
  assert.equal(receipt.counters.usedAfter, 0); assert.equal(f.forwarded(), 0);
  for (const route of Object.values(receipt.diagnostics.gateway)) assert.equal(route.received, 0);
  assert.ok(!fs.readFileSync(receipt.artifact, 'utf8').includes('PRIVATE_'));
});

test('receipt refuses arbitrary error category keys and invalid diagnostic counts from a fixture', async t => {
  const f = await fixture(t, async () => ({ code: 1,
    cliErrors: { auth: 2, model_unavailable: -1, rate_limit: 'PRIVATE_SENTINEL', transport: Infinity,
      policy: 1.5, unknown: 1, PRIVATE_SENTINEL: 99 },
    cliLifecycle: { events: { 'turn.failed': 2, PRIVATE_SENTINEL: 99 }, commands: { started: 'PRIVATE_SENTINEL', failed: -1 } } }));
  const receipt = await f.run();
  assert.deepEqual(receipt.diagnostics.cliErrors, { auth: 2, model_unavailable: 0, rate_limit: 0,
    transport: 0, policy: 0, unknown: 1 });
  assert.ok(!fs.readFileSync(receipt.artifact, 'utf8').includes('PRIVATE_'));
  assert.equal(receipt.diagnostics.cliLifecycle.events['turn.failed'], 2);
  assert.equal(receipt.diagnostics.cliLifecycle.commands.started, 0);
  assert.equal(receipt.diagnostics.cliLifecycle.commands.failed, 0);
});

test('actual CLI lifecycle counters distinguish execution failures without retaining commands or output', async t => {
  const f = await fixture(t);
  const nativeBinary = path.join(path.dirname(f.options.syntheticAuthFile), 'fake-codex');
  const events = [
    { type: 'thread.started', thread_id: 'PRIVATE_THREAD_SENTINEL' }, { type: 'turn.started' },
    { type: 'item.started', item: { type: 'command_execution', status: 'in_progress', command: 'PRIVATE_COMMAND_SENTINEL' } },
    { type: 'item.completed', item: { type: 'command_execution', status: 'failed', exit_code: 7, aggregated_output: 'PRIVATE_OUTPUT_SENTINEL' } },
    { type: 'item.completed', item: { type: 'command_execution', status: 'declined', exit_code: null } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'PRIVATE_MODEL_TEXT_SENTINEL' } },
    { type: 'item.completed', item: { type: 'error', message: 'Unknown tool PRIVATE_TOOL_SENTINEL' } },
    { type: 'item.completed', item: { type: 'error', message: 'Failed to parse tool arguments PRIVATE_ARGUMENT_SENTINEL' } },
    { type: 'error', message: 'Sandbox permission denied PRIVATE_POLICY_SENTINEL' },
    { type: 'error', message: 'Failed to execute command PRIVATE_ERROR_SENTINEL' },
    { type: 'error', message: 'Model metadata not found. Defaulting to fallback metadata PRIVATE_METADATA_SENTINEL' },
    { type: 'item.completed', item: { type: 'PRIVATE_ITEM_SENTINEL' } },
    { type: 'PRIVATE_EVENT_SENTINEL' }, { type: 'turn.failed', error: { message: 'PRIVATE_UNKNOWN_SENTINEL' } },
  ];
  fs.writeFileSync(nativeBinary, `#!/opt/node/bin/node\nprocess.stdout.write(${JSON.stringify(events.map(event => JSON.stringify(event)).join('\n'))});process.exitCode=1;\n`, { mode: 0o700 });
  const receipt = await createAuthenticatedModelPilotForTest({ ...f.options, nativeBinary })();
  const lifecycle = receipt.diagnostics.cliLifecycle;
  assert.equal(receipt.status, 'pilot_failed');
  assert.deepEqual(lifecycle.commands, { started: 1, completed: 0, failed: 1, declined: 1, exit_zero: 0, exit_nonzero: 1, exit_missing: 1 });
  assert.deepEqual(lifecycle.toolErrors, { unknown_tool: 1, invalid_arguments: 1, policy_refused: 1, execution_failed: 1 });
  assert.deepEqual(lifecycle.messages, { empty: 0, nonempty: 1, expected_marker: 0 });
  assert.equal(lifecycle.warnings.fallback_model_metadata, 1);
  assert.equal(lifecycle.events.other, 1); assert.equal(lifecycle.itemsCompleted.other, 1);
  assert.equal(receipt.counters.usedAfter, 0); assert.equal(f.forwarded(), 0);
  assert.ok(!fs.readFileSync(receipt.artifact, 'utf8').includes('PRIVATE_'));
});

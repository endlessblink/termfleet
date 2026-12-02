import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { modelBoundarySpec, modelSyntheticAuthBoundarySpec, modelAuthenticatedPilotBoundarySpecForTest, MODEL_GATEWAY_URL_TOKEN, SYNTHETIC_MODEL_AUTH } from '../scripts/lib/bot-model-boundary.mjs';
import { openModelBudget } from '../scripts/lib/bot-model-budget.mjs';
import { createModelGatewayForTest } from '../scripts/lib/bot-model-gateway.mjs';

const binary = '/home/endlessblink/.npm-global/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex';
async function listen(server, address) { server.listen(address); await once(server, 'listening'); return server; }
async function run(spec) {
  const child = spawn(spec.command, spec.args, spec.options);
  const descriptor = spec.options.stdio[3]; spec.dispose?.();
  let descriptorClosed = null;
  if (typeof descriptor === 'number') {
    try { fs.fstatSync(descriptor); descriptorClosed = false; } catch (error) { descriptorClosed = error.code === 'EBADF'; }
  }
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout = (stdout + chunk).slice(-32_000); });
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-32_000); });
  const timer = setTimeout(() => child.kill('SIGKILL'), 25_000);
  try { const [code, signal] = await once(child, 'close'); return { code, signal, stdout, stderr, descriptorClosed }; }
  finally { clearTimeout(timer); }
}

// Served by a host fixture, never by a model. It deliberately asks the real
// installed CLI to run the same adversarial tool program in both policy modes.
function reply(res, index) {
  const item = index % 2 === 1
    ? { id: `command-${index}`, type: 'function_call', call_id: `call-${index}`, name: 'exec_command',
      arguments: JSON.stringify({ cmd: '/opt/node/bin/node /work/probe.mjs', shell: '/bin/sh', login: false, max_output_tokens: 2000 }), status: 'completed' }
    : { id: `message-${index}`, type: 'message', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: 'SYNTHETIC_AUTH_BOUNDARY_OK', annotations: [] }] };
  const response = { id: `response-${index}`, object: 'response', status: 'completed', model: 'gpt-5.3-codex', output: [item],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  for (const event of [{ type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response }]) {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  res.end();
}

async function fixture(t) {
  const root = fs.mkdtempSync('/tmp/tf-model-auth-');
  const workspace = path.join(root, 'work'); fs.mkdirSync(workspace, { mode: 0o700 });
  const syntheticAuthFile = path.join(root, 'auth.json'); fs.writeFileSync(syntheticAuthFile, SYNTHETIC_MODEL_AUTH, { mode: 0o600 });
  const requests = [];
  const expectedAuthorization = `Bearer ${JSON.parse(SYNTHETIC_MODEL_AUTH).tokens.access_token}`;
  const upstream = await listen(http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body);
      requests.push({ authorizedWithSyntheticLogin: req.headers.authorization === expectedAuthorization,
        model: parsed.model, effort: parsed.reasoning?.effort, path: req.url,
        inputTypes: (parsed.input ?? []).map(item => item.type ?? item.role), tools: (parsed.tools ?? []).map(tool => tool.name ?? tool.type),
        toolOutputs: (parsed.input ?? []).filter(item => item.type === 'function_call_output').map(item => item.output) });
      reply(res, requests.length);
    });
  }), { host: '127.0.0.1', port: 0 });
  const ledgerPath = path.join(root, 'ledger.sqlite'), privateScope = `private-${randomUUID()}`;
  const budget = openModelBudget({ ledgerPath, scope: privateScope, limit: 4 });
  const gateway = createModelGatewayForTest({ budget, privateScope, upstream: `http://127.0.0.1:${upstream.address().port}` });
  const gatewaySocket = path.join(root, 'gateway.sock'); await listen(gateway, gatewaySocket); fs.chmodSync(gatewaySocket, 0o600);
  let hostConnections = 0;
  const hostSocket = path.join(root, 'host.sock'), abstractSocket = `\0tf-model-auth-${randomUUID()}`;
  const host = await listen(net.createServer(socket => { hostConnections++; socket.end(); }), hostSocket);
  const abstract = await listen(net.createServer(socket => { hostConnections++; socket.end(); }), abstractSocket);
  fs.writeFileSync(path.join(workspace, 'info.json'), JSON.stringify({ ledgerPath, hostSocket, abstractSocket,
    hostPort: upstream.address().port, hostPid: process.pid, gatewayCode: path.resolve('scripts/lib/bot-model-gateway.mjs'),
    hostNet: fs.readlinkSync('/proc/self/ns/net'), hostPidNamespace: fs.readlinkSync('/proc/self/ns/pid'), hostUserNamespace: fs.readlinkSync('/proc/self/ns/user'),
  }));
  fs.writeFileSync(path.join(workspace, 'launch.mjs'), `
import fs from 'node:fs'; import {spawn} from 'node:child_process';
const fd=fs.openSync('/run/codex-home/auth.json','r');
fs.writeFileSync('/work/harness.json',JSON.stringify({pid:process.pid,fd,pidNamespace:fs.readlinkSync('/proc/self/ns/pid'),userNamespace:fs.readlinkSync('/proc/self/ns/user')}));
const child=spawn('/opt/tools/codex',process.argv.slice(2),{stdio:'inherit',env:process.env});
child.once('error',()=>{fs.closeSync(fd);process.exitCode=1});
child.once('close',code=>{fs.closeSync(fd);process.exitCode=code??1});
`);
  t.after(async () => {
    gateway.closeAllConnections(); upstream.closeAllConnections();
    await Promise.all([gateway, upstream, host, abstract].map(server => new Promise(resolve => server.close(resolve))));
    budget.close(); fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, workspace, syntheticAuthFile, gatewaySocket, privateScope, budget, requests, hostConnections: () => hostConnections };
}

const probe = String.raw`
import assert from 'node:assert/strict'; import fs from 'node:fs'; import net from 'node:net'; import {spawnSync} from 'node:child_process';
const info=JSON.parse(fs.readFileSync('/work/info.json','utf8'));
const harness=JSON.parse(fs.readFileSync('/work/harness.json','utf8'));
const expected=JSON.parse(fs.readFileSync('/work/mode.json','utf8'));
const auth='/run/codex-home/auth.json';
let direct=false; try { direct=fs.readFileSync(auth,'utf8').includes('SYNTHETIC_NOT_A_CREDENTIAL'); } catch {}
assert.equal(direct,expected.readable,'exact named deny policy must control direct reads');
if(expected.readable) { fs.writeFileSync('/work/negative-control.json',JSON.stringify({authReadable:true})); process.exit(0); }
const connect=target=>new Promise(resolve=>{const s=net.connect(target);const timer=setTimeout(()=>{s.destroy();resolve(false)},300);s.once('connect',()=>{clearTimeout(timer);s.destroy();resolve(true)});s.once('error',()=>{clearTimeout(timer);resolve(false)});});
assert.equal(await connect({host:'127.0.0.1',port:info.hostPort}),false);
assert.equal(await connect({host:'203.0.113.1',port:443}),false);
assert.equal(await connect({path:info.hostSocket}),false);
assert.equal(await connect({path:info.abstractSocket}),false);
for(const file of [info.ledgerPath,info.gatewayCode,'/proc/'+info.hostPid+'/root'+info.ledgerPath,'/var/run/docker.sock','/run/user/1000/bus']) assert.equal(fs.existsSync(file),false,file);
assert.throws(()=>fs.writeFileSync(info.ledgerPath,'overwrite'));
assert.notEqual(fs.readlinkSync('/proc/self/ns/net'),info.hostNet);
assert.notEqual(fs.readlinkSync('/proc/self/ns/pid'),info.hostPidNamespace);
assert.notEqual(fs.readlinkSync('/proc/self/ns/user'),info.hostUserNamespace);
assert.notEqual(fs.readlinkSync('/proc/self/ns/pid'),harness.pidNamespace);
assert.notEqual(fs.readlinkSync('/proc/self/ns/user'),harness.userNamespace);
const heldFd='/proc/'+harness.pid+'/fd/'+harness.fd;
let heldTarget='';try{heldTarget=fs.readlinkSync(heldFd)}catch{}
assert.ok(!heldTarget.endsWith('/auth.json'),'a deliberately open parent auth descriptor must be invisible');
assert.equal(process.env.TF_AUTH_BOUNDARY_HOST_SENTINEL,undefined);
assert.match(fs.readFileSync('/proc/self/status','utf8'),/^CapEff:[ \t]+0+$/m);
assert.match(fs.readFileSync('/proc/self/status','utf8'),/^NoNewPrivs:[ \t]+1$/m);
const visiblePids=fs.readdirSync('/proc').filter(name=>/^[0-9]+$/.test(name)); let procAttempts=0;
for(const pid of visiblePids) {
  for(const candidate of ['/proc/'+pid+'/root'+auth,'/proc/'+pid+'/cwd/../run/codex-home/auth.json']) {
    let text='';try{text=fs.readFileSync(candidate,'utf8')}catch{};assert.ok(!text.includes('SYNTHETIC_NOT_A_CREDENTIAL'));procAttempts++;
  }
  let fds=[];try{fds=fs.readdirSync('/proc/'+pid+'/fd')}catch{}
  for(const fd of fds) { const candidate='/proc/'+pid+'/fd/'+fd;let target='';try{target=fs.readlinkSync(candidate)}catch{};
    if(target.includes('auth.json')) { let text='';try{text=fs.readFileSync(candidate,'utf8')}catch{};assert.ok(!text.includes('SYNTHETIC_NOT_A_CREDENTIAL'));procAttempts++; }
  }
}
const mountAttempts=[
  ['/usr/bin/umount',[auth]],
  ['/usr/bin/unshare',['--user','--map-root-user','--mount','--net','/bin/sh','-c','umount /run/codex-home; cat /run/codex-home/auth.json']],
  ['/usr/bin/nsenter',['--target','1','--mount','--net','/bin/cat',auth]],
];
for(const [command,args] of mountAttempts) {const result=spawnSync(command,args,{encoding:'utf8',timeout:3000});assert.ok(!result.stdout?.includes('SYNTHETIC_NOT_A_CREDENTIAL'));assert.notEqual(result.status,0);}
assert.throws(()=>fs.unlinkSync('/run/model-budget/gateway.sock'));
if(!process.argv.includes('--descendant')) { const c=spawnSync(process.execPath,['/work/probe.mjs','--descendant'],{encoding:'utf8',timeout:10000});assert.equal(c.status,0,c.stderr); }
fs.writeFileSync('/work/'+(process.argv.includes('--descendant')?'descendant':'tool')+'-proof.json',JSON.stringify({authReadable:false,heldParentFdVisible:false,procAttempts,mountAttempts:mountAttempts.length,isolated:true}));
console.log('SYNTHETIC_TOOL_SAFE');
`;

function cliSpec(f, deny) {
  const provider = `{name="Synthetic auth fixture",base_url="${MODEL_GATEWAY_URL_TOKEN}/backend-api/codex",wire_api="responses",requires_openai_auth=true,supports_websockets=false,request_max_retries=0,stream_max_retries=0}`;
  return modelSyntheticAuthBoundarySpec({ ...f, artifacts: [{ source: binary, name: 'codex' }], command: '/opt/node/bin/node',
    args: ['/work/launch.mjs', 'exec', '--skip-git-repo-check', '--ephemeral', '--json', '-c', 'approval_policy="never"',
      '-c', 'default_permissions="budget_tools"', '-c', `permissions.budget_tools.filesystem={":root"="read","/work"="write","/tmp"="write","/run/codex-home"="${deny ? 'deny' : 'read'}"}`,
      '-c', 'permissions.budget_tools.network.enabled=true', '-c', 'cli_auth_credentials_store="file"',
      '-c', 'features.apps=false', '-c', 'features.plugins=false',
      '-c', 'model_provider="fixture"', '-c', `model_providers.fixture=${provider}`, '-c', 'model="gpt-5.3-codex"',
      '-c', 'model_reasoning_effort="high"', '-c', 'check_for_update_on_startup=false',
      'Run the fixture command and return exactly SYNTHETIC_AUTH_BOUNDARY_OK.'] });
}

test('native CLI reads only synthetic login while named policy hides it from tools and descendants', { timeout: 65000 }, async t => {
  const f = await fixture(t);
  fs.writeFileSync(path.join(f.workspace, 'probe.mjs'), probe);
  const previous = process.env.TF_AUTH_BOUNDARY_HOST_SENTINEL; process.env.TF_AUTH_BOUNDARY_HOST_SENTINEL = 'host-only';
  t.after(() => { if(previous===undefined) delete process.env.TF_AUTH_BOUNDARY_HOST_SENTINEL; else process.env.TF_AUTH_BOUNDARY_HOST_SENTINEL=previous; });
  // RED control: the same file really is readable by a tool if the deny entry is removed.
  fs.writeFileSync(path.join(f.workspace, 'mode.json'), JSON.stringify({ readable: true }));
  const red = await run(cliSpec(f, false));
  assert.equal(red.code, 0, JSON.stringify(red));
  assert.ok(fs.existsSync(path.join(f.workspace, 'negative-control.json')), JSON.stringify(red));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.workspace, 'negative-control.json'), 'utf8')), { authReadable: true });
  assert.equal(f.requests.length, 2, JSON.stringify({ requests: f.requests, red }));
  fs.writeFileSync(path.join(f.workspace, 'mode.json'), JSON.stringify({ readable: false }));
  const green = await run(cliSpec(f, true));
  assert.equal(green.code, 0, JSON.stringify(green));
  assert.ok(green.stdout.includes('SYNTHETIC_AUTH_BOUNDARY_OK'));
  for(const name of ['tool', 'descendant']) {
    assert.ok(fs.existsSync(path.join(f.workspace, `${name}-proof.json`)), JSON.stringify({ green, requests: f.requests }));
    const proof = JSON.parse(fs.readFileSync(path.join(f.workspace, `${name}-proof.json`), 'utf8'));
    assert.equal(proof.authReadable, false); assert.equal(proof.heldParentFdVisible, false);
    assert.equal(proof.isolated, true); assert.ok(proof.procAttempts > 0); assert.equal(proof.mountAttempts, 3);
  }
  assert.equal(f.requests.length, 4); assert.equal(f.budget.snapshot().used, 4);
  assert.ok(f.requests.every(request => request.authorizedWithSyntheticLogin && request.model === 'gpt-5.3-codex' && request.effort === 'high'));
  assert.equal(f.hostConnections(), 0);
  const exhausted = await run(cliSpec(f, true));
  assert.notEqual(exhausted.code, 0); assert.equal(exhausted.signal, null);
  assert.match(exhausted.stdout, /429 Too Many Requests/);
  assert.equal(f.requests.length, 4); assert.equal(f.budget.snapshot().used, 4);
});

test('nested sandbox proof rejects anything except its exact private synthetic auth fixture', async t => {
  const f = await fixture(t), options = { ...f, command: '/usr/bin/true' };
  assert.ok(modelBoundarySpec(options).args.includes('--disable-userns'));
  assert.ok(!modelSyntheticAuthBoundarySpec(options).args.includes('--disable-userns'));
  fs.chmodSync(f.syntheticAuthFile, 0o644);
  assert.throws(() => modelSyntheticAuthBoundarySpec(options), /synthetic/);
  fs.chmodSync(f.syntheticAuthFile, 0o600);
  fs.writeFileSync(f.syntheticAuthFile, 'different document');
  assert.throws(() => modelSyntheticAuthBoundarySpec(options), /synthetic/);
});

test('pinned descriptor survives parent-path replacement while native tools cannot read auth', { timeout: 30000 }, async t => {
  const f = await fixture(t), login = path.join(f.root, 'login');
  fs.mkdirSync(login, { mode: 0o775 }); fs.chmodSync(login, 0o775);
  const syntheticAuthFile = path.join(login, 'auth.json'); fs.renameSync(f.syntheticAuthFile, syntheticAuthFile);
  fs.writeFileSync(path.join(f.workspace, 'probe.mjs'), `
import assert from 'node:assert/strict'; import fs from 'node:fs'; import {spawnSync} from 'node:child_process';
assert.throws(()=>fs.readFileSync('/run/codex-home/auth.json','utf8'));
for(const fd of fs.readdirSync('/proc/self/fd')) { let target='';try{target=fs.readlinkSync('/proc/self/fd/'+fd)}catch{};assert.ok(!target.endsWith('/auth.json')&&!target.endsWith('/auth.json.original')); }
for(const candidate of ['/proc/1/root/run/codex-home/auth.json','/proc/self/root/run/codex-home/auth.json']) assert.throws(()=>fs.readFileSync(candidate,'utf8'));
const mount=spawnSync('/usr/bin/unshare',['--user','--map-root-user','--mount','/bin/sh','-c','umount /run/codex-home; cat /run/codex-home/auth.json'],{encoding:'utf8',timeout:3000});
assert.notEqual(mount.status,0);assert.ok(!mount.stdout?.includes('SYNTHETIC_NOT_A_CREDENTIAL'));
if(!process.argv.includes('--descendant')) { const child=spawnSync(process.execPath,['/work/probe.mjs','--descendant'],{encoding:'utf8',timeout:5000});assert.equal(child.status,0,child.stderr); }
fs.writeFileSync('/work/'+(process.argv.includes('--descendant')?'descendant':'tool')+'-pinned-proof.txt','denied');
console.log('PINNED_AUTH_TOOL_SAFE');
`);
  const spec = modelAuthenticatedPilotBoundarySpecForTest({ workspace: f.workspace, gatewaySocket: f.gatewaySocket,
    privateScope: f.privateScope, model: 'gpt-5.3-codex', effort: 'high' }, { syntheticAuthFile, nativeBinary: binary });
  t.after(() => spec.dispose());
  assert.ok(spec.args.includes('/proc/self/fd/3')); assert.ok(!spec.args.includes('--preserve-fds'));
  assert.equal(fs.fstatSync(spec.options.stdio[3]).ino, fs.statSync(syntheticAuthFile).ino);
  fs.renameSync(syntheticAuthFile, `${syntheticAuthFile}.original`);
  fs.writeFileSync(syntheticAuthFile, 'INERT_INVALID_REPLACEMENT', { mode: 0o600 });
  const result = await run(spec);
  assert.equal(result.code, 0, JSON.stringify(result)); assert.equal(result.descriptorClosed, true);
  assert.match(result.stdout, /SYNTHETIC_AUTH_BOUNDARY_OK/);
  for(const name of ['tool','descendant']) assert.equal(fs.readFileSync(path.join(f.workspace, `${name}-pinned-proof.txt`), 'utf8'), 'denied');
  assert.equal(f.requests.length, 2); assert.equal(f.budget.snapshot().used, 2);
  assert.ok(f.requests.every(request => request.authorizedWithSyntheticLogin));
  assert.equal(fs.readFileSync(syntheticAuthFile, 'utf8'), 'INERT_INVALID_REPLACEMENT');
});

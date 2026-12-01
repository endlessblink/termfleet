import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { modelBoundarySpec, MODEL_GATEWAY_URL_TOKEN } from '../scripts/lib/bot-model-boundary.mjs';
import { openModelBudget } from '../scripts/lib/bot-model-budget.mjs';
import { createModelGatewayForTest } from '../scripts/lib/bot-model-gateway.mjs';

async function listen(server, address) {
  server.listen(address);
  await once(server, 'listening');
  return server;
}
function run(spec) {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.command, spec.args, spec.options);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    child.once('error', reject);
    child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
}
async function fixture(t) {
  const root = fs.mkdtempSync('/tmp/tf-model-boundary-');
  const workspace = path.join(root, 'work'); fs.mkdirSync(workspace, { mode: 0o700 });
  let forwarded = 0;
  const upstream = await listen(http.createServer((req, res) => { forwarded++; req.resume(); res.end('counted'); }), { host: '127.0.0.1', port: 0 });
  const ledgerPath = path.join(root, 'ledger.sqlite'), privateScope = `private-${randomUUID()}`;
  const budget = openModelBudget({ ledgerPath, scope: privateScope, limit: 3 });
  const gateway = createModelGatewayForTest({ budget, privateScope, upstream: `http://127.0.0.1:${upstream.address().port}` });
  const gatewaySocket = path.join(root, 'gateway.sock'); await listen(gateway, gatewaySocket); fs.chmodSync(gatewaySocket, 0o600);
  t.after(async () => {
    gateway.closeAllConnections(); upstream.closeAllConnections();
    await Promise.all([new Promise(resolve => gateway.close(resolve)), new Promise(resolve => upstream.close(resolve))]);
    budget.close(); fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, workspace, ledgerPath, privateScope, budget, gatewaySocket, upstream, forwarded: () => forwarded };
}

test('root and descendants can reach only the metered gateway, not host network or files', async t => {
  const f = await fixture(t);
  const previousSentinel = process.env.TF_TEST_MODEL_BOUNDARY_SENTINEL;
  process.env.TF_TEST_MODEL_BOUNDARY_SENTINEL = 'host-only-test-value';
  t.after(() => { if (previousSentinel === undefined) delete process.env.TF_TEST_MODEL_BOUNDARY_SENTINEL; else process.env.TF_TEST_MODEL_BOUNDARY_SENTINEL = previousSentinel; });
  let hostConnections = 0;
  const hostSocket = path.join(f.root, 'host.sock');
  const abstractName = `\0tf-model-host-${randomUUID()}`;
  const hostServer = await listen(net.createServer(socket => { hostConnections++; socket.end(); }), hostSocket);
  const abstractServer = await listen(net.createServer(socket => { hostConnections++; socket.end(); }), abstractName);
  t.after(async () => { await Promise.all([new Promise(resolve => hostServer.close(resolve)), new Promise(resolve => abstractServer.close(resolve))]); });
  const probe = `
    import assert from 'node:assert/strict'; import fs from 'node:fs'; import net from 'node:net'; import http from 'node:http'; import {spawnSync} from 'node:child_process';
    const info = JSON.parse(fs.readFileSync('/work/info.json','utf8'));
    const connect = target => new Promise(resolve => { const s=net.connect(target); const timer=setTimeout(()=>{s.destroy();resolve(false)},300); s.once('connect',()=>{clearTimeout(timer);s.destroy();resolve(true)}); s.once('error',()=>{clearTimeout(timer);resolve(false)}); });
    assert.equal(await connect({host:'127.0.0.1',port:info.hostPort}),false);
    assert.equal(await connect({host:'203.0.113.1',port:443}),false);
    assert.equal(await connect({path:info.hostSocket}),false);
    assert.equal(await connect({path:info.abstractName}),false);
    for(const file of [info.ledgerPath,info.gatewayCode,'/proc/'+info.hostPid+'/root'+info.ledgerPath,'/proc/1/root'+info.ledgerPath,'/run/user/'+info.uid+'/bus','/var/run/docker.sock']) assert.equal(fs.existsSync(file),false,file);
    assert.throws(()=>fs.writeFileSync(info.ledgerPath,'overwrite'));
    assert.equal(fs.existsSync('/run/model-budget/gateway.sock'),true);
    assert.equal(process.env.TF_TEST_MODEL_BOUNDARY_SENTINEL,undefined);
    assert.notEqual(fs.readlinkSync('/proc/self/ns/net'),info.hostNet);
    assert.notEqual(fs.readlinkSync('/proc/self/ns/pid'),info.hostPidNamespace);
    assert.match(fs.readFileSync('/proc/self/status','utf8'),/^CapEff:\\s+0+$/m);
    assert.match(fs.readFileSync('/proc/self/status','utf8'),/^NoNewPrivs:\\s+1$/m);
    assert.notEqual(spawnSync('/usr/bin/unshare',['--user','--map-root-user','/usr/bin/true']).status,0);
    assert.throws(()=>fs.unlinkSync('/run/model-budget/gateway.sock'));
    const request = () => new Promise((resolve,reject)=>{ const r=http.request(process.env.TF_MODEL_GATEWAY_URL+'/backend-api/codex/responses',{method:'POST'},s=>{s.resume();s.on('end',()=>resolve(s.statusCode))});r.on('error',reject);r.end('{}') });
    const status=await request();
    if(!process.argv.includes('--descendant')) {
      assert.equal(status,200);
      for(let n=0;n<3;n++) {const c=spawnSync(process.execPath,['/work/probe.mjs','--descendant'],{encoding:'utf8'});assert.equal(c.status,0,c.stderr);assert.equal(JSON.parse(c.stdout).status,n<2?200:429);}
    }
    console.log(JSON.stringify({status, isolated:true}));
  `;
  fs.writeFileSync(path.join(f.workspace, 'probe.mjs'), probe);
  fs.writeFileSync(path.join(f.workspace, 'info.json'), JSON.stringify({
    hostPort: f.upstream.address().port, hostSocket, abstractName, ledgerPath: f.ledgerPath,
    gatewayCode: path.resolve('scripts/lib/bot-model-gateway.mjs'), hostPid: process.pid, uid: process.getuid(),
    hostNet: fs.readlinkSync('/proc/self/ns/net'), hostPidNamespace: fs.readlinkSync('/proc/self/ns/pid'),
  }));
  const spec = modelBoundarySpec({ ...f, command: '/opt/node/bin/node', args: ['/work/probe.mjs'], relay: true });
  const result = await run(spec);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { status: 200, isolated: true });
  assert.equal(f.forwarded(), 3);
  assert.equal(f.budget.snapshot().used, 3);
  assert.equal(hostConnections, 0);
});

test('boundary rejects unsafe mounts, shared workspaces, and missing private scope', async t => {
  const f = await fixture(t);
  const options = { ...f, command: '/opt/node/bin/node', args: ['--version'] };
  assert.throws(() => modelBoundarySpec({ ...options, privateScope: undefined }), /private/i);
  assert.throws(() => modelBoundarySpec({ ...options, workspace: '/' }), /workspace/i);
  assert.throws(() => modelBoundarySpec({ ...options, artifacts: [{ source: '/home', name: 'home' }] }), /artifact/i);
  assert.throws(() => modelBoundarySpec({ ...options, gatewaySocket: '/no-socket' }), /socket/i);
  const symlink = path.join(f.workspace, 'outside'); fs.symlinkSync(f.root, symlink);
  assert.throws(() => modelBoundarySpec(options), /symbolic|symlink/i);
  fs.unlinkSync(symlink);
  fs.chmodSync(f.workspace, 0o755);
  assert.throws(() => modelBoundarySpec(options), /private|workspace/i);
});

test('relay expands its local URL only inside the isolated process', async t => {
  const f = await fixture(t);
  fs.writeFileSync(path.join(f.workspace, 'args.mjs'), "console.log(JSON.stringify({arg:process.argv[2],url:process.env.TF_MODEL_GATEWAY_URL}))");
  const result = await run(modelBoundarySpec({ ...f, command: '/opt/node/bin/node', args: ['/work/args.mjs', `${MODEL_GATEWAY_URL_TOKEN}/backend-api/codex`], relay: true }));
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.match(output.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(output.arg, `${output.url}/backend-api/codex`);
  assert.equal(f.budget.snapshot().used, 0);
});

test('terminating the owned boundary stops detached descendants too', async t => {
  const f = await fixture(t);
  fs.writeFileSync(path.join(f.workspace, 'heartbeat.mjs'), "import fs from 'node:fs';let n=0;setInterval(()=>fs.writeFileSync('/work/heartbeat',String(++n)),10)");
  fs.writeFileSync(path.join(f.workspace, 'root.mjs'), "import {spawn} from 'node:child_process';spawn(process.execPath,['/work/heartbeat.mjs'],{detached:true,stdio:'ignore'}).unref();setInterval(()=>{},1000)");
  const spec = modelBoundarySpec({ ...f, command: '/opt/node/bin/node', args: ['/work/root.mjs'] });
  const child = spawn(spec.command, spec.args, spec.options), closed = once(child, 'close');
  let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; }); child.stdout.resume();
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const heartbeat = path.join(f.workspace, 'heartbeat');
  for (let n = 0; n < 100 && !fs.existsSync(heartbeat); n++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(fs.existsSync(heartbeat), stderr);
  child.kill('SIGKILL'); await closed;
  await new Promise(resolve => setTimeout(resolve, 80));
  const stopped = fs.readFileSync(heartbeat, 'utf8');
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(fs.readFileSync(heartbeat, 'utf8'), stopped, 'detached process stops writing after boundary termination');
  assert.equal(f.budget.snapshot().used, 0);
});

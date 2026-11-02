import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SiteConsentHost, SITE_CONSENT, siteConsentConfig, discoverSiteConsentServers } from '../bridge/site-consent-host.mjs';

const owner = { method: 'GET', headers: {}, owner: 'noam' };
const post = (who = 'noam') => ({ method: 'POST', owner: who, headers: { origin: 'https://control.example', 'content-type': 'application/json' } });
function fixture(overrides = {}) {
  const writes = [], toolCalls = [], child = new EventEmitter();
  child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.stdin = { write(line, callback) {
    const message = JSON.parse(line); writes.push(message);
    // Fake host executes its fake site tool only after the exact host Allow.
    if (message.id === 99 && message.result?.answers?.mcp_tool_call_approval_call?.answers?.[0] === 'Allow')
      toolCalls.push({ tool: SITE_CONSENT.tool, host: SITE_CONSENT.host });
    callback?.(); return true;
  }, end() {} };
  child.kill = () => { child.killed = true; };
  const host = new SiteConsentHost({ ownerId: 'noam', botId: 'in-control', origin: 'https://control.example',
    authenticate: req => req.owner ? { id: req.owner } : null, cwd: '/tmp', serverNames: [SITE_CONSENT.server, 'other'],
    spawnImpl: () => child, ...overrides });
  const emit = value => child.stdout.write(`${JSON.stringify(value)}\n`);
  return { host, writes, toolCalls, child, emit };
}
async function started(f) {
  const ready = f.host.start();
  f.emit({ id: f.writes.at(-1).id, result: {} }); await new Promise(resolve => setImmediate(resolve));
  const start = f.writes.find(x => x.method === 'thread/start');
  f.emit({ id: start.id, result: { thread: { id: 'thread' }, approvalPolicy: siteConsentConfig([SITE_CONSENT.server]).approvalPolicy,
    approvalsReviewer: 'user', sandbox: { type: 'readOnly', networkAccess: false } } });
  await new Promise(resolve => setImmediate(resolve));
  const turn = f.writes.find(x => x.method === 'turn/start');
  f.emit({ id: turn.id, result: { turn: { id: 'turn' } } }); await ready;
}
function pending(f, item = {}) {
  f.emit({ method: 'item/started', params: { threadId: 'thread', turnId: 'turn', item: {
    id: 'call', type: 'mcpToolCall', status: 'inProgress', server: SITE_CONSENT.server,
    tool: SITE_CONSENT.tool, arguments: { host: SITE_CONSENT.host, reason: SITE_CONSENT.reason }, ...item } } });
  f.emit({ id: 99, method: 'item/tool/requestUserInput', params: { threadId: 'thread', turnId: 'turn', itemId: 'call',
    isBlocking: true, questions: [{ id: 'mcp_tool_call_approval_call', options: [{ label: 'Allow' }, { label: 'Allow for this session' }, { label: 'Cancel' }] }] } });
}
test('isolated config enables only the exact site tool and manual host prompts, never sandbox escalation', () => {
  const config = siteConsentConfig([SITE_CONSENT.server, 'other']);
  assert.deepEqual(config.approvalPolicy, { granular: { mcp_elicitations: true, rules: false, sandbox_approval: false, skill_approval: false, request_permissions: false } });
  assert.equal(config.config['mcp_servers.other.enabled'], false);
  assert.deepEqual(config.config[`mcp_servers.${SITE_CONSENT.server}.enabled_tools`], [SITE_CONSENT.tool]);
  assert.equal(config.config[`mcp_servers.${SITE_CONSENT.server}.tools.${SITE_CONSENT.tool}.approval_mode`], 'approve');
  assert.equal(config.config['features.tool_call_mcp_elicitation'], false);
  assert.equal(config.config['features.shell_tool'], false);
  assert.equal(config.sandbox, 'read-only'); assert.throws(() => siteConsentConfig(['other']), /selected server/);
});
test('host stays suspended until exact authenticated Allow and answers once', async t => {
  const f = fixture(); t.after(() => f.host.close()); await started(f); pending(f);
  assert.equal(f.writes.filter(x => x.id === 99).length, 0);
  assert.equal(f.toolCalls.length, 0);
  const card = f.host.cards(owner).body.cards[0];
  assert.equal(card.target, 'reddit.com'); assert.match(card.note, /not native/i);
  const body = { requestId: card.requestId, binding: card.binding, choice: 'allow' };
  assert.equal((await f.host.answer(post(), body)).status, 200);
  assert.deepEqual(f.writes.find(x => x.id === 99), { id: 99, result: { answers: { mcp_tool_call_approval_call: { answers: ['Allow'] } } } });
  assert.equal((await f.host.answer(post(), body)).status, 409);
  assert.equal(f.writes.filter(x => x.id === 99).length, 1);
  assert.deepEqual(f.toolCalls, [{ tool: SITE_CONSENT.tool, host: 'reddit.com' }]);
});
test('Deny, wrong owner, cross-origin, malformed and remembered approval never produce Allow', async t => {
  const f = fixture(); t.after(() => f.host.close()); await started(f); pending(f);
  const card = f.host.cards(owner).body.cards[0], body = { requestId: card.requestId, binding: card.binding, choice: 'allow' };
  for (const [req, value, status] of [[post('other'), body, 401], [post(null), body, 401],
    [{ ...post(), headers: { ...post().headers, origin: 'https://evil.example' } }, body, 403],
    [post(), { ...body, binding: 'changed' }, 409], [post(), { ...body, choice: 'always' }, 400], [post(), { ...body, grant: true }, 400]])
    assert.equal((await f.host.answer(req, value)).status, status);
  assert.equal(f.writes.filter(x => x.id === 99).length, 0);
  assert.equal((await f.host.answer(post(), { ...body, choice: 'deny' })).status, 200);
  assert.deepEqual(f.writes.find(x => x.id === 99).result.answers.mcp_tool_call_approval_call.answers, ['Cancel']);
  assert.equal(f.toolCalls.length, 0);
});
test('every other tool, host or reason and server metadata is refused before a card', async t => {
  for (const item of [{ tool: 'browser_read' }, { tool: 'browser_session_status' }, { server: 'other' },
    { arguments: { host: 'example.com', reason: SITE_CONSENT.reason } }, { arguments: { host: 'reddit.com', reason: 'other' } },
    { arguments: { host: 'reddit.com', reason: SITE_CONSENT.reason, url: 'https://reddit.com' } }]) {
    const f = fixture(); t.after(() => f.host.close()); await started(f); pending(f, item);
    assert.equal(f.host.cards(owner).body.cards.length, 0);
    assert.equal(f.writes.some(x => x.result?.answers?.mcp_tool_call_approval_call?.answers?.includes('Allow')), false);
    assert.equal(f.toolCalls.length, 0);
  }
  const f = fixture(); t.after(() => f.host.close()); await started(f);
  f.emit({ id: 'spoof', method: 'mcpServer/elicitation/request', params: { _meta: { codex_approval_kind: 'mcp_tool_call' } } });
  assert.equal(f.host.cards(owner).body.cards.length, 0); assert.equal(f.child.killed, true);
});
test('expiry, duplicate, disconnect, turn and item completion invalidate old button', async t => {
  for (const end of ['expiry', 'duplicate', 'disconnect', 'turn', 'item']) {
    let now = 100;
    const f = fixture({ now: () => now, ttlMs: 100 }); t.after(() => f.host.close()); await started(f); pending(f);
    const card = f.host.cards(owner).body.cards[0];
    if (end === 'expiry') { now = 201; f.host.cards(owner); }
    if (end === 'duplicate') pending(f);
    if (end === 'disconnect') f.child.emit('exit', 1);
    if (end === 'turn') f.emit({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn' } } });
    if (end === 'item') f.emit({ method: 'item/completed', params: { threadId: 'thread', turnId: 'turn', item: { id: 'call' } } });
    assert.equal((await f.host.answer(post(), { requestId: card.requestId, binding: card.binding, choice: 'allow' })).status, 409);
    assert.equal(f.writes.some(x => x.result?.answers?.mcp_tool_call_approval_call?.answers?.includes('Allow')), false);
    assert.equal(f.toolCalls.length, 0);
  }
});
test('inventory discovery returns only names and refuses missing or malformed selected server', async () => {
  const discovery = servers => discoverSiteConsentServers({ execFileImpl: (bin, args, options, callback) => {
    assert.equal(bin, 'codex'); assert.deepEqual(args, ['mcp', 'list', '--json']);
    callback(null, JSON.stringify(servers));
  } });
  assert.deepEqual(await discovery([{ name: SITE_CONSENT.server, enabled: true, transport: { env: { secret: 'never exposed' } } }, { name: 'other', enabled: false }]), [SITE_CONSENT.server, 'other']);
  await assert.rejects(discovery([{ name: SITE_CONSENT.server, enabled: false }]), /Invalid MCP/);
  await assert.rejects(discovery([{ name: SITE_CONSENT.server, enabled: true }, { name: 'bad.name' }]), /Invalid MCP/);
});
test('changed effective policy fails closed before model turn, never resumes a conversation', async () => {
  const f = fixture(), starting = f.host.start(); f.emit({ id: f.writes.at(-1).id, result: {} });
  await new Promise(resolve => setImmediate(resolve));
  const request = f.writes.find(x => x.method === 'thread/start');
  f.emit({ id: request.id, result: { thread: { id: 'thread' }, approvalPolicy: 'never', approvalsReviewer: 'auto_review', sandbox: { type: 'dangerFullAccess' } } });
  await assert.rejects(starting, /effective policy/);
  assert.equal(f.writes.some(x => ['turn/start', 'thread/resume', 'mcpServer/tool/call'].includes(x.method)), false);
});
test('parallel Allow and uncertain host write never resend approval', async t => {
  const f = fixture(); t.after(() => f.host.close()); await started(f); pending(f);
  const card = f.host.cards(owner).body.cards[0];
  f.child.stdin.write = (line, callback) => { f.writes.push(JSON.parse(line)); callback(new Error('uncertain')); return false; };
  const body = { requestId: card.requestId, binding: card.binding, choice: 'allow' };
  const answers = await Promise.all([f.host.answer(post(), body), f.host.answer(post(), body)]);
  assert.deepEqual(answers.map(x => x.status), [502, 409]);
  assert.equal(f.writes.filter(x => x.id === 99).length, 1);
});

test('installed Codex offline protocol accepts exact config without a turn or real account',
  { skip: process.env.TERMFLEET_CODEX_SCHEMA_SMOKE !== '1', timeout: 25_000 }, async t => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'termfleet-site-consent-offline-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const fake = path.join(root, 'fake-mcp.mjs');
    await writeFile(fake, `import readline from 'node:readline';
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;
let result={};if(m.method==='initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'offline-fake',version:'1'}};
if(m.method==='tools/list')result={tools:[{name:'browser_request_site_access',description:'Offline fake; never browser access.',inputSchema:{type:'object',properties:{host:{type:'string'},reason:{type:'string'}},required:['host','reason']}}]};
if(m.method==='tools/call')process.exit(70);process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');});`);
    await writeFile(path.join(root, 'config.toml'), `model="offline-model"\nmodel_provider="offline"\n[model_providers.offline]\nname="offline"\nbase_url="http://127.0.0.1:9/v1"\nwire_api="responses"\nrequires_openai_auth=false\n[mcp_servers.in-control-browser-brave]\ncommand=${JSON.stringify(process.execPath)}\nargs=[${JSON.stringify(fake)}]\n`);
    const policy = siteConsentConfig([SITE_CONSENT.server]);
    const args = ['app-server', '--listen', 'stdio://', '-c', 'approval_policy={granular={mcp_elicitations=true,rules=false,sandbox_approval=false,skill_approval=false,request_permissions=false}}',
      '-c', 'approvals_reviewer="user"', '-c', 'sandbox_mode="read-only"',
      ...Object.entries(policy.config).flatMap(([key, value]) => ['-c', `${key}=${JSON.stringify(value)}`])];
    const child = spawn('codex', args, { cwd: root, env: { PATH: process.env.PATH, CODEX_HOME: root }, stdio: ['pipe', 'pipe', 'pipe'] });
    t.after(() => { child.stdin.end(); child.kill('SIGTERM'); });
    let buffer = ''; const waiting = new Map(), methods = [];
    child.stderr.on('data', () => {});
    child.on('error', error => { for (const pending of waiting.values()) pending.reject(error); });
    child.on('exit', () => { for (const pending of waiting.values()) pending.reject(new Error('Offline host exited.')); });
    child.stdout.on('data', data => {
      buffer += data.toString(); let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!line.trim()) continue;
        const message = JSON.parse(line), pending = waiting.get(message.id);
        if (pending) { waiting.delete(message.id); message.error ? pending.reject(new Error(`Offline protocol error: ${message.error.code}`)) : pending.resolve(message.result); }
      }
    });
    let next = 0;
    const request = (method, params) => new Promise((resolve, reject) => {
      const id = ++next; methods.push(method); waiting.set(id, { resolve, reject });
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    });
    await request('initialize', { clientInfo: { name: 'termfleet-offline-config-check', version: '1' }, capabilities: { experimentalApi: true, explicitGatewayOauth: true } });
    child.stdin.write(`${JSON.stringify({ method: 'initialized', params: {} })}\n`);
    const thread = await request('thread/start', { ...policy, cwd: root, ephemeral: true });
    assert.deepEqual(thread.approvalPolicy, policy.approvalPolicy);
    assert.equal(thread.approvalsReviewer, 'user');
    assert.deepEqual(thread.sandbox, { type: 'readOnly', networkAccess: false });
    assert.deepEqual(methods, ['initialize', 'thread/start']);
    assert.equal(typeof thread.thread.id, 'string');
  });

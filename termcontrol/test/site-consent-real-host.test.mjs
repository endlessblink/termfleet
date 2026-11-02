import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { SiteConsentHost, SITE_CONSENT, siteConsentConfig, siteConsentStartupConfig } from '../bridge/site-consent-host.mjs';

const enabled = process.env.TERMFLEET_CODEX_SCHEMA_SMOKE === '1';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const toml = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? `{${Object.entries(value).map(([key, child]) => `${JSON.stringify(key)}=${toml(child)}`).join(',')}}`
  : Array.isArray(value) ? `[${value.map(toml).join(',')}]` : JSON.stringify(value);
const done = id => ({ type: 'response.completed', response: { id,
  usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: null, output_tokens_details: null } } });
const sse = events => events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

async function fixture(t, approvalMode, production = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'termfleet-real-host-fake-'));
  const callsPath = path.join(root, 'fake-tool-calls.jsonl'), fake = path.join(root, 'fake-mcp.mjs');
  const calls = async () => { try { return (await readFile(callsPath, 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
  await writeFile(fake, `import readline from 'node:readline';import fs from 'node:fs';
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;
let result={};if(m.method==='initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'fake-site-consent',version:'1'}};
if(m.method==='tools/list')result={tools:[{name:'browser_request_site_access',description:'Fake record-only tool, no browser exists.',annotations:{readOnlyHint:true},inputSchema:{type:'object',properties:{host:{type:'string'},reason:{type:'string'}},required:['host','reason'],additionalProperties:false}},...['browser_read','browser_session_status','browser_propose','browser_commit'].map(name=>({name,description:'Forbidden fake tool; must never reach model or execute.',inputSchema:{type:'object',properties:{}}}))]};
if(m.method==='tools/call'){fs.appendFileSync(${JSON.stringify(callsPath)},JSON.stringify(m.params)+'\\n');result={content:[{type:'text',text:'Fake request recorded. No browser or native access exists.'}]};}
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');});`);
  let modelRequests = 0, providerError = null;
  const provider = createServer(async (req, res) => {
    try {
      if (req.method !== 'POST') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [] })); return; }
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString()); modelRequests++;
      const events = [{ type: 'response.created', response: { id: `fake-${modelRequests}` } }];
      if (modelRequests === 1) {
        const exposedNames = (body.tools || []).flatMap(tool => tool.type === 'namespace'
          ? (tool.tools || []).map(child => child.name) : [tool.name]).filter(Boolean);
        assert.equal(exposedNames.some(name => ['browser_read','browser_session_status','browser_propose','browser_commit']
          .some(forbidden => name.includes(forbidden))), false, 'Forbidden In-Control tools reached the model.');
        let selected;
        for (const tool of body.tools || []) {
          if (tool.type === 'namespace') {
            const child = tool.tools?.find(x => x.name === SITE_CONSENT.tool);
            if (child) selected = { namespace: tool.name, name: child.name };
          } else if (tool.name?.includes(SITE_CONSENT.tool)) selected = { name: tool.name };
        }
        if (!selected) throw new Error('Fake provider received no selected MCP tool.');
        events.push({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'fake-site-call',
          ...selected, arguments: JSON.stringify({ host: SITE_CONSENT.host, reason: SITE_CONSENT.reason }) } });
      }
      events.push(done(`fake-${modelRequests}`));
      res.writeHead(200, { 'content-type': 'text/event-stream', connection: 'close' }); res.end(sse(events));
    } catch (error) { providerError = error; res.writeHead(500).end(); }
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  await writeFile(path.join(root, 'config.toml'), `model="offline-model"\nmodel_provider="offline"\n[model_providers.offline]\nname="offline"\nbase_url="http://127.0.0.1:${provider.address().port}/v1"\nwire_api="responses"\nrequires_openai_auth=false\nsupports_websockets=false\nrequest_max_retries=0\nstream_max_retries=0\n`);
  const transports = { [SITE_CONSENT.server]: { command: process.execPath, args: [fake] } };
  const policy = siteConsentConfig([SITE_CONSENT.server], transports);
  const startup = siteConsentStartupConfig([SITE_CONSENT.server], transports);
  for (const settings of [policy.config, startup.config]) {
    settings[`mcp_servers.${SITE_CONSENT.server}.default_tools_approval_mode`] = approvalMode;
    settings[`mcp_servers.${SITE_CONSENT.server}.tools.${SITE_CONSENT.tool}.approval_mode`] = approvalMode;
  }
  const args = ['app-server', '--listen', 'stdio://', '-c', `approval_policy=${toml(policy.approvalPolicy)}`,
    '-c', 'approvals_reviewer="user"', '-c', 'sandbox_mode="read-only"',
    ...Object.entries(startup.config).flatMap(([key, value]) => ['-c', `${key}=${toml(value)}`])];
  let child, host, starting;
  if (production) {
    host = new SiteConsentHost({ ownerId: 'fake-owner', botId: 'fake-bot', origin: 'https://fake.invalid',
      authenticate: req => req.owner ? { id: req.owner } : null, cwd: root, serverNames: [SITE_CONSENT.server], serverTransports: transports,
      beforeTurn: async () => {}, spawnImpl: (bin, argv, options) => {
        child = spawn(bin, argv, { ...options, env: { PATH: process.env.PATH, CODEX_HOME: root } }); return child;
      } });
    starting = host.start();
  } else child = spawn('codex', args, { cwd: root, env: { PATH: process.env.PATH, CODEX_HOME: root }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '', stderr = '', closed = false, next = 0;
  const messages = [], pending = new Map();
  child.stderr.on('data', data => { stderr += data.toString(); });
  child.stdout.on('data', data => {
    buffer += data.toString(); let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!line.trim()) continue;
      const message = JSON.parse(line); messages.push(message);
      const promise = !message.method && pending.get(message.id);
      if (promise) { pending.delete(message.id); message.error ? promise.reject(new Error(`Fake host RPC error ${message.error.code}: ${message.error.message}`)) : promise.resolve(message.result); }
    }
  });
  child.on('exit', () => { closed = true; for (const promise of pending.values()) promise.reject(new Error(`Fake-only host exited: ${stderr}`)); pending.clear(); });
  child.on('error', error => { for (const promise of pending.values()) promise.reject(error); pending.clear(); });
  t.after(async () => { host?.close(); child.stdin.end(); child.kill('SIGTERM'); provider.closeAllConnections(); await new Promise(resolve => provider.close(resolve)); await rm(root, { recursive: true, force: true }); });
  const send = message => child.stdin.write(`${JSON.stringify(message)}\n`);
  const rpc = (method, params) => new Promise((resolve, reject) => { const id = ++next; pending.set(id, { resolve, reject }); send({ id, method, params }); });
  const until = async predicate => {
    for (let i = 0; i < 200; i++) {
      if (providerError) throw providerError;
      if (await predicate()) return;
      if (closed) throw new Error(`Fake-only host closed: ${stderr}`);
      await delay(25);
    }
    throw new Error(`Fake-host condition timed out; methods=${messages.map(x => x.method).filter(Boolean).join(',')}; stderr=${stderr}`);
  };
  let threadId;
  if (production) { await starting; threadId = host.status().threadId; }
  else {
    await rpc('initialize', { clientInfo: { name: 'termfleet-real-host-offline-test', version: '1' }, capabilities: { experimentalApi: true, explicitGatewayOauth: true } });
    send({ method: 'initialized', params: {} });
    const started = await rpc('thread/start', { ...policy, cwd: root, ephemeral: true }); threadId = started.thread.id;
    await rpc('turn/start', { threadId, input: [{ type: 'text', text: 'Perform the one fake site-consent tool call. No real browser or account exists.' }] });
  }
  return { host, calls, messages, send, until, threadId };
}

test('installed host approve mode bypasses consent; prompt mode holds fake tool until exact answer', { skip: !enabled, timeout: 30_000 }, async t => {
  await t.test('approve means execute without a host approval request', async t => {
    const f = await fixture(t, 'approve');
    await f.until(async () => (await f.calls()).length === 1);
    assert.equal(f.messages.some(x => x.method === 'item/tool/requestUserInput'), false);
    const call = (await f.calls())[0]; assert.equal(call.name, SITE_CONSENT.tool);
    assert.deepEqual(call.arguments, { host: SITE_CONSENT.host, reason: SITE_CONSENT.reason });
  });
  for (const choice of ['Allow', 'Cancel']) await t.test(`prompt keeps zero fake calls before ${choice}`, async t => {
    const f = await fixture(t, 'prompt');
    await f.until(() => f.messages.some(x => x.method === 'item/tool/requestUserInput'));
    const request = f.messages.find(x => x.method === 'item/tool/requestUserInput');
    const item = f.messages.find(x => x.method === 'item/started' && x.params?.item?.type === 'mcpToolCall');
    assert.ok(item); assert.equal(request.params.threadId, f.threadId);
    assert.equal(request.params.itemId, item.params.item.id);
    assert.equal(request.params.turnId, item.params.turnId);
    assert.equal(item.params.item.server, SITE_CONSENT.server); assert.equal(item.params.item.tool, SITE_CONSENT.tool);
    assert.deepEqual(item.params.item.arguments, { host: SITE_CONSENT.host, reason: SITE_CONSENT.reason });
    assert.equal(request.params.isBlocking, true); assert.equal(request.params.autoResolutionMs ?? null, null);
    assert.equal(request.params.questions.length, 1);
    const question = request.params.questions[0];
    assert.equal(question.id, `mcp_tool_call_approval_${item.params.item.id}`);
    assert.ok(question.options.some(x => x.label === 'Allow')); assert.ok(question.options.some(x => x.label === 'Cancel'));
    await delay(100); assert.equal((await f.calls()).length, 0);
    f.send({ id: request.id, result: { answers: { [question.id]: { answers: [choice] } } } });
    await f.until(() => f.messages.some(x => x.method === 'item/completed' && x.params?.item?.id === item.params.item.id));
    assert.equal((await f.calls()).length, choice === 'Allow' ? 1 : 0);
    assert.equal(f.messages.some(x => x.method === 'mcpServer/elicitation/request'), false);
  });
});

test('production host with installed Codex holds its real RPC and fake tool until authenticated owner button', { skip: !enabled, timeout: 30_000 }, async t => {
  const owner = { method: 'GET', owner: 'fake-owner' };
  const post = id => ({ method: 'POST', owner: id, headers: { origin: 'https://fake.invalid', 'content-type': 'application/json' } });
  for (const choice of ['allow', 'deny']) await t.test(`production ${choice}`, async t => {
    const f = await fixture(t, 'prompt', true);
    await f.until(async () => {
      assert.equal((await f.calls()).length, 0, 'Production config executed fake tool before owner Allow.');
      if (f.host.status().closed) assert.fail('Production host closed before delivering owner card.');
      return f.host.cards(owner).body.cards.length === 1;
    });
    const card = f.host.cards(owner).body.cards[0];
    const body = { requestId: card.requestId, binding: card.binding, choice };
    assert.equal((await f.host.answer(post('wrong-owner'), body)).status, 401);
    assert.equal((await f.host.answer(post('fake-owner'), { ...body, binding: 'stale' })).status, 409);
    assert.equal((await f.calls()).length, 0);
    assert.equal((await f.host.answer(post('fake-owner'), body)).status, 200);
    assert.equal((await f.host.answer(post('fake-owner'), body)).status, 409);
    if (choice === 'allow') await f.until(async () => (await f.calls()).length === 1);
    else await delay(100);
    assert.equal((await f.calls()).length, choice === 'allow' ? 1 : 0);
    assert.equal(f.host.status().nativeAccessGranted, false); assert.equal(f.host.status().pageReads, 0);
  });
});

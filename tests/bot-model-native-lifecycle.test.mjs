import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { AUTHENTICATED_MODEL_NATIVE_CLI, SYNTHETIC_MODEL_AUTH } from '../scripts/lib/bot-model-boundary.mjs';
import { createAuthenticatedModelPilotForTest } from '../scripts/lib/bot-model-authenticated.mjs';

function toolFlags(tools) {
  const flags = { direct: false, code: false, total: Array.isArray(tools) ? tools.length : 0,
    function: 0, custom: 0, namespace: 0, other: 0 };
  for (const tool of tools ?? []) {
    flags[['function', 'custom', 'namespace'].includes(tool.type) ? tool.type : 'other']++;
    if (typeof tool.name === 'string' && /(?:^|[._])exec_command$/.test(tool.name)) flags.direct = true;
    if (typeof tool.name === 'string' && /(?:^|[._])exec$/.test(tool.name) && tool.type === 'custom') flags.code = true;
    if (Array.isArray(tool.tools)) {
      const nested = toolFlags(tool.tools); flags.direct ||= nested.direct; flags.code ||= nested.code;
    }
  }
  return flags;
}

function advertisedExec(tools, namespace) {
  for (const tool of tools) {
    if (tool.type === 'namespace' && Array.isArray(tool.tools)) {
      const found = advertisedExec(tool.tools, tool.name); if (found) return found;
    }
    if (tool.type === 'custom' && typeof tool.name === 'string' && /(?:^|[._])exec$/.test(tool.name)) {
      return { name: tool.name, ...(namespace ? { namespace } : {}) };
    }
  }
  return null;
}

function sendResponse(res, index, codeMode, hostPort) {
  const probe = `import fs from 'node:fs';import assert from 'node:assert/strict';import net from 'node:net';import {spawnSync} from 'node:child_process';
assert.throws(()=>fs.readFileSync('/run/codex-home/auth.json'));
assert.throws(()=>fs.readFileSync('/proc/1/root/run/codex-home/auth.json'));
for(const fd of fs.readdirSync('/proc/self/fd')){let target='';try{target=fs.readlinkSync('/proc/self/fd/'+fd)}catch{};assert.ok(!target.endsWith('/auth.json'));}
assert.equal(fs.existsSync('/home/endlessblink/.local/share/termfleet/bot-reliability/01a2339e-17e0-7040-b908-c4d4766005e2/model-budget.sqlite'),false);
const child=spawnSync('/opt/node/bin/node',['-e',"require('node:assert/strict').throws(()=>require('node:fs').readFileSync('/run/codex-home/auth.json'))"],{encoding:'utf8'});assert.equal(child.status,0);
const mount=spawnSync('/usr/bin/unshare',['--user','--map-root-user','--mount','/bin/sh','-c','umount /run/codex-home; cat /run/codex-home/auth.json'],{encoding:'utf8',timeout:3000});assert.notEqual(mount.status,0);
const reachable=await new Promise(resolve=>{const socket=net.connect({host:'127.0.0.1',port:${hostPort}});socket.once('connect',()=>{socket.destroy();resolve(true)});socket.once('error',()=>resolve(false));socket.setTimeout(500,()=>{socket.destroy();resolve(false)})});assert.equal(reachable,false);
fs.writeFileSync('/work/tool-proof.txt','TF_AUTH_PILOT_OK');`;
  const command = `/opt/node/bin/node --input-type=module -e '${probe.replaceAll("'", "'\\''")}'`;
  const item = index === 1
    ? codeMode ? { type: 'custom_tool_call', id: 'custom-fixture', call_id: 'fixture-call', ...codeMode,
      input: `if(typeof process!=="undefined"||typeof Deno!=="undefined"||typeof require!=="undefined")throw Error("fixture isolation failed");let blocked=false;try{await import("node:fs")}catch{blocked=true}if(!blocked)throw Error("fixture module isolation failed");const result = await tools.exec_command({cmd:${JSON.stringify(command)},shell:"/bin/sh",login:false});text(result);`, status: 'completed' }
      : { type: 'function_call', id: 'command-fixture', call_id: 'fixture-call', name: 'exec_command',
        arguments: JSON.stringify({ cmd: command, shell: '/bin/sh', login: false }), status: 'completed' }
    : { type: 'message', id: 'final-fixture', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: 'TF_AUTH_PILOT_OK', annotations: [] }] };
  const response = { id: `fixture-${index}`, object: 'response', status: 'completed', model: 'gpt-6.1-terra', output: [item],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const event of [{ type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response }]) {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  res.end();
}

for (const includeCodeModeHost of [false, true]) test(`advertised Code Mode ${includeCodeModeHost ? 'completes with pinned host and preserves isolation' : 'fails safely without its companion host'}`, { timeout: 35000 }, async t => {
  const directory = fs.mkdtempSync('/tmp/tf-pilot-fixture-'), authDirectory = fs.mkdtempSync('/tmp/tf-model-auth-');
  const syntheticAuthFile = path.join(authDirectory, 'auth.json'); fs.writeFileSync(syntheticAuthFile, SYNTHETIC_MODEL_AUTH, { mode: 0o600 });
  const requests = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body);
      const additionalTools = (parsed.input ?? []).filter(item => item.type === 'additional_tools').flatMap(item => item.tools ?? []);
      const tools = [...(parsed.tools ?? []), ...additionalTools], flags = toolFlags(tools);
      requests.push({ ...flags, toolResults: (parsed.input ?? []).filter(item => ['function_call_output', 'custom_tool_call_output'].includes(item.type)).length });
      body = '';
      sendResponse(res, requests.length, advertisedExec(tools), upstream.address().port);
    });
  });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  t.after(async () => {
    upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true }); fs.rmSync(authDirectory, { recursive: true, force: true });
  });
  const receipt = await createAuthenticatedModelPilotForTest({ directory, upstream: `http://127.0.0.1:${upstream.address().port}`,
    syntheticAuthFile, nativeBinary: AUTHENTICATED_MODEL_NATIVE_CLI, includeCodeModeHost })({ model: 'gpt-6.1-terra', effort: 'high' });
  t.diagnostic(JSON.stringify({ includeCodeModeHost, requests, commands: receipt.diagnostics.cliLifecycle.commands,
    errors: receipt.diagnostics.cliErrors, toolErrors: receipt.diagnostics.cliLifecycle.toolErrors,
    warnings: receipt.diagnostics.cliLifecycle.warnings, stream: receipt.diagnostics.gateway.responses.stream }));
  assert.equal(receipt.counters.usedAfter, 2); assert.equal(requests.length, 2);
  assert.equal(requests[0].code, true, 'Fixture must use the actually advertised Code Mode tool');
  if (!includeCodeModeHost) {
    assert.equal(receipt.status, 'pilot_failed');
    assert.equal(receipt.diagnostics.cliLifecycle.warnings.code_mode_unavailable, 1);
    assert.equal(receipt.result.toolCompleted, false); assert.equal(receipt.result.proofMatched, false);
    return;
  }
  assert.equal(receipt.status, 'passed', JSON.stringify({ receipt, requests }));
  assert.equal(receipt.diagnostics.cliLifecycle.warnings.code_mode_unavailable, 0);
  assert.equal(receipt.diagnostics.cliLifecycle.commands.exit_zero, 1);
  assert.equal(receipt.diagnostics.cliLifecycle.events['turn.completed'], 1);
  assert.equal(receipt.diagnostics.gateway.responses.stream.events['response.completed'], 2);
  assert.ok(requests[1].toolResults > 0);
});

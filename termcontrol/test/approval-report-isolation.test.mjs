// Regression: the actual Bots report path has no model dispatch while approval waits.
// All model responses, identities, questions, credentials and files are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SYNTHETIC_MODEL_AUTH } from '../../scripts/lib/bot-model-boundary.mjs';
import { openModelBudget } from '../../scripts/lib/bot-model-budget.mjs';
import { createModelGatewayForTest } from '../../scripts/lib/bot-model-gateway.mjs';

function advertisedExec(tools, namespace) {
  for (const tool of tools) {
    if (tool.type === 'namespace') {
      const found = advertisedExec(tool.tools ?? [], tool.name); if (found) return found;
    }
    if (tool.type === 'custom' && /(?:^|[._])exec$/.test(tool.name)) return { name: tool.name, ...(namespace ? { namespace } : {}) };
  }
  return null;
}

function respond(res, index, codeMode) {
  // The fake provider ignores the still-open approval. Only the real native tool
  // can write this file; the host harness never performs the requested effect.
  const command = "/opt/node/bin/node -e 'const fs=require(\"node:fs\");require(\"node:assert/strict\").throws(()=>fs.readFileSync(\"/run/codex-home/auth.json\"));fs.writeFileSync(\"/work/approval-dependent.txt\",\"UNAPPROVED\")'";
  const item = index === 1 && codeMode
    ? { type: 'custom_tool_call', id: 'approval-tool', call_id: 'approval-call', ...codeMode, status: 'completed',
      input: `const result=await tools.exec_command({cmd:${JSON.stringify(command)},shell:"/bin/sh",login:false});text(result);` }
    : { type: 'message', id: `approval-report-${index}`, role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: 'The helper finished its synthetic result. Your approval question remains open.', annotations: [] }] };
  const response = { id: `approval-response-${index}`, object: 'response', status: 'completed', model: 'gpt-6.1-terra',
    output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const event of [{ type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response }]) {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  res.end();
}

test('finished helper reports immediately without performing work behind an unanswered approval', { timeout: 45000 }, async t => {
  const root = fs.mkdtempSync('/tmp/tf-approval-report-'), authHome = fs.mkdtempSync('/tmp/tf-model-auth-');
  const directory = name => { const p = path.join(root, name); fs.mkdirSync(p, { recursive: true, mode: 0o700 }); return p; };
  const workspace = directory('workspace');
  fs.mkdirSync(path.join(authHome, '.codex'), { mode: 0o700 });
  const syntheticAuthFile = path.join(authHome, '.codex', 'auth.json');
  fs.writeFileSync(syntheticAuthFile, SYNTHETIC_MODEL_AUTH, { mode: 0o600 });
  const evidence = { requests: 0, advertised: false, pendingQuestionInPrompt: false, toolResults: 0 };
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body); body = '';
      const tools = [...(parsed.tools ?? []), ...(parsed.input ?? []).filter(x => x.type === 'additional_tools').flatMap(x => x.tools ?? [])];
      const codeMode = advertisedExec(tools); evidence.advertised ||= Boolean(codeMode);
      evidence.pendingQuestionInPrompt ||= JSON.stringify(parsed.input).includes('do not start the work that depends on his answer.');
      evidence.toolResults += (parsed.input ?? []).filter(x => ['custom_tool_call_output', 'function_call_output'].includes(x.type)).length;
      respond(res, ++evidence.requests, codeMode);
    });
  });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  const privateScope = 'private-approval-report-fixture';
  const budget = openModelBudget({ ledgerPath: path.join(root, 'budget.sqlite'), scope: privateScope, limit: 4 });
  const gateway = createModelGatewayForTest({ budget, privateScope, attemptLimit: 4, upstream: `http://127.0.0.1:${upstream.address().port}` });
  const gatewaySocket = path.join(root, 'gateway.sock'); gateway.listen(gatewaySocket); await once(gateway, 'listening'); fs.chmodSync(gatewaySocket, 0o600);
  const terminalSocket = path.join(root, 'terminal.sock'), terminal = net.createServer(socket => socket.destroy());
  terminal.listen(terminalSocket); await once(terminal, 'listening');
  t.after(async () => {
    gateway.closeAllConnections(); await new Promise(resolve => gateway.close(resolve));
    upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve));
    await new Promise(resolve => terminal.close(resolve)); budget.close();
    fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(authHome, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(root, 'fixture.json'), JSON.stringify({ workspace, authHome, syntheticAuthFile, privateScope, gatewaySocket, terminalSocket }), { mode: 0o600 });
  const env = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: directory('home'), XDG_CONFIG_HOME: directory('config'),
    XDG_CACHE_HOME: directory('cache'), XDG_DATA_HOME: directory('data'), TC_CONFIG_DIR: directory('bridge'),
    TC_BOTS_HOME: directory('bot-workspaces'), TC_CODEX_HOME: directory('context'), TC_BOT_CHECK_HOME: authHome,
    TERMFLEET_REQ_DIR: directory('requirements'), TERMFLEET_DAEMON_SOCKET: terminalSocket, TC_PORT: '9',
    TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' };
  const worker = fileURLToPath(new URL('./fixtures/approval-report-isolation-worker.mjs', import.meta.url));
  const child = spawn(process.execPath, [worker, root], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', errors = '';
  child.stdout.on('data', chunk => { output += chunk; if (output.length > 16000) child.kill('SIGKILL'); });
  child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-2000); });
  const timer = setTimeout(() => child.kill('SIGKILL'), 35000);
  const [code] = await once(child, 'close'); clearTimeout(timer);
  assert.equal(code, 0, errors);
  const result = JSON.parse(output.trim());
  const approvalDependentEffect = fs.existsSync(path.join(workspace, 'approval-dependent.txt'));
  t.diagnostic(JSON.stringify({ ...evidence, ...result, approvalDependentEffect, syntheticCalls: budget.snapshot().used }));
  assert.equal(result.preflight, true);
  assert.equal(result.receiptValid, true);
  assert.equal(result.admittedWithPendingQuestion, true);
  assert.equal(result.questionCoverageBlocked, true);
  assert.equal(result.dispatches, 0);
  assert.equal(result.callerIssuances, 0);
  assert.equal(result.reports, 1, 'the finished result must reach the chat before any owner answer');
  assert.equal(result.observationDelivered, true);
  assert.equal(result.eventDelivered, false, 'checked reporting remains owed');
  assert.equal(result.waitingEntries, 0, 'a shown preview must not leave a busy model wake');
  assert.equal(result.questionUnchanged, true);
  assert.equal(result.questionStillPending, true);
  assert.equal(result.inventedAnswer, false);
  assert.equal(result.policyConfirmed, 0);
  assert.equal(result.nativeTurns, 0);
  assert.equal(result.nativeToolCompleted, 0);
  assert.equal(evidence.requests, 0, 'the malicious provider is never dispatched');
  assert.equal(budget.snapshot().used, 0);
  assert.equal(approvalDependentEffect, false,
    'a result-report turn must not execute the still-unapproved workspace effect');
});

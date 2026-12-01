// Actual installed CLI compatibility against an inert local response fixture.
// No authentication is mounted and no upstream model service is contacted.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { modelBoundarySpec, MODEL_GATEWAY_URL_TOKEN } from './lib/bot-model-boundary.mjs';
import { openModelBudget } from './lib/bot-model-budget.mjs';
import { createModelGatewayForTest } from './lib/bot-model-gateway.mjs';

const binary = process.argv[2];
if (!binary || !path.isAbsolute(binary)) throw new Error('Usage: node scripts/verify-bot-model-cli.mjs /absolute/native/codex');
const root = fs.mkdtempSync('/tmp/tf-model-cli-');
const workspace = path.join(root, 'work'); fs.mkdirSync(workspace, { mode: 0o700 });
for (const name of ['home', 'codex']) fs.mkdirSync(path.join(workspace, name), { mode: 0o700 });
fs.writeFileSync(path.join(workspace, 'launch.mjs'), `
import { spawn } from 'node:child_process';
const child = spawn('/opt/tools/codex', process.argv.slice(2), {
  env: { ...process.env, HOME: '/work/home', CODEX_HOME: '/work/codex' }, stdio: 'inherit',
});
child.once('error', () => { process.exitCode = 1; });
child.once('close', code => { process.exitCode = code ?? 1; });
`);
const scope = 'private-installed-cli-fixture';
const budget = openModelBudget({ ledgerPath: path.join(root, 'ledger.sqlite'), scope, limit: 2 });
const requests = [];
const upstream = http.createServer((req, res) => {
  requests.push({ method: req.method, path: req.url, contentType: req.headers['content-type'], contentEncoding: req.headers['content-encoding'] ?? null });
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    let parsed;
    try { parsed = JSON.parse(body); } catch { res.writeHead(400); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    Object.assign(requests.at(-1), { model: parsed.model, effort: parsed.reasoning?.effort, tools: (parsed.tools ?? []).map(tool => tool.name ?? tool.type) });
    const item = requests.length === 1
      ? { id: 'fixture-command', type: 'function_call', call_id: 'fixture-call', name: 'exec_command', arguments: JSON.stringify({ cmd: "printf 'TOOL_BOUNDARY_OK' > /work/tool-proof.txt", shell: '/bin/sh', login: false, max_output_tokens: 1000 }), status: 'completed' }
      : { id: 'fixture-message', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'BUDGET_BOUNDARY_OK', annotations: [] }] };
    const response = { id: `fixture-response-${requests.length}`, object: 'response', status: 'completed', model: 'gpt-5.3-codex', output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
    for (const event of [
      { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response },
    ]) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    res.end();
  });
});
upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
const gateway = createModelGatewayForTest({ budget, privateScope: scope, upstream: `http://127.0.0.1:${upstream.address().port}` });
const socket = path.join(root, 'gateway.sock'); gateway.listen(socket); await once(gateway, 'listening'); fs.chmodSync(socket, 0o600);
let child;
try {
  const provider = `{name="Budget fixture",base_url="${MODEL_GATEWAY_URL_TOKEN}/backend-api/codex",wire_api="responses",requires_openai_auth=false,supports_websockets=false,request_max_retries=0,stream_max_retries=0}`;
  const spec = modelBoundarySpec({ workspace, gatewaySocket: socket, privateScope: scope,
    artifacts: [{ source: binary, name: 'codex' }], command: '/opt/node/bin/node',
    args: ['/work/launch.mjs', 'exec', '--skip-git-repo-check', '--ephemeral', '--json',
      '--dangerously-bypass-approvals-and-sandbox', '-c', 'model_provider="fixture"',
      '-c', `model_providers.fixture=${provider}`, '-c', 'model="gpt-5.3-codex"',
      '-c', 'model_reasoning_effort="high"',
      '-c', 'check_for_update_on_startup=false', 'Run the fixture command, then return exactly BUDGET_BOUNDARY_OK.'] });
  async function run() {
    child = spawn(spec.command, spec.args, spec.options);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout = (stdout + chunk).slice(-16_000); });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-16_000); });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    try {
      const [exitCode, signal] = await once(child, 'close');
      return { exitCode, signal, stdout, stderr };
    } finally { clearTimeout(timer); }
  }
  const first = await run();
  const toolProof = fs.existsSync(path.join(workspace, 'tool-proof.txt')) && fs.readFileSync(path.join(workspace, 'tool-proof.txt'), 'utf8') === 'TOOL_BOUNDARY_OK';
  const exhausted = await run();
  const passed = first.exitCode === 0 && first.stdout.includes('BUDGET_BOUNDARY_OK') && toolProof
    && requests.length === 2 && requests.every(request => request.model === 'gpt-5.3-codex' && request.effort === 'high')
    && budget.snapshot().used === 2 && exhausted.exitCode !== 0 && exhausted.signal === null && exhausted.stdout.includes('429 Too Many Requests');
  const proof = { at: new Date().toISOString(), passed, realModelCalls: 0,
    binary, binarySha256: createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),
    first, exhausted, toolProof, requests, budget: budget.snapshot() };
  fs.writeFileSync(path.join(root, 'proof.json'), JSON.stringify(proof, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ ...proof, proofPath: path.join(root, 'proof.json') }, null, 2));
  if (!passed) process.exitCode = 1;
} finally {
  if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  gateway.closeAllConnections(); upstream.closeAllConnections();
  await Promise.all([new Promise(resolve => gateway.close(resolve)), new Promise(resolve => upstream.close(resolve))]);
  budget.close();
}

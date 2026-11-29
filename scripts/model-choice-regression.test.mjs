import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// D101 exercises the existing public CLI: old code silently ignores the model.
// Test-only userInfo shim isolates canonical starter receipts without adding a
// production environment override to ownership storage.
async function launchFixture(model, replyFor, extra = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-model-choice-'));
  const data = path.join(dir, '.local/share');
  const requests = path.join(data, 'terminal-workspace/child-requests');
  fs.mkdirSync(requests, { recursive: true }); fs.mkdirSync(path.join(dir, '.codex')); fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, '.codex/models_cache.json'), JSON.stringify({ client_version: '0.172.0', fetched_at: new Date().toISOString(), models: [
    { slug: 'fixture-small', visibility: 'list', priority: 1, default_reasoning_level: 'low', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
  ] }));
  fs.writeFileSync(path.join(dir, 'bin/codex'), '#!/bin/sh\nprintf "codex-cli 0.172.0\\n"\n', { mode: 0o700 });
  const shim = path.join(dir, 'home.mjs');
  fs.writeFileSync(shim, `import os from 'node:os';const original=os.userInfo;os.userInfo=()=>({...original(),homedir:${JSON.stringify(dir)}});`);
  fs.writeFileSync(path.join(requests, '.listener'), String(Date.now()));
  const cli = fileURLToPath(new URL('./termfleet-child.mjs', import.meta.url));
  const child = spawn(process.execPath, ['--import', shim, cli, 'spawn', '--provider', 'codex', ...(model ? ['--model', model, '--effort', 'low'] : []), ...extra, '--why', 'Validate catalogue fixture', '--task', 'Read the supplied fixture', '--cwd', dir, '--timeout', '3', '--no-start-app'], {
    env: { PATH: `${path.join(dir, 'bin')}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, CODEX_THREAD_ID: 'fixture-agent-session', CODEX_HOME: path.join(dir, '.codex'), TMPDIR: dir, XDG_DATA_HOME: data,
      BOT_WORKFLOW_CHECKER: path.join(dir, 'absent-checker'), BOT_REGISTRY_PATH: path.join(dir, 'absent-registry') },
  });
  let stderr = '', stdout = '', request = null;
  child.stderr.on('data', value => { stderr += value; }); child.stdout.on('data', value => { stdout += value; });
  const ended = new Promise(resolve => child.once('close', resolve));
  const timeout = setTimeout(() => child.kill('SIGKILL'), 8000);
  const listener = setInterval(() => {
    if (request) return;
    const name = fs.readdirSync(requests).find(name => name.endsWith('.request.json'));
    if (!name) return;
    request = JSON.parse(fs.readFileSync(path.join(requests, name), 'utf8'));
    fs.writeFileSync(path.join(requests, `${request.requestId}.result.json`), JSON.stringify({ requestId: request.requestId, ...replyFor(request) }));
  }, 20);
  try {
    const code = await ended;
    const receipt = request ? JSON.parse(fs.readFileSync(path.join(requests, 'starters', `${request.requestId}.json`), 'utf8')) : null;
    return { code, stderr, stdout, request, receipt };
  } finally { clearTimeout(timeout); clearInterval(listener); child.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('Codex refuses an unknown model and names its installed catalogue choices', async () => {
  const result = await launchFixture('not-installed', () => ({ ok: false, reason: 'fixture must never receive an invalid choice' }));
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /unknown Codex model/i); assert.match(result.stderr, /fixture-small/);
  assert.equal(result.request, null);
});

test('selected model and effort reach native launch and the starter receipt', async () => {
  const result = await launchFixture('fixture-small', request => ({ ok: true, childPaneId: 'terminal-model-fixture', model: request.model, effort: request.effort }));
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.request.model, 'fixture-small'); assert.equal(result.request.effort, 'low');
  assert.equal(result.receipt.model, 'fixture-small'); assert.equal(result.receipt.effort, 'low');
  assert.equal(result.receipt.modelChoiceConfirmed, true);
});

test('an old native launcher cannot silently ignore effort; acknowledged helper remains closeable', async () => {
  const result = await launchFixture('fixture-small', () => ({ ok: true, childPaneId: 'terminal-model-fixture' }));
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /did not confirm.*effort/);
  assert.equal(result.receipt.state, 'started'); assert.equal(result.receipt.paneId, 'terminal-model-fixture');
  assert.equal(result.receipt.modelChoiceConfirmed, false);
});

test('native choice rejection reaches the caller plainly without a retry', async () => {
  const result = await launchFixture('fixture-small', () => ({ ok: false, reason: 'This native launcher does not accept effort' }));
  assert.notEqual(result.code, 0); assert.match(result.stderr, /This native launcher does not accept effort/);
  assert.equal(result.receipt.state, 'failed');
});

// A continuation must not invent a fresh default or require one: Codex resumes its saved conversation.
test('closed-card continuation preserves the conversation without selecting a fresh default', async () => {
  const session = '11111111-1111-4111-8111-111111111111';
  const result = await launchFixture(null, () => ({ ok: true, childPaneId: 'terminal-model-fixture' }), ['--resume', session]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.request.resume, session);
  assert.equal(result.request.model, undefined); assert.equal(result.request.effort, undefined);
  assert.notEqual(result.receipt.modelChoiceConfirmed, true);
});

test('fresh agent starts still refuse omitted model and effort', async () => {
  const result = await launchFixture(null, () => ({ ok: true, childPaneId: 'terminal-model-fixture' }));
  assert.equal(result.code, 2); assert.match(result.stderr, /require explicit --model and --effort/);
  assert.equal(result.request, null);
});

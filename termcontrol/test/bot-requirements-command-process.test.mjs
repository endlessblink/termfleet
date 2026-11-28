import test from 'node:test';
import { readBotState } from '../bridge/bot-stores.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { issueBotCaller } from '../../scripts/lib/bot-caller.mjs';
import { captureMessage, loadLedger } from '../bridge/requirements.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const sourceRoot = path.resolve(process.env.TC_TEST_SOURCE_ROOT || '.');
test('paused real host persists only the current bot turn request across restart', { timeout: 20000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-req-command-process-'));
  const cfg = path.join(root, 'cfg'), dir = path.join(root, 'requirements');
  const botId = 'aaaaaaaaaaaa', generationId = '11111111-1111-4111-8111-111111111111';
  const issuingTurnId = '22222222-2222-4222-8222-222222222222';
  const folder = path.join(cfg, 'bots', botId); fs.mkdirSync(folder, { recursive: true });
  const botFile = path.join(folder, 'bot.json');
  const bot = { id: botId, name: 'Private fixture', provider: 'codex', cwd: root, generationId,
    sessions: { codex: 'fixture-session' }, inflight: { text: 'fixture retained turn', issuingTurnId }, queued: ['retained work'] };
  fs.writeFileSync(botFile, JSON.stringify(bot));
  const pause = path.join(cfg, 'automatic-actions.paused'); fs.writeFileSync(pause, 'fixture pause');
  captureMessage({ source: `bot:${botId}`, project: 'fixture', msgId: 'owner-message', text: 'Explain the fixture result.' }, { dir });
  captureMessage({ source: `bot:${botId}`, project: 'fixture', msgId: 'owner-cli-message', text: 'Explain the command result.' }, { dir });
  captureMessage({ source: 'bot:bbbbbbbbbbbb', project: 'fixture', msgId: 'other-message', text: 'Preserve the other bot request.' }, { dir });
  const foreign = [...loadLedger({ dir }).items.values()].find(item => item.source === 'bot:bbbbbbbbbbbb');
  const own = [...loadLedger({ dir }).items.values()].find(item => item.source === `bot:${botId}`);
  const cliItem = [...loadLedger({ dir }).items.values()].find(item => item.msgId === 'owner-cli-message');
  const receipt = issueBotCaller({ id: botId, name: bot.name, provider: bot.provider, botFolder: folder, sessionId: 'fixture-session', generationId, issuingTurnId }, { base: path.join(cfg, 'bot-callers') });
  // Isolate the authority store only in this subprocess. Production callers keep
  // their normal host authority path, independent of TC_CONFIG_DIR and HOME.
  const callerUrl = pathToFileURL(fs.realpathSync(path.join(sourceRoot, 'scripts/lib/bot-caller.mjs'))).href;
  const originalCallerUrl = `${callerUrl}?private-process-fixture`;
  const callerWrapper = path.join(root, 'private-bot-caller.mjs');
  fs.writeFileSync(callerWrapper, `export * from ${JSON.stringify(originalCallerUrl)};
import { issueBotCaller as issue, resolveBotCaller as resolve } from ${JSON.stringify(originalCallerUrl)};
const isolated = options => ({ ...options, base: ${JSON.stringify(path.join(cfg, 'bot-callers'))} });
export const issueBotCaller = (input, options = {}) => issue(input, isolated(options));
export const resolveBotCaller = (env, options = {}) => resolve(env, isolated(options));\n`);
  const callerLoader = path.join(root, 'private-bot-caller-loader.mjs');
  fs.writeFileSync(callerLoader, `import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
registerHooks({ resolve(specifier, context, nextResolve) {
  const result = nextResolve(specifier, context);
  return result.url === ${JSON.stringify(callerUrl)}
    ? { url: pathToFileURL(${JSON.stringify(callerWrapper)}).href, shortCircuit: true }
    : result;
} });\n`);
  const probe = net.createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const env = { ...process.env, XDG_DATA_HOME: path.join(root, 'data'), XDG_RUNTIME_DIR: path.join(root, 'runtime'),
    TC_CONFIG_DIR: cfg, TC_HOST: '127.0.0.1', TC_PORT: String(port), TERMFLEET_REQ_DIR: dir,
    TC_NO_AGENT_HEALTH: '1', TC_NO_WATCHDOG: '1', TC_NO_AUTO_SLEEP: '1', TC_NO_WAITING_NOTIFY: '1' };
  let child, exited;
  const stop = async () => { if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); if (exited) await exited; };
  t.after(async () => { await stop(); receipt.revoke(); fs.rmSync(root, { recursive: true, force: true }); });
  const start = async () => {
    child = spawn(process.execPath, ['--import', callerLoader, fs.realpathSync(path.join(sourceRoot, 'termcontrol/bridge/start.mjs'))], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    exited = new Promise(resolve => child.once('exit', resolve));
    let output = ''; child.stdout.on('data', bytes => { output += bytes; }); child.stderr.on('data', bytes => { output += bytes; });
    for (let n = 0; n < 160 && !output.includes('TermControl bridge on'); n++) { if (child.exitCode !== null) throw Error(output); await delay(25); }
    assert.match(output, /TermControl bridge on/, output);
  };
  const send = async (body, token = receipt.token) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/bot/requirements/command`, { method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { 'x-termfleet-bot-caller': token } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  await start();
  const anonymous = await send({ args: ['answered', own.id, 'Fixture answer delivered.'] }, '');
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.outcome, 'not_written');
  assert.equal(anonymous.body.code, 'requirements_caller_denied');
  assert.equal(typeof anonymous.body.message, 'string');
  const malformed = await fetch(`http://127.0.0.1:${port}/api/bot/requirements/command`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-termfleet-bot-caller': receipt.token }, body: '{',
  });
  assert.equal(malformed.status, 400);
  const malformedBody = await malformed.json();
  assert.equal(malformedBody.outcome, 'not_written');
  assert.equal(malformedBody.code, 'requirements_command_invalid');
  assert.equal(typeof malformedBody.message, 'string');
  assert.equal(loadLedger({ dir }).items.get(own.id).status, 'new');
  assert.equal((await send({ args: ['answered', foreign.id, 'Must not persist.'] })).status, 403);
  const result = await send({ args: ['answered', own.id, 'Fixture answer delivered.'] });
  assert.equal(result.status, 200, JSON.stringify(result.body)); assert.equal(result.body.ok, true);
  assert.equal(loadLedger({ dir }).items.get(own.id).status, 'answered');
  assert.equal(loadLedger({ dir }).items.get(foreign.id).status, 'new');
  const bytes = fs.readFileSync(path.join(dir, 'ledger.jsonl'));
  assert.equal((await send({ args: ['answered', own.id, 'Fixture answer delivered.'] })).status, 200);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'ledger.jsonl')), bytes, 'duplicate command must not append another status');
  assert.equal(fs.readFileSync(pause, 'utf8'), 'fixture pause');
  assert.deepEqual(readBotState(path.dirname(botFile)).queued, ['retained work']); // looking at what waits writes nothing
  await stop(); await start();
  assert.equal(loadLedger({ dir }).items.get(own.id).status, 'answered');
  // The CLI process cannot create the canonical lock, reproducing the reported
  // bot sandbox boundary. Only the independently running host can persist it.
  const guard = path.join(root, 'deny-ledger-lock.mjs');
  fs.writeFileSync(guard, `import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
const mkdir=fs.mkdirSync;fs.mkdirSync=function(file,...args){if(String(file)===${JSON.stringify(path.join(dir, '.lock'))})throw Object.assign(Error('fixture read-only lock'),{code:'EROFS'});return mkdir.call(this,file,...args);};syncBuiltinESMExports();\n`);
  const cliEnv = { ...env, TERMFLEET_BOT_ID: botId, TERMFLEET_BOT_NAME: bot.name,
    TERMFLEET_BOT_CALLER_TOKEN: receipt.token, TERMFLEET_BOT_BRIDGE_URL: `http://127.0.0.1:${port}`,
    TERMFLEET_BOT_TURN_ID: issuingTurnId, TERMFLEET_BOT_GENERATION_ID: generationId,
    TERMFLEET_REQUIREMENTS_ADVISORY: path.join(folder, '.requirements-write-advisory.json') };
  for (const key of ['CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'TERMFLEET_PANE_ID']) delete cliEnv[key];
  const command = async (args, input = '') => {
    const run = spawn(process.execPath, ['--import', callerLoader, '--import', guard, path.join(sourceRoot, 'scripts/termfleet-asks.mjs'), ...args], { env: cliEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; run.stdout.on('data', b => { stdout += b; }); run.stderr.on('data', b => { stderr += b; });
    run.stdin.end(input); const code = await new Promise(resolve => run.once('exit', resolve));
    return { code, stdout, stderr };
  };
  const marked = await command(['answered', cliItem.id, 'The controlled answer was delivered.']);
  assert.equal(marked.code, 0, JSON.stringify(marked));
  assert.equal(loadLedger({ dir }).items.get(cliItem.id).status, 'answered');
  const shown = await command(['show', cliItem.id]);
  assert.equal(shown.code, 0, JSON.stringify(shown)); assert.match(shown.stdout, /answered/);
  const stopped = await command(['--hook'], JSON.stringify({ hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'The controlled answer was delivered.' }));
  assert.equal(stopped.code, 0, JSON.stringify(stopped));
  assert.doesNotMatch(stopped.stdout, /not yet accounted|unhandled|requests.*remain/i);
  fs.writeFileSync(botFile, JSON.stringify({ ...bot, inflight: { ...bot.inflight, issuingTurnId: '33333333-3333-4333-8333-333333333333' } }));
  assert.equal((await send({ args: ['partial', own.id, 'Stale turn must not write.', '--open', 'Unfinished fixture work'] })).status, 403);
  assert.equal(loadLedger({ dir }).items.get(own.id).status, 'answered');
});

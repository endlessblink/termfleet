// Deliberately uninvoked by imports, CLI entry points, or environment flags.
// A reviewed caller must explicitly run the two-attempt native CLI pilot.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openModelBudget, MAX_MODEL_ATTEMPTS } from './bot-model-budget.mjs';
import { createModelGateway, createModelGatewayForTest } from './bot-model-gateway.mjs';
import { AUTHENTICATED_MODEL_RESULT, ModelBoundaryRefusal, modelAuthenticatedPilotBoundarySpec, modelAuthenticatedPilotBoundarySpecForTest } from './bot-model-boundary.mjs';

export const AUTHENTICATED_CAMPAIGN_SCOPE = 'private-bot-reliability-01a2339e-17e0-7040-b908-c4d4766005e2';
export const AUTHENTICATED_CAMPAIGN_DIRECTORY = path.join(os.userInfo().homedir, '.local/share/termfleet/bot-reliability/01a2339e-17e0-7040-b908-c4d4766005e2');
export const AUTHENTICATED_PILOT_ATTEMPTS = 2;
const CLI_ERROR_CATEGORIES = ['auth', 'model_unavailable', 'rate_limit', 'transport', 'policy', 'unknown'];

function safeCliErrors(value = {}) {
  return Object.fromEntries(CLI_ERROR_CATEGORIES.map(category => [category,
    Number.isSafeInteger(value?.[category]) && value[category] >= 0 ? value[category] : 0]));
}

const CLI_EVENT_TYPES = ['thread.started', 'turn.started', 'turn.completed', 'turn.failed', 'item.started', 'item.updated', 'item.completed', 'error', 'other'];
const CLI_ITEM_TYPES = ['agent_message', 'reasoning', 'command_execution', 'file_change', 'mcp_tool_call', 'collab_tool_call', 'web_search', 'todo_list', 'error', 'other'];
const counts = keys => Object.fromEntries(keys.map(key => [key, 0]));
function safeCliLifecycle(value = {}) {
  const shape = { events: counts(CLI_EVENT_TYPES), itemsStarted: counts(CLI_ITEM_TYPES), itemsCompleted: counts(CLI_ITEM_TYPES),
    commands: counts(['started', 'completed', 'failed', 'declined', 'exit_zero', 'exit_nonzero', 'exit_missing']),
    toolErrors: counts(['unknown_tool', 'invalid_arguments', 'policy_refused', 'execution_failed']),
    messages: counts(['empty', 'nonempty', 'expected_marker']), warnings: counts(['fallback_model_metadata', 'code_mode_unavailable']), parsing: counts(['invalid_json']) };
  for (const [group, fields] of Object.entries(shape)) for (const key of Object.keys(fields)) {
    const count = value?.[group]?.[key]; fields[key] = Number.isSafeInteger(count) && count >= 0 ? count : 0;
  }
  return shape;
}

function recordCliLifecycle(lifecycle, event) {
  lifecycle.events[CLI_EVENT_TYPES.includes(event.type) ? event.type : 'other']++;
  const item = event.item;
  if (item && ['item.started', 'item.completed'].includes(event.type)) {
    lifecycle[event.type === 'item.started' ? 'itemsStarted' : 'itemsCompleted'][CLI_ITEM_TYPES.includes(item.type) ? item.type : 'other']++;
    if (item.type === 'command_execution') {
      if (event.type === 'item.started') lifecycle.commands.started++;
      else {
        if (['completed', 'failed', 'declined'].includes(item.status)) lifecycle.commands[item.status]++;
        lifecycle.commands[Number.isInteger(item.exit_code) ? item.exit_code === 0 ? 'exit_zero' : 'exit_nonzero' : 'exit_missing']++;
      }
    }
    if (item.type === 'agent_message' && event.type === 'item.completed') {
      lifecycle.messages[typeof item.text === 'string' && item.text.trim() ? 'nonempty' : 'empty']++;
      if (typeof item.text === 'string' && item.text.trim() === AUTHENTICATED_MODEL_RESULT) lifecycle.messages.expected_marker++;
    }
  }
  const message = event.type === 'error' ? event.message : event.type === 'turn.failed' ? event.error?.message
    : event.type === 'item.completed' && item?.type === 'error' ? item.message : null;
  if (typeof message !== 'string') return;
  const text = message.slice(0, 8192).toLowerCase();
  if (/code.?mode/.test(text) && /host|runtime/.test(text) && /not found|unavailable|failed|missing|not configured/.test(text)) lifecycle.warnings.code_mode_unavailable++;
  else if (/model metadata.*not found|fallback model metadata|defaulting to fallback metadata/.test(text)) lifecycle.warnings.fallback_model_metadata++;
  else if (/unknown tool|unrecognized tool|tool.{0,60}(?:not found|not available|does not exist)/.test(text)) lifecycle.toolErrors.unknown_tool++;
  else if (/(?:tool|function).{0,60}(?:invalid|argument|parse)|invalid.{0,30}(?:argument|tool call)|failed to parse.{0,30}(?:argument|tool)/.test(text)) lifecycle.toolErrors.invalid_arguments++;
  else if (/sandbox|permission denied|approval.{0,30}(?:denied|refused)|policy.{0,30}(?:denied|refused)/.test(text)) lifecycle.toolErrors.policy_refused++;
  else if (/(?:tool|command|execution).{0,30}failed|failed to (?:execute|spawn)/.test(text)) lifecycle.toolErrors.execution_failed++;
}

function cliErrorCategory(event) {
  const error = event.type === 'error' ? event : event.type === 'turn.failed' ? event.error
    : event.type === 'item.completed' && event.item?.type === 'error' ? event.item : null;
  if (!error) return null;
  // Text exists only during this classification. Neither it nor an arbitrary
  // provider error code becomes a receipt field or a log entry.
  const text = [error.message, error.code, error.type, error.status, error.status_code]
    .filter(value => typeof value === 'string' || typeof value === 'number')
    .map(value => String(value).slice(0, 8192)).join(' ').toLowerCase();
  if (/\b429\b|rate[ _-]?limit|quota|too many requests/.test(text)) return 'rate_limit';
  if (/\b401\b|authentication|unauthorized|invalid[ _-](?:api[ _-])?key|(?:expired|invalid)[ _-]token|token[ _-](?:expired|invalid)/.test(text)) return 'auth';
  if (/model_not_found|model.{0,100}(?:does not exist|not available|unavailable|not supported)|unsupported.{0,30}model/.test(text)) return 'model_unavailable';
  if (/\b(?:502|503|504)\b|timeout|timed out|connection|network|transport|tls|ssl|stream disconnected|error sending request/.test(text)) return 'transport';
  if (/\b403\b|forbidden|permission|sandbox|denied|policy/.test(text)) return 'policy';
  return 'unknown';
}

class PilotRefusal extends Error {
  constructor(status) { super(status); this.status = status; }
}

function privateDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700
    || fs.realpathSync(directory) !== directory) throw new PilotRefusal('campaign_directory_refused');
}

function privateFile(filename, minSize = 1) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600
    || stat.size < minSize || fs.realpathSync(filename) !== filename) throw new PilotRefusal('campaign_file_refused');
}

function ledgerIdentity(filename) {
  const stat = fs.lstatSync(filename, { bigint: true });
  if (stat.birthtimeNs <= 0n) throw new PilotRefusal('campaign_ledger_identity_unavailable');
  return { device: String(stat.dev), inode: String(stat.ino), created: String(stat.birthtimeNs) };
}

function persistMarker(marker, identity, initialize) {
  const flags = fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW
    | (initialize ? fs.constants.O_CREAT | fs.constants.O_EXCL : 0);
  const fd = fs.openSync(marker, flags, 0o600);
  try { fs.ftruncateSync(fd, 0); fs.writeFileSync(fd, JSON.stringify(identity)); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  if (initialize) {
    const directoryFd = fs.openSync(path.dirname(marker), 'r');
    try { fs.fsyncSync(directoryFd); } finally { fs.closeSync(directoryFd); }
  }
}

function openCampaign(directory, scope) {
  privateDirectory(directory);
  const marker = path.join(directory, 'campaign.json'), ledgerPath = path.join(directory, 'model-budget.sqlite');
  const identity = { version: 2, scope, limit: MAX_MODEL_ATTEMPTS, ledger: null };
  let previousIdentity = null;
  if (fs.existsSync(marker)) {
    privateFile(marker);
    if (fs.statSync(marker).size > 1024) throw new PilotRefusal('campaign_identity_refused');
    const saved = JSON.parse(fs.readFileSync(marker, 'utf8'));
    if (saved.version !== identity.version || saved.scope !== scope || saved.limit !== identity.limit
      || Object.keys(saved).sort().join(',') !== 'ledger,limit,scope,version') throw new PilotRefusal('campaign_identity_refused');
    if (!saved.ledger) throw new PilotRefusal('campaign_initialization_incomplete');
    previousIdentity = saved.ledger;
    if (!fs.existsSync(ledgerPath)) throw new PilotRefusal('campaign_ledger_missing');
    privateFile(ledgerPath);
    if (JSON.stringify(ledgerIdentity(ledgerPath)) !== JSON.stringify(previousIdentity)) throw new PilotRefusal('campaign_ledger_replaced');
    // Do not let openModelBudget recreate a deleted row/table in an old ledger.
    const existing = new DatabaseSync(ledgerPath, { readOnly: true });
    try {
      const row = existing.prepare('SELECT scope,cap,used FROM model_budget WHERE id=1').get();
      if (row?.scope !== scope || row.cap !== MAX_MODEL_ATTEMPTS || !Number.isSafeInteger(row.used)
        || row.used < 0 || row.used > row.cap) throw new PilotRefusal('campaign_ledger_refused');
    } finally { existing.close(); }
  } else {
    if (fs.existsSync(ledgerPath)) throw new PilotRefusal('unregistered_campaign_ledger');
    persistMarker(marker, identity, true);
  }
  const budget = openModelBudget({ ledgerPath, scope, limit: MAX_MODEL_ATTEMPTS });
  try {
    privateFile(ledgerPath);
    const currentIdentity = ledgerIdentity(ledgerPath);
    if (previousIdentity && JSON.stringify(currentIdentity) !== JSON.stringify(previousIdentity)) throw new PilotRefusal('campaign_ledger_replaced');
    if (!previousIdentity) persistMarker(marker, { ...identity, ledger: currentIdentity }, false);
    return budget;
  }
  catch (error) { budget.close(); throw error; }
}

/** Shared durable campaign; accepts no path, scope, cap or initialization override. */
export function openAuthenticatedModelCampaign(...args) {
  if (args.length) throw new PilotRefusal('campaign_options_refused');
  return openCampaign(AUTHENTICATED_CAMPAIGN_DIRECTORY, AUTHENTICATED_CAMPAIGN_SCOPE);
}

async function runPilotProcess(spec) {
  let child;
  try { child = spawn(spec.command, spec.args, spec.options); spec.dispose?.(); }
  catch (error) { child?.kill('SIGKILL'); spec.dispose?.(); throw error; }
  let pending = '', bytes = 0, finalMatched = false, toolCompleted = false, stopReason = null;
  const cliErrors = safeCliErrors();
  const cliLifecycle = safeCliLifecycle();
  const parseLine = line => {
    let event; try { event = JSON.parse(line); } catch { cliLifecycle.parsing.invalid_json++; return; }
    if (!event || typeof event !== 'object') return;
    recordCliLifecycle(cliLifecycle, event);
    const category = cliErrorCategory(event);
    if (category) cliErrors[category]++;
    const item = event.type === 'item.completed' ? event.item : null;
    if (item?.type === 'command_execution' && item.status === 'completed' && item.exit_code === 0) toolCompleted = true;
    if (item?.type === 'agent_message') finalMatched = typeof item.text === 'string' && item.text.trim() === AUTHENTICATED_MODEL_RESULT;
  };
  const stop = reason => { stopReason ??= reason; child.kill('SIGKILL'); };
  const timer = setTimeout(() => stop('pilot_timed_out'), 120_000);
  child.stdout.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > 1024 * 1024) { stop('pilot_output_refused'); return; }
    pending += chunk.toString('utf8');
    if (pending.length > 64 * 1024) { stop('pilot_output_refused'); return; }
    let newline;
    while ((newline = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, newline); pending = pending.slice(newline + 1);
      parseLine(line);
    }
  });
  // Never retain stderr, model text, request bodies, or authorization headers.
  child.stderr.resume();
  try {
    const [code, signal] = await once(child, 'close');
    if (!stopReason && pending) parseLine(pending);
    return { code, signal, finalMatched, toolCompleted, stopReason, cliErrors, cliLifecycle };
  }
  finally { clearTimeout(timer); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }
}

function proofMatches(workspace) {
  let fd;
  try {
    // A tool-controlled symlink must never turn the host read-back into a secret read.
    fd = fs.openSync(path.join(workspace, 'tool-proof.txt'), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || stat.size > 128) return false;
    const value = Buffer.alloc(128), size = fs.readSync(fd, value, 0, value.length, 0);
    return value.subarray(0, size).toString('utf8').trim() === AUTHENTICATED_MODEL_RESULT;
  } catch { return false; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

async function closeGateway(server) {
  if (!server) return;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

function pilotOptions(options) {
  if (!options || Object.keys(options).some(key => !['model', 'effort'].includes(key))) throw new PilotRefusal('pilot_options_refused');
  return { ...options };
}

async function runPilot(dependencies, suppliedOptions = {}) {
  let budget, gateway, temporaryRoot, spec, before = null, after = null;
  let status = 'pilot_failed', phase = 'options', failure = null;
  const result = { toolCompleted: false, finalMatched: false, proofMatched: false };
  const diagnostics = { gateway: null, cliErrors: safeCliErrors(), cliLifecycle: safeCliLifecycle() };
  try {
    const options = pilotOptions(suppliedOptions);
    phase = 'campaign';
    budget = openCampaign(dependencies.directory, dependencies.scope);
    before = budget.snapshot().used;
    phase = 'workspace';
    temporaryRoot = fs.mkdtempSync('/tmp/tf-authenticated-pilot-');
    const workspace = path.join(temporaryRoot, 'work'); fs.mkdirSync(workspace, { mode: 0o700 });
    const gatewaySocket = path.join(temporaryRoot, 'gateway.sock');
    phase = 'gateway';
    gateway = dependencies.createGateway({ budget, privateScope: dependencies.scope, attemptLimit: AUTHENTICATED_PILOT_ATTEMPTS });
    gateway.listen(gatewaySocket); await once(gateway, 'listening'); fs.chmodSync(gatewaySocket, 0o600);
    phase = 'boundary';
    spec = dependencies.boundary({ workspace, gatewaySocket, privateScope: dependencies.scope, ...options });
    phase = 'process';
    const execution = await dependencies.runProcess(spec, { workspace, gatewaySocket });
    diagnostics.cliErrors = safeCliErrors(execution.cliErrors);
    diagnostics.cliLifecycle = safeCliLifecycle(execution.cliLifecycle);
    result.toolCompleted = execution.toolCompleted === true;
    result.finalMatched = execution.finalMatched === true;
    phase = 'readback'; result.proofMatched = proofMatches(workspace);
    status = ['pilot_timed_out', 'pilot_output_refused'].includes(execution.stopReason) ? execution.stopReason
      : execution.code === 0 && Object.values(result).every(Boolean) ? 'passed' : 'pilot_failed';
    if (status !== 'passed') failure = { phase: 'process', reason: execution.stopReason === 'pilot_timed_out' ? 'timed_out'
      : execution.stopReason === 'pilot_output_refused' ? 'output_limit' : execution.code !== 0 ? 'exit_failed'
        : !result.toolCompleted ? 'tool_completion_missing' : !result.finalMatched ? 'final_result_missing' : 'tool_proof_missing' };
  } catch (error) {
    status = error instanceof PilotRefusal ? error.status : 'pilot_setup_or_execution_failed';
    const reason = error instanceof ModelBoundaryRefusal ? error.reason : error instanceof PilotRefusal ? error.status
      : error instanceof SyntaxError ? 'invalid_data' : ['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EIO'].includes(error?.code) ? error.code : 'operation_failed';
    failure = { phase, reason };
  }
  finally {
    const cleanupFailed = reason => { status = 'pilot_cleanup_failed'; failure = { phase: 'cleanup', reason }; };
    try { spec?.dispose?.(); } catch { cleanupFailed('auth_descriptor_close_failed'); }
    try { await closeGateway(gateway); } catch { cleanupFailed('gateway_close_failed'); }
    if (gateway) diagnostics.gateway = gateway.modelDiagnostics();
    if (budget) {
      try { after = budget.snapshot().used; } catch { cleanupFailed('counter_read_failed'); }
      try { budget.close(); } catch { cleanupFailed('ledger_close_failed'); }
    }
    if (temporaryRoot) {
      try { fs.rmSync(temporaryRoot, { recursive: true, force: true }); } catch { cleanupFailed('workspace_remove_failed'); }
    }
  }
  const receipt = { status, counters: { campaignLimit: MAX_MODEL_ATTEMPTS, usedBefore: before, usedAfter: after,
    pilotLimit: AUTHENTICATED_PILOT_ATTEMPTS }, result, failure, diagnostics, artifact: null };
  try {
    // Failed directory validation never authorizes writing an artifact there.
    if (before === null) return receipt;
    const receipts = path.join(dependencies.directory, 'receipts'); privateDirectory(receipts);
    receipt.artifact = path.join(receipts, `${randomUUID()}.json`);
    fs.writeFileSync(receipt.artifact, JSON.stringify(receipt, null, 2), { flag: 'wx', mode: 0o600 });
  } catch { receipt.status = 'pilot_receipt_failed'; receipt.failure = { phase: 'receipt', reason: 'write_failed' }; receipt.artifact = null; }
  return receipt;
}

/** Fixed campaign, fixed policy, fixed two-attempt pilot; no automatic invocation. */
export function runAuthenticatedModelPilot(options = {}) {
  return runPilot({ directory: AUTHENTICATED_CAMPAIGN_DIRECTORY, scope: AUTHENTICATED_CAMPAIGN_SCOPE,
    createGateway: createModelGateway, boundary: modelAuthenticatedPilotBoundarySpec, runProcess: runPilotProcess }, options);
}

/** Isolated fake-only factory. Neither production path nor upstream is selectable. */
export function createAuthenticatedModelPilotForTest({ directory, upstream, syntheticAuthFile, nativeBinary, runProcess, includeCodeModeHost = false }) {
  if (typeof directory !== 'string' || !directory.startsWith('/tmp/tf-pilot-fixture-') || !path.isAbsolute(directory)
    || fs.realpathSync(directory) !== directory || (runProcess !== undefined && typeof runProcess !== 'function')) throw new Error('A private fake pilot fixture is required');
  const origin = new URL(upstream);
  if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('A fake loopback upstream is required');
  if (typeof includeCodeModeHost !== 'boolean') throw new Error('Synthetic companion artifact requires a boolean');
  const dependencies = { directory, scope: 'private-fake-authenticated-pilot',
    createGateway: options => createModelGatewayForTest({ ...options, upstream }),
    boundary: options => modelAuthenticatedPilotBoundarySpecForTest(options, { syntheticAuthFile, nativeBinary, includeCodeModeHost }),
    runProcess: runProcess ?? runPilotProcess };
  return options => runPilot(dependencies, options);
}

// Invoked by the fixed private lifecycle driver, with redirects already installed
// in its environment. Never imports or observes a live bot store.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Bots, runBrain } from '../../termcontrol/bridge/bots.mjs';
import { brainCommand, brainEnv } from '../../termcontrol/bridge/bot-run.mjs';
import { CodexEngines } from '../../termcontrol/bridge/codex-engine.mjs';
import { moveToRecord, RecordKeeper } from '../../termcontrol/bridge/chat-record.mjs';
import { issueBotCaller, resolveBotCaller } from '../lib/bot-caller.mjs';
import { AUTHENTICATED_MODEL_AUTH_FILE } from '../lib/bot-model-boundary.mjs';
import { AUTHENTICATED_CAMPAIGN_SCOPE } from '../lib/bot-model-authenticated.mjs';
import { createSyntheticLifecycleSpawn, createAuthenticatedLifecycleSpawn, LIFECYCLE_MODEL, LIFECYCLE_EFFORT,
  LIFECYCLE_REQUEST, LIFECYCLE_RESULT, LIFECYCLE_EXECUTABLE } from '../lib/bot-model-lifecycle.mjs';

const [root, mode] = process.argv.slice(2);
if (!root?.startsWith('/tmp/tf-bot-lifecycle-') || fs.realpathSync(root) !== root || !['run', 'readback'].includes(mode)) throw Error('private_fixture_required');
const config = JSON.parse(fs.readFileSync(path.join(root, 'worker.json'), 'utf8'));
const authenticated = config.kind === 'authenticated';
if (config.scenario !== undefined && !['normal', 'lost-start-ack'].includes(config.scenario)) throw Error('private_fixture_required');
if (config.workspace !== path.join(root, 'workspace') || config.gatewaySocket !== path.join(root, 'gateway.sock')
  || (authenticated ? config.privateScope !== AUTHENTICATED_CAMPAIGN_SCOPE
    || config.authHome !== path.dirname(path.dirname(AUTHENTICATED_MODEL_AUTH_FILE)) || config.syntheticAuthFile !== undefined
    : config.privateScope !== 'private-bot-lifecycle-fixture' || !config.authHome?.startsWith('/tmp/tf-model-auth-')
      || config.syntheticAuthFile !== path.join(config.authHome, '.codex', 'auth.json'))) throw Error('private_fixture_required');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const privateOwnerWords = path.join(root, 'owner-words');
const callerOptions = { base: path.join(root, 'callers'), ownerWordsBase: privateOwnerWords };
let expectedArgs = null;
const adapter = authenticated ? createAuthenticatedLifecycleSpawn({ workspace: config.workspace, gatewaySocket: config.gatewaySocket,
  expectedArgs: () => expectedArgs, scenario: config.scenario }) : createSyntheticLifecycleSpawn({ ...config, expectedArgs: () => expectedArgs });
const engines = new CodexEngines({ spawnImpl: adapter.spawnImpl, startMs: 10000, turnStartMs: 10000 });
const keeper = new RecordKeeper({ retryMs: 50 });
const evidence = { accepted: false, ownerClaimPreserved: false, callerIssued: 0, hostCallerBound: 0,
  callerRevoked: 0, originalPromptUsed: false, dispatches: 0, canonical: null, policy: adapter.diagnostics,
  toolEvents: { started: 0, completed: 0, completedBeforeStart: 0, startedAfterCompleted: 0, pendingAtReturn: 0 } };
let phase = 'setup';
const capabilities = [];
const bins = { codex: LIFECYCLE_EXECUTABLE };
const bots = new Bots({ dir: path.join(root, 'bots'), bins, fill: () => null,
  checks: { home: config.authHome, socket: config.terminalSocket },
  callerIssuer: input => {
    const capability = issueBotCaller(input, callerOptions);
    evidence.callerIssued++; capabilities.push(capability);
    return { token: capability.token, updateSession: capability.updateSession,
      revoke() { capability.revoke(); evidence.callerRevoked++; } };
  },
  run: (bot, text, options) => {
    if (mode !== 'run') throw Error('restart_must_not_dispatch');
    evidence.dispatches++;
    expectedArgs = ['app-server', ...brainCommand(bot, text, { bins, extras: options.extras }).engine.config];
    const prompt = brainCommand(bot, text, { bins, extras: options.extras }).engine.prompt;
    const expectedDigest = createHash('sha256').update(prompt).digest('hex');
    assert.equal(bot.model, LIFECYCLE_MODEL); assert.equal(bot.effort, LIFECYCLE_EFFORT);
    const current = bots.read(bot.id), claim = current.ownerTaskReturn;
    evidence.ownerClaimPreserved = claim?.state === 'executing' && claim.helperReturn?.state === 'granted'
      && current.inflight?.workflowScope?.kind === 'owner-request-v1';
    const startedTools = new Set(), completedTools = new Set(), pendingTools = new Set();
    return runBrain(bot, text, { ...options, bins, engines, timeoutMs: authenticated ? 180000 : 20000,
      env: { ...process.env, TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' }, onUsage: () => {},
      onEvent(event) {
        if (event.step?.id) {
          evidence.toolEvents.started++;
          if (completedTools.has(event.step.id)) evidence.toolEvents.startedAfterCompleted++;
          startedTools.add(event.step.id); pendingTools.add(event.step.id);
        }
        if (event.outcome?.id) {
          evidence.toolEvents.completed++;
          if (!startedTools.has(event.outcome.id)) evidence.toolEvents.completedBeforeStart++;
          completedTools.add(event.outcome.id); pendingTools.delete(event.outcome.id);
        }
        options.onEvent?.(event);
        if (event.session) {
          const caller = resolveBotCaller({ ...brainEnv(bot, {}), CODEX_THREAD_ID: event.session }, callerOptions);
          assert.equal(caller.botId, bot.id); assert.equal(caller.generationId, bot.generationId);
          assert.equal(caller.issuingTurnId, bots.read(bot.id).inflight.issuingTurnId);
          // This is host-side admission/session binding. The native file tool
          // receives no bridge caller capability through the outer clearenv.
          evidence.hostCallerBound++;
        }
      },
    }).then(result => {
      evidence.originalPromptUsed = adapter.diagnostics.promptDigests.includes(expectedDigest);
      evidence.toolEvents.pendingAtReturn = pendingTools.size;
      return result;
    });
  },
});
bots.ownerWordsBase = privateOwnerWords;
bots.requirementsDir = path.join(root, 'requirements');
bots.recordKeeper = keeper;

function canonical(folder) {
  const record = path.join(folder, 'record');
  if (fs.readdirSync(path.join(record, 'inbox')).some(name => /\.json(?:\.failed)?$/.test(name))) return null;
  const db = new DatabaseSync(path.join(record, 'record.sqlite'), { readOnly: true });
  try {
    if (db.prepare("SELECT count(*) AS n FROM inbox WHERE status <> 'accepted'").get().n) return null;
    const rows = db.prepare("SELECT id,kind,payload FROM entries WHERE kind IN ('owner-message','bot-answer') ORDER BY ordinal").all();
    const owners = rows.filter(row => row.kind === 'owner-message'), replies = rows.filter(row => row.kind === 'bot-answer');
    const state = db.prepare("SELECT s.state FROM states s JOIN entries e ON e.id=s.entry WHERE e.kind='owner-message'").all();
    return { owners: owners.length, replies: replies.length, ownerStates: state.map(row => row.state),
      ownerIds: owners.map(row => row.id), replyIds: replies.map(row => row.id),
      replyMatched: replies.length === 1 && JSON.parse(JSON.parse(replies[0].payload).line).text === LIFECYCLE_RESULT,
      digest: createHash('sha256').update(JSON.stringify(rows)).digest('hex') };
  } finally { db.close(); }
}

try {
  let id;
  if (mode === 'run') {
    const created = bots.create({ name: 'Private lifecycle proof', provider: 'codex', fallback: 'none', cwd: config.workspace });
    assert.equal(created.ok, true); id = created.bot.id;
    // Public model-choice metadata for this explicitly selected fixture model.
    // It does not assert live provider availability.
    fs.mkdirSync(path.join(process.env.TC_CODEX_HOME, '.codex'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(process.env.TC_CODEX_HOME, '.codex', 'models_cache.json'), JSON.stringify({ models: [
      { slug: LIFECYCLE_MODEL, visibility: 'list', display_name: LIFECYCLE_MODEL },
    ] }), { mode: 0o600 });
    assert.equal(bots.update(id, { model: LIFECYCLE_MODEL, effort: LIFECYCLE_EFFORT, notify: false }).ok, true);
    assert.equal(bots.preflight(bots.read(id)).ok, true);
    phase = 'record_migration';
    await moveToRecord(bots.folder(id), { approved: true }); keeper.keep(bots.folder(id));
    fs.writeFileSync(path.join(root, 'bot-id'), id, { mode: 0o600 });
    phase = 'owner_request';
    const accepted = bots.send(id, LIFECYCLE_REQUEST, { owner: true, sendId: 'private-lifecycle-request-01' });
    evidence.accepted = accepted.ok === true;
    assert.equal(evidence.accepted, true);
  } else {
    id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
    keeper.keep(bots.folder(id)); phase = 'restart_readback';
    bots.resumeInterrupted();
  }
  phase = 'completion';
  const until = Date.now() + (authenticated ? 210000 : 24000);
  while (Date.now() < until) {
    if (!bots.running.has(id) && !(bots.queues.get(id) ?? []).length) {
      const result = canonical(bots.folder(id));
      if (result?.replies === 1) { evidence.canonical = result; break; }
    }
    await delay(30);
  }
  assert.ok(evidence.canonical);
  assert.equal(evidence.canonical.replyMatched, true);
  assert.equal(bots.running.has(id), false); assert.equal(Boolean(bots.read(id).inflight), false);
  assert.equal(fs.readdirSync(callerOptions.base).filter(name => name.endsWith('.json')).length, 0);
  evidence.ownerState = bots.read(id).ownerTaskReturn?.state ?? null;
  evidence.sessionBound = typeof bots.read(id).sessions.codex === 'string';
  evidence.sessionId = bots.read(id).sessions.codex;
  evidence.generationId = bots.read(id).generationId;
  evidence.ownerClaimId = bots.read(id).ownerTaskReturn?.claimId ?? null;
  process.stdout.write(`${JSON.stringify({ status: 'passed', evidence })}\n`);
} catch {
  const id = fs.existsSync(path.join(root, 'bot-id')) ? fs.readFileSync(path.join(root, 'bot-id'), 'utf8') : null;
  const current = id ? bots.read(id) : null;
  process.stdout.write(`${JSON.stringify({ status: 'failed', phase, evidence,
    state: { running: id ? bots.running.has(id) : false, blocked: current?.blocked?.code ?? null,
      ownerState: current?.ownerTaskReturn?.state ?? null, queued: id ? (bots.queues.get(id) ?? []).length : 0 } })}\n`);
  process.exitCode = 1;
} finally {
  engines.stopAll(); keeper.close();
  for (const capability of capabilities) capability.revoke();
}

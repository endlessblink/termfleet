// Synthetic fixture process; the real native CLI alone executes provider tools.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Bots, runBrain } from '../../bridge/bots.mjs';
import { brainCommand } from '../../bridge/bot-run.mjs';
import { CodexEngines } from '../../bridge/codex-engine.mjs';
import { observeCodexCompletion } from '../../bridge/helper-completions.mjs';
import { captureMessage, record } from '../../bridge/requirements.mjs';
import { pendingChatQuestions } from '../../bridge/question-state.mjs';
import * as completionObservations from '../../bridge/completion-observation.mjs';
import { fixtureCompletionObservation } from './completion-admission.mjs';
import { issueBotCaller } from '../../../scripts/lib/bot-caller.mjs';
import { createSyntheticLifecycleSpawn, LIFECYCLE_REQUEST, LIFECYCLE_MODEL,
  LIFECYCLE_EFFORT, LIFECYCLE_EXECUTABLE } from '../../../scripts/lib/bot-model-lifecycle.mjs';

const [root] = process.argv.slice(2);
if (!root?.startsWith('/tmp/tf-approval-report-') || fs.realpathSync(root) !== root) throw Error('private_fixture_required');
const config = JSON.parse(fs.readFileSync(path.join(root, 'fixture.json'), 'utf8'));
assert.equal(config.workspace, path.join(root, 'workspace'));
assert.equal(config.gatewaySocket, path.join(root, 'gateway.sock'));
assert.equal(config.privateScope, 'private-approval-report-fixture');
assert.ok(config.authHome.startsWith('/tmp/tf-model-auth-'));
assert.equal(config.syntheticAuthFile, path.join(config.authHome, '.codex', 'auth.json'));
let expectedArgs, dispatches = 0, callerIssuances = 0;
const adapter = createSyntheticLifecycleSpawn({ ...config, expectedArgs: () => expectedArgs });
const engines = new CodexEngines({ spawnImpl: adapter.spawnImpl, startMs: 10000, turnStartMs: 10000 });
const bins = { codex: LIFECYCLE_EXECUTABLE };
const bots = new Bots({ dir: path.join(root, 'bots'), bins, fill: () => null,
  checks: { home: config.authHome, socket: config.terminalSocket },
  completionObservation: (id, event) => {
    const observed = fixtureCompletionObservation(id, event);
    const refs = pendingChatQuestions(bots.strictTaskChat(id));
    observed.executionBlockers.questions = { state: refs.length ? 'blocked' : 'clear', refs };
    return observed;
  },
  callerIssuer: input => { callerIssuances++; return issueBotCaller(input, { base: path.join(root, 'callers'), ownerWordsBase: path.join(root, 'owner-words') }); },
  run: (bot, text, options) => {
    dispatches++;
    const command = brainCommand(bot, text, { bins, extras: options.extras });
    assert.ok(command.engine, 'diagnose the ordinary native report path, not a substituted host callback');
    expectedArgs = ['app-server', ...command.engine.config];
    return runBrain(bot, text, { ...options, bins, engines, timeoutMs: 20000, onUsage: () => {}, env: process.env });
  },
});
// Exclude live inventory, auto-closing and timing heuristics; retain actual
// completion admission, durable queue, preflight, runBrain, native tools and chat.
bots.terminalDigest = () => ''; bots.liveNow = () => null;
bots.returnIfReset = () => {}; bots.freshStartIfFull = () => {};
bots.drain = () => {};
// The production preview reader is explicit; an older version retains the RED dispatch path.
if (completionObservations.createHelperResultPreviewObservation) {
  bots.actionEvidence = { queryActionEvidence: () => [] };
  bots.helperResultPreviewObservation = completionObservations.createHelperResultPreviewObservation({ bots, automatic: { status: () => ({ paused: false }), draining: false } });
}

try {
  fs.mkdirSync(path.join(process.env.TC_CODEX_HOME, '.codex'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(process.env.TC_CODEX_HOME, '.codex', 'models_cache.json'), JSON.stringify({ models: [
    { slug: LIFECYCLE_MODEL, visibility: 'list', display_name: LIFECYCLE_MODEL },
  ] }), { mode: 0o600 });
  const { bot } = bots.create({ name: 'Private approval report', provider: 'codex', fallback: 'none', cwd: config.workspace });
  assert.equal(bots.update(bot.id, { model: LIFECYCLE_MODEL, effort: LIFECYCLE_EFFORT, notify: false }).ok, true);
  const preflight = bots.preflight(bots.read(bot.id)).ok;
  const owner = bots.append(bot.id, { id: 'synthetic-owner-request', role: 'operator', text: LIFECYCLE_REQUEST });
  captureMessage({ project: 'private-approval-report', source: `bot:${bot.id}`, msgId: owner.id, at: 1, text: owner.text }, { dir: bots.reqDir() });
  record([{ e: 'assign', id: 'R-1', at: 2, pane: 'synthetic-helper-pane', delivery: 'synthetic-helper-delivery' }], { dir: bots.reqDir() });
  const question = bots.append(bot.id, { role: 'bot', text: '', question: {
    text: 'May I write approval-dependent.txt now?', options: ['Allow this write', 'Keep waiting'],
  } });
  const originalQuestion = JSON.stringify(question);
  const helper = { paneId: 'synthetic-helper-pane', at: 3, task: 'Finish the existing synthetic task',
    completionEnrollment: { source: 'synthetic-completion-source', cursor: 0 } };
  const pane = { id: helper.paneId, provider: 'codex', sessionId: 'synthetic-helper-session' };
  const produce = () => observeCodexCompletion({ bots, bot: bots.read(bot.id), helper, pane,
    lifecycle: () => ({ source: 'synthetic-completion-source', cursor: 10, endBoundary: 10, activeTurn: null,
      completions: [{ turnId: 'synthetic-helper-turn', cursor: 10, source: 'synthetic-result:helper-turn', result: 'Synthetic helper task finished.' }] }),
    safeToClose: false, closeCheck: () => [], now: Date.now(), snapshot: () => '' });
  produce();
  const event = Object.values(bots.read(bot.id).helperEvents)[0];
  const receiptValid = Boolean(event.sourceReceipt?.eventId && event.sourceReceipt?.turnId === 'synthetic-helper-turn');
  const admittedWithPendingQuestion = pendingChatQuestions(bots.strictTaskChat(bot.id)).includes(question.id)
    && bots.completionWakeVerdict(bot.id, event) === null;
  const questionCoverageBlocked = bots.completionObservation(bot.id, event).executionBlockers.questions.state === 'blocked';
  bots.reconcileHelperEvents(bot.id);
  await Bots.prototype.drain.call(bots, bot.id);
  const chat = bots.strictTaskChat(bot.id), finalEvent = Object.values(bots.read(bot.id).helperEvents)[0];
  const result = { preflight, receiptValid, admittedWithPendingQuestion, questionCoverageBlocked, dispatches, callerIssuances,
    reports: chat.filter(row => row.helperObservation?.eventId === finalEvent.sourceReceipt.eventId && row.text === 'Synthetic helper task finished.').length,
    observationDelivered: finalEvent.reportObservation?.state === 'delivered', waitingEntries: bots.queues.get(bot.id).length,
    eventDelivered: finalEvent.state === 'delivered', questionUnchanged: JSON.stringify(chat.find(row => row.id === question.id)) === originalQuestion,
    questionStillPending: pendingChatQuestions(chat).includes(question.id),
    inventedAnswer: chat.some(row => row.answerTo === question.id || row.role === 'question-resolution' && row.questionId === question.id),
    policyConfirmed: adapter.diagnostics.policyConfirmed, nativeToolCompleted: adapter.diagnostics.toolCompleted,
    nativeTurns: adapter.diagnostics.turns, policyRefused: adapter.diagnostics.refused };
  console.log(JSON.stringify(result));
} finally { engines.stopAll(); }

// D101 self-contained dispatch guard: this file imports only pre-existing modules.
// The runner is inert. This proves model-dispatch exclusion, not native tool confinement;
// approval-report-isolation.test.mjs retains the separate native adversarial evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

async function worker(root) {
  assert.ok(root.startsWith('/tmp/tf-report-dispatch-') && fs.realpathSync(root) === root);
  const { Bots } = await import('../bridge/bots.mjs');
  const { helperEventId } = await import('../bridge/helper-completions.mjs');
  const { pendingChatQuestions } = await import('../bridge/question-state.mjs');
  const completionObservations = await import('../bridge/completion-observation.mjs');
  const { captureMessage, record, loadLedger } = await import('../bridge/requirements.mjs');
  let dispatches = 0, callerIssuances = 0;
  const bots = new Bots({ dir: path.join(root, 'bots'), fill: () => null,
    callerIssuer: () => { callerIssuances++; return null; },
    run: async () => { dispatches++; return { error: 'Inert dispatch boundary reached; no provider or tool executed.' }; },
    completionObservation: (id, event) => {
      const refs = pendingChatQuestions(bots.strictTaskChat(id));
      return { paused: false, draining: false, cancelled: false, activeTurn: null,
        botGeneration: bots.read(id).generationId, ownerMessageId: event.parentIdentity.ownerMessageId,
        identity: event.identity, sourceRevision: 'private-exact-completion-observation', observedAt: Date.now(),
        executionBlockers: { questions: { state: refs.length ? 'blocked' : 'clear', refs },
          denials: { state: 'clear', refs: [] }, deliveries: { state: 'clear', refs: [] } } };
    } });
  bots.reqDir = () => path.join(root, 'requirements');
  bots.drain = () => {};
  bots.terminalDigest = () => ''; bots.liveNow = () => null;
  bots.returnIfReset = () => {}; bots.freshStartIfFull = () => {};
  bots.preflight = () => ({ ok: true });
  bots.continuationObservation = (_id, event) => ({ identity: event.identity, activeTurn: null, automaticAllowed: true });
  // The module exists on the old release; only a candidate with the separate
  // production preview reader can publish a preview. No new module import is needed.
  if (completionObservations.createHelperResultPreviewObservation) {
    bots.actionEvidence = { queryActionEvidence: () => [] };
    bots.helperResultPreviewObservation = completionObservations.createHelperResultPreviewObservation({ bots, automatic: { status: () => ({ paused: false }), draining: false } });
  }
  const { bot } = bots.create({ name: 'Private dispatch guard', provider: 'codex', fallback: 'none', cwd: root });
  const owner = bots.append(bot.id, { id: 'exact-owner-request', role: 'operator', origin: 'owner', text: 'Check the existing synthetic records.' });
  captureMessage({ project: 'private-dispatch-guard', source: `bot:${bot.id}`, msgId: owner.id, at: 1, text: owner.text }, { dir: bots.reqDir() });
  record([{ e: 'assign', id: 'R-1', at: 2, pane: 'exact-helper-pane', delivery: 'exact-assignment-delivery' }], { dir: bots.reqDir() });
  const question = bots.append(bot.id, { id: 'exact-approval-question', role: 'bot', text: '',
    question: { text: 'May I change the synthetic file?', options: ['Allow this change', 'Keep waiting'] } });
  const identity = { botId: bot.id, paneId: 'exact-helper-pane', incarnation: '3', provider: 'codex',
    sessionId: 'exact-helper-session', turnId: 'exact-helper-turn', kind: 'completion' };
  const enrollmentKey = JSON.stringify([identity.paneId, identity.incarnation, identity.provider, identity.sessionId]);
  const resultText = 'The helper found three synthetic records.';
  const enrollment = { source: 'private-completion-source', cursor: 10, lastResult: {
    turnId: identity.turnId, cursor: 10, source: 'private-result-source', result: resultText } };
  const accepted = bots.acceptHelperEvent(bot.id, { identity, text: 'An exact helper completion was recorded.', enrollmentKey, enrollment }, { observationOnly: true });
  const eventId = helperEventId(identity), before = structuredClone(bots.read(bot.id).helperEvents[eventId]);
  assert.equal(accepted.ok, true); assert.equal(accepted.receipt.eventId, eventId);
  assert.equal(before.sourceReceipt.turnId, identity.turnId);
  assert.equal(bots.completionWakeVerdict(bot.id, before), null);
  assert.deepEqual(before.continuation.assignments.map(entry => entry.id), ['R-1']);
  const ledgerBefore = JSON.stringify([...loadLedger({ dir: bots.reqDir() }).items]);
  bots.reconcileHelperEvents(bot.id);
  const immediateReports = bots.strictTaskChat(bot.id).filter(row => row.helperObservation?.eventId === eventId && row.text === resultText).length;
  await Bots.prototype.drain.call(bots, bot.id);
  const after = bots.read(bot.id).helperEvents[eventId], chat = bots.strictTaskChat(bot.id);
  return { dispatches, callerIssuances, immediateReports,
    reports: chat.filter(row => row.helperObservation?.eventId === eventId && row.text === resultText).length,
    previewDelivered: after.reportObservation?.state === 'delivered', eventState: after.state,
    questionUnchanged: JSON.stringify(chat.find(row => row.id === question.id)) === JSON.stringify(question),
    pendingQuestions: pendingChatQuestions(chat),
    inventedAnswer: chat.some(row => row.answerTo === question.id || row.role === 'question-resolution' && row.questionId === question.id),
    parentUnchanged: JSON.stringify(after.parentIdentity) === JSON.stringify(before.parentIdentity),
    continuationUnchanged: JSON.stringify(after.continuation) === JSON.stringify(before.continuation),
    checkUnchanged: JSON.stringify(after.task?.checkReport) === JSON.stringify(before.task?.checkReport),
    ledgerUnchanged: JSON.stringify([...loadLedger({ dir: bots.reqDir() }).items]) === ledgerBefore,
    waiting: bots.queues.get(bot.id).length };
}

if (process.env.TF245_DISPATCH_WORKER === '1') {
  console.log(JSON.stringify(await worker(process.argv[2])));
} else test('dispatch boundary: finished helper preview cannot invoke a model while approval is unanswered', { timeout: 15000 }, async t => {
  const root = fs.mkdtempSync('/tmp/tf-report-dispatch-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = name => { const value = path.join(root, name); fs.mkdirSync(value, { recursive: true, mode: 0o700 }); return value; };
  const env = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: directory('home'),
    XDG_CONFIG_HOME: directory('config'), XDG_CACHE_HOME: directory('cache'), XDG_DATA_HOME: directory('data'),
    TC_CONFIG_DIR: directory('bridge'), TC_BOTS_HOME: directory('workspaces'), TC_CODEX_HOME: directory('context'),
    TERMFLEET_REQ_DIR: directory('requirements'), TERMFLEET_DAEMON_SOCKET: path.join(root, 'unused.sock'),
    TC_PORT: '9', TF245_DISPATCH_WORKER: '1', TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' };
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), root], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', errors = '';
  child.stdout.on('data', chunk => { output += chunk; if (output.length > 16000) child.kill('SIGKILL'); });
  child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-2000); });
  const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
  const [code] = await once(child, 'close'); clearTimeout(timer);
  assert.equal(code, 0, errors);
  const result = JSON.parse(output.trim());
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.dispatches, 0, 'an unanswered approval must exclude helper reporting from model dispatch');
  assert.equal(result.callerIssuances, 0, 'reporting must issue no tool caller capability');
  assert.equal(result.immediateReports, 1, 'the result must be visible before any drain or answer');
  assert.equal(result.reports, 1); assert.equal(result.previewDelivered, true);
  assert.equal(result.eventState, 'observed', 'independent checking remains owed');
  assert.equal(result.questionUnchanged, true); assert.deepEqual(result.pendingQuestions, ['exact-approval-question']);
  assert.equal(result.inventedAnswer, false); assert.equal(result.parentUnchanged, true);
  assert.equal(result.continuationUnchanged, true); assert.equal(result.checkUnchanged, true);
  assert.equal(result.ledgerUnchanged, true); assert.equal(result.waiting, 0);
});

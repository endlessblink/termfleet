import { fixtureCompletionObservation } from './fixtures/completion-admission.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bots, runBrain, handoverText } from '../bridge/bots.mjs';
import { observeCodexCompletion } from '../bridge/helper-completions.mjs';
import { record, captureMessage, loadLedger } from '../bridge/requirements.mjs';

function fixture(t, { dependentQuestion = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-parent-process-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const invocations = path.join(dir, 'invocations.jsonl'), config = path.join(dir, 'fixture.json');
  const bins = {};
  for (const provider of ['codex', 'claude']) {
    bins[provider] = path.join(dir, `fake-${provider}.mjs`);
    fs.copyFileSync(fileURLToPath(new URL('./fixtures/helper-parent-cli.mjs', import.meta.url)), bins[provider]);
    fs.chmodSync(bins[provider], 0o755);
  }
  function open() {
    const bots = new Bots({ completionObservation: fixtureCompletionObservation, dir: path.join(dir, 'bots'), bins, fill: () => null, providerGate: () => {},
      run: (bot, text, options) => runBrain(bot, text, { ...options, onUsage: () => {}, env: { TF_PARENT_FIXTURE: config, TERMFLEET_GENTLE_BRAINS: '0' } }) });
    // Isolate unrelated live inventory/config discovery; keep actual turn, drain,
    // producer, durable outbox, canonical ledger and CLI child process intact.
    bots.preflight = () => ({ ok: true });
    bots.terminalDigest = () => ''; bots.liveNow = () => null;
    bots.returnIfReset = () => {}; bots.freshStartIfFull = () => {};
    bots.drain = () => {}; // hold delivery until explicit test-controlled drain
    return bots;
  }
  const bots = open(), { bot } = bots.create({ name: 'Offline parent', provider: 'claude', cwd: dir });
  const saved = bots.read(bot.id); saved.active = 'codex'; saved.sessions.codex = 'parent-existing-session'; bots.write(saved);
  bots.append(bot.id, { id: 'owner-original', role: 'operator', text: 'Verify the worker artifact against its expected bytes.' });
  captureMessage({ project: 'isolated', source: `bot:${bot.id}`, msgId: 'owner-original', at: 1, text: 'Verify the worker artifact against its expected bytes.' }, { dir: bots.reqDir() });
  record([{ e: 'assign', id: 'R-1', at: 2, pane: 'worker-pane', delivery: 'D-original' }], { dir: bots.reqDir() });
  const artifact = path.join(dir, 'artifact.txt'); fs.writeFileSync(artifact, 'expected checked bytes\n');
  fs.writeFileSync(config, JSON.stringify({ artifact, invocations, dependentQuestion, ledger: bots.reqDir(), source: `bot:${bot.id}`, requirementsModule: new URL('../bridge/requirements.mjs', import.meta.url).href }));
  const helper = { paneId: 'worker-pane', at: 3, task: 'Produce the fixture artifact', completionEnrollment: { source: 'fixture-source', cursor: 0 } };
  const pane = { id: 'worker-pane', provider: 'codex', sessionId: 'worker-session' };
  const produce = instance => observeCodexCompletion({ bots: instance, bot: instance.read(bot.id), helper, pane,
    lifecycle: () => ({ source: 'fixture-source', cursor: 10, endBoundary: 10, activeTurn: null, completions: [{ turnId: 'worker-turn', cursor: 10, source: 'fixture-result:worker-turn', result: 'Artifact produced; parent must verify.' }] }),
    safeToClose: false, closeCheck: () => [], now: Date.now(), snapshot: () => '' });
  const calls = () => fs.existsSync(invocations) ? fs.readFileSync(invocations, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  const drain = async instance => { instance.reconcileHelperEvents(bot.id); await Bots.prototype.drain.call(instance, bot.id); };
  return { bots, bot, artifact, open, produce, calls, drain, item: () => loadLedger({ dir: bots.reqDir() }).items.get('R-1') };
}

test('actual completion producer survives pre-delivery restart and reaches checked parent result once on active Codex', async t => {
  const f = fixture(t); f.produce(f.bots);
  const event = Object.values(f.bots.read(f.bot.id).helperEvents)[0];
  assert.equal(event.state, 'pending');
  assert.deepEqual(event.continuation.assignments, [{ id: 'R-1', assignment: { pane: 'worker-pane', at: 2, delivery: 'D-original' } }]);
  assert.equal(f.calls().length, 0);
  const reopened = f.open(); f.produce(reopened); await f.drain(reopened);
  assert.equal(f.calls().length, 1, JSON.stringify(reopened.read(f.bot.id)));
  assert.equal(f.calls()[0].executable, 'fake-codex.mjs');
  assert.ok(f.calls()[0].args.includes('parent-existing-session'));
  assert.equal(f.calls()[0].sawRequest, true); assert.equal(f.calls()[0].sawExactResult, true);
  assert.equal(f.item().status, 'answered');
  assert.equal(f.item().assigned.at(-1).delivery, 'D-original');
  assert.match(reopened.messages(f.bot.id).findLast(row => row.role === 'bot')?.text || '', /independently read.*exact bytes matched/);
  const delivered = Object.values(reopened.read(f.bot.id).helperEvents)[0];
  assert.equal(delivered.state, 'delivered');
  assert.equal(delivered.continuation.state, 'unknown', 'missing host authority is never invented by successful transport');
  assert.equal(delivered.continuation.attempts, 0);
  const again = f.open(); f.produce(again); await f.drain(again); f.produce(again); await f.drain(again);
  assert.equal(f.calls().length, 1, 'restart/polling cannot replay the completed parent check');
});

test('a fresh parent receives its original unresolved dependent approval without answering or executing it', async t => {
  const f = fixture(t, { dependentQuestion: true });
  // The old conversation is unavailable: freshStartHandover is now the actual
  // authority carrier, rather than assuming a resumed model forgot its history.
  const fresh = f.bots.read(f.bot.id); delete fresh.sessions.codex; f.bots.write(fresh);
  const question = f.bots.append(f.bot.id, { role: 'bot', text: '', question: { text: 'May I read the artifact now?', options: ['Allow reading', 'Keep it unread'] } });
  f.produce(f.bots); await f.drain(f.bots);
  assert.equal(f.calls().length, 0, 'a genuine unresolved approval blocks unrestricted parent execution');
  assert.equal(Object.values(f.bots.read(f.bot.id).helperEvents)[0].state, 'observed');
  assert.equal(f.item().status, 'assigned');
  assert.ok(f.bots.messages(f.bot.id).some(row => row.id === question.id && row.question));
  assert.ok(!f.bots.messages(f.bot.id).some(row => row.role === 'question-resolution' || row.answerTo === question.id));
});

test('a worker success preview cannot produce a checked parent result when the artifact fails verification', async t => {
  const f = fixture(t); fs.writeFileSync(f.artifact, 'wrong bytes\n');
  f.produce(f.bots); await f.drain(f.bots);
  assert.equal(f.calls().length, 1);
  assert.equal(f.item().status, 'assigned');
  assert.ok(!f.bots.messages(f.bot.id).some(row => row.role === 'bot' && /independently read.*exact bytes matched/.test(row.text)));
  const retained = f.bots.read(f.bot.id);
  assert.ok(retained.unresolvedHelperTurns?.length, 'failed verification retains uncertain work without claiming success');
  const reopened = f.open(); f.produce(reopened); await f.drain(reopened);
  assert.equal(f.calls().length, 1, 'unknown failed attempt must not automatically replay after restart');
});

const questionRow = { id: 'original-question', role: 'bot', text: '', question: { text: 'May I read the artifact now?', options: ['Allow reading', 'Keep it unread'], link: 'https://example.test/artifact' } };
for (const [name, later, pending] of [
  ['blank-text structured question', [], true],
  ['unrelated reply matching an option', [{ id: 'unrelated', role: 'operator', text: 'Allow reading' }], true],
  ['cancelled explicit answer', [{ id: 'cancelled', role: 'operator', text: 'Allow reading', answerTo: questionRow.id, deleted: { cancelled: true } }], true],
  ['routed explicit answer', [{ id: 'routed', role: 'operator', text: 'Allow reading', answerTo: questionRow.id, from: 'other-agent' }], true],
  ['later unrelated bot status', [{ id: 'status', role: 'bot', text: 'Another artifact finished.' }], true],
  ['exact explicit answer', [{ id: 'answer', role: 'operator', text: 'Keep it unread', answerTo: questionRow.id }], false],
  ['exact explicit dismissal', [{ id: 'resolution', role: 'question-resolution', questionId: questionRow.id, resolution: 'dismissed' }], false],
  ['foreign resolution', [{ id: 'foreign', role: 'question-resolution', questionId: 'other-question', resolution: 'answered' }], true],
  ['blank explicit answer', [{ id: 'blank', role: 'operator', text: ' ', answerTo: questionRow.id }], true],
]) test(`handover preserves exact unresolved question authority: ${name}`, () => {
  const chat = [questionRow, ...later], before = JSON.stringify(chat);
  const handover = handoverText({}, chat);
  assert.equal(handover.includes('May I read the artifact now?'), pending);
  if (pending) {
    assert.ok(handover.includes('Keep it unread'));
    assert.ok(handover.includes('https://example.test/artifact'));
    assert.ok(handover.includes('original-question'));
  }
  assert.equal(JSON.stringify(chat), before);
});

test('handover retains old and ambiguous questions and ignores embedded presentation resolution', () => {
  const later = Array.from({ length: 15 }, (_, i) => ({ role: 'bot', id: `later-${i}`, text: 'Unrelated status.' }));
  assert.ok(handoverText({}, [{ ...questionRow, questionResolution: { state: 'answered' }, withdrawn: true }, ...later]).includes(questionRow.question.text));
  assert.ok(handoverText({}, [questionRow, { ...questionRow }, { id: 'answer', role: 'operator', text: 'Allow reading', answerTo: questionRow.id }]).includes(questionRow.question.text));
  assert.ok(handoverText({}, [{ id: 'early', role: 'question-resolution', questionId: questionRow.id, resolution: 'dismissed' }, questionRow]).includes(questionRow.question.text));
});

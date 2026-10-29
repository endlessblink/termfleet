import test from 'node:test';
import assert from 'node:assert/strict';
import { captureContinuation, evaluateContinuation, quietDiagnosticReply } from '../bridge/helper-continuation.mjs';

const identity = { botId: 'abcdef123456', paneId: 'terminal-one', incarnation: '100', provider: 'codex', sessionId: 'session-one', turnId: 'turn-one', kind: 'completion' };
const item = (overrides = {}) => ({ id: 'R-1', source: 'bot:abcdef123456', status: 'assigned', assigned: [{ pane: 'terminal-one', at: 100, delivery: 'D-12345678' }], open: [], evidence: [], note: '', ...overrides });
const capture = (items = [item()], owner = 'message-one') => captureContinuation(identity, items, owner);
const evaluate = (items = [item()], extra = {}, captured = capture()) => evaluateContinuation(captured, { identity, items, ownerMessageId: 'message-one', pendingQuestionIds: [], activeTurn: null, ...extra });

test('capture binds the exact completion and assignments without mutating inputs', () => {
  const items = [item()]; const before = structuredClone(items);
  const result = capture(items);
  assert.equal(result.version, 1); assert.match(result.identityKey, /^[a-f0-9]{64}$/);
  assert.equal(result.attempts, 0); assert.equal(result.state, 'pending');
  assert.deepEqual(result.assignments, [{ id: 'R-1', assignment: before[0].assigned[0] }]);
  items[0].assigned[0].delivery = 'changed';
  assert.equal(result.assignments[0].assignment.delivery, 'D-12345678');
});

test('no completion or no same-owner same-pane assignments produces no obligation', () => {
  assert.equal(captureContinuation({ ...identity, kind: 'closeability' }, [item()], null), null);
  for (const items of [[], [item({ source: 'bot:another' })], [item({ assigned: [{ pane: 'elsewhere', at: 100, delivery: 'D-x' }] })]]) assert.equal(capture(items), null);
});

for (const bad of [undefined, NaN, Infinity, 0, -1, '100']) test(`assignment timestamp ${String(bad)} is not trusted`, () => {
  assert.equal(capture([item({ assigned: [{ pane: identity.paneId, at: bad, delivery: 'D-x' }] })]), null);
});

test('duplicate IDs, absent delivery, and excessive input fail closed', () => {
  assert.equal(capture([item(), item()]), null);
  assert.equal(capture([item({ assigned: [{ pane: identity.paneId, at: 100 }] })]), null);
  assert.equal(capture(Array.from({ length: 1025 }, (_, n) => item({ id: `R-${n + 1}` }))), null);
  assert.equal(evaluate([item(), item()]).state, 'unknown');
});

test('unfinished assigned work is owed even with dirty files or no explicit promise', () => {
  assert.equal(evaluate([item({ dirty: true, result: 'in_progress', note: 'No explicit promise' })]).state, 'owed');
});

test('null owner-message sentinel is valid but missing metadata is unknown', () => {
  assert.equal(evaluate([item()], { ownerMessageId: null }, capture([item()], null)).state, 'owed');
  assert.equal(evaluate([item()], { ownerMessageId: undefined }).state, 'unknown');
  assert.equal(evaluate([item()], { pendingQuestionIds: undefined }).state, 'unknown');
  assert.equal(evaluate([item()], { activeTurn: undefined }).state, 'unknown');
});

test('new owner input supersedes instead of resolving the old obligation', () => {
  assert.equal(evaluate([item()], { ownerMessageId: 'message-new' }).state, 'superseded');
});

test('exact identity is mandatory for every completion dimension', () => {
  for (const key of Object.keys(identity)) assert.equal(evaluate([item()], { identity: { ...identity, [key]: `${identity[key]}-other` } }).state, 'unknown', key);
  const forged = capture(); forged.identityKey = 'a'.repeat(64);
  assert.equal(evaluate([item()], {}, forged).state, 'unknown');
});

test('missing items and source changes are unknown; assignment changes are reassigned', () => {
  assert.equal(evaluate([]).state, 'unknown');
  assert.equal(evaluate([item({ source: 'bot:another' })]).state, 'unknown');
  for (const key of ['pane', 'at', 'delivery']) {
    const assignment = { ...item().assigned[0], [key]: key === 'at' ? 101 : 'changed' };
    assert.equal(evaluate([item({ assigned: [assignment] })]).state, 'reassigned');
  }
});

test('a newer turn continues the work without resolving it; actual questions block', () => {
  assert.equal(evaluate([item()], { activeTurn: 'turn-two' }).state, 'continuing');
  assert.equal(evaluate([item()], { pendingQuestionIds: ['question-1'] }).state, 'blocked');
  assert.equal(evaluate([item({ status: 'waiting', note: 'Waiting' })]).state, 'unknown');
  assert.equal(evaluate([item()], { pendingQuestionIds: [null] }).state, 'unknown');
});

test('documented manual wait is not converted into safe work by an absent question card', () => {
  const waiting = item({ status: 'waiting', statusAt: 120, note: 'Exact bridge activation awaits the existing owner approval.', open: ['Activation approval remains pending.'] });
  assert.equal(evaluate([waiting]).state, 'unknown');
  assert.equal(evaluate([waiting], { pendingQuestionIds: ['existing-approval-card'] }).state, 'blocked');
});

test('additional waiting assignments prevent retry regardless of ledger order', () => {
  const extra = item({ id: 'R-2' });
  const waiting = item({ id: 'R-3', status: 'waiting', note: 'Manual approval is pending.' });
  for (const items of [[item(), extra, waiting], [waiting, extra, item()]]) {
    assert.equal(evaluate(items).state, 'unknown');
  }
});

test('additional same-pane assignments require valid status and open metadata in either order', () => {
  for (const invalid of [{ status: 'unsupported' }, { status: undefined }, { open: undefined }, { open: null }, { open: [null] }, { open: ['x'.repeat(16_385)] }, { open: Array(1025).fill('unfinished') }]) {
    const malformed = item({ id: 'R-3', ...invalid });
    const extra = item({ id: 'R-2' });
    for (const items of [[item(), extra, malformed], [malformed, extra, item()]]) {
      assert.equal(evaluate(items).state, 'unknown');
    }
  }
});

for (const status of ['ready', 'done', 'answered']) test(`${status} needs evidence from the current ledger transition`, () => {
  const valid = item({ status, statusAt: 120, note: 'The answer is in the supplied verified result.', evidence: [{ at: 120, what: 'Focused checks passed with the expected result.' }] });
  assert.equal(evaluate([valid]).state, 'resolved');
  assert.equal(evaluate([{ ...valid, evidence: [], note: '' }]).state, 'unknown');
  assert.equal(evaluate([{ ...valid, statusAt: 99 }]).state, 'unknown');
  if (status !== 'answered') assert.equal(evaluate([{ ...valid, evidence: [{ at: 110, what: 'Old checks passed.' }] }]).state, 'unknown');
  assert.equal(evaluate([{ ...valid, open: ['More work remains'], dirty: true }]).state, 'owed');
});

test('answered note is actual current answer evidence, not a reference to an earlier reply', () => {
  assert.equal(evaluate([item({ status: 'answered', statusAt: 120, note: 'The verified limit is nine minutes.', evidence: [] })]).state, 'resolved');
  assert.equal(evaluate([item({ status: 'answered', statusAt: 120, note: 'see above', evidence: [] })]).state, 'unknown');
});

for (const status of ['context', 'dropped']) test(`${status} needs an explicit current reason and no open work`, () => {
  const valid = item({ status, statusAt: 120, note: 'Owner explicitly withdrew this request.' });
  assert.equal(evaluate([valid]).state, 'resolved');
  assert.equal(evaluate([{ ...valid, note: '' }]).state, 'unknown');
  assert.equal(evaluate([{ ...valid, open: ['Remaining part'] }]).state, 'owed');
});

test('another assigned item cannot disappear behind a terminal first item', () => {
  const first = item({ status: 'done', statusAt: 120, evidence: [{ at: 120, what: 'Checks passed with expected result.' }] });
  const second = item({ id: 'R-2' });
  assert.equal(evaluate([first, second], {}, capture([first, second])).state, 'owed');
  assert.equal(evaluate([first, second], {}, capture([first])).state, 'owed');
});

test('terminal status without explicit empty open metadata cannot resolve', () => {
  assert.equal(evaluate([item({ status: 'done', statusAt: 120, evidence: [{ at: 120, what: 'Checks passed.' }], open: undefined })]).state, 'unknown');
});

const diagnostic = { diagnosticOnly: true, ownerChanged: false, hasQuestion: false, hasMedia: false, error: false, stopped: false };
test('only exact empty/protocol/hollow diagnostic replies are quiet', () => {
  for (const text of ['', '  ', 'NOTHING_NEW', 'Nothing new.', 'No change.', 'No changes.']) assert.equal(quietDiagnosticReply({ ...diagnostic, text }), true, text);
  for (const text of ['No changes. Tests failed.', 'NOTHING_NEW but an approval is needed', 'The repair is ready for you to try.', 'No change to the database; the queue is broken.', 'Should I continue?', '[question]Choose[/question]']) assert.equal(quietDiagnosticReply({ ...diagnostic, text }), false, text);
});

test('mixed work, owner input, questions, media, errors, stops and unknown flags preserve replies', () => {
  for (const flags of [{ diagnosticOnly: false }, { ownerChanged: true }, { hasQuestion: true }, { hasMedia: true }, { error: true }, { stopped: true }, { ownerChanged: undefined }]) assert.equal(quietDiagnosticReply({ ...diagnostic, text: 'NOTHING_NEW', ...flags }), false);
  assert.equal(quietDiagnosticReply({ ...diagnostic, text: null }), false);
});

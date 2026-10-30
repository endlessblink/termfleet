import test from 'node:test';
import assert from 'node:assert/strict';
import { createContinuationReviewObserver } from '../bridge/continuation-review-observer.mjs';
import { captureContinuation } from '../bridge/helper-continuation.mjs';
import { prepareContinuationReview } from '../bridge/continuation-review-authority.mjs';

function fixture() {
  const identity = { botId: 'abcdef012345', paneId: 'terminal-helper', incarnation: '100', provider: 'codex', sessionId: 'session', turnId: 'turn', kind: 'completion' };
  const event = { identity, state: 'delivered', enrollmentKey: 'key' };
  const bot = { id: identity.botId, generationId: 'generation', helperEnrollments: { key: { source: 'source', cursor: 100, lastResult: { turnId: 'turn', cursor: 100 } } } };
  const pane = { id: identity.paneId, provider: 'codex', sessionId: 'session', alive: true, turn: 'idle', pendingTools: false };
  const items = [{ id: 'R-1', source: 'bot:abcdef012345', status: 'partial', statusAt: 120, evidence: [], open: ['unfinished private detail'], assigned: [{ pane: pane.id, at: 100, delivery: 'delivery' }] }];
  const chat = [{ role: 'operator', id: 'owner-message', text: 'private owner text' }];
  const automatic = { paused: false, draining: false };
  let lifecycle = { source: 'source', cursor: 100, endBoundary: 100, activeTurn: null, completions: [], more: false };
  let question = null;
  const helpers = [{ paneId: pane.id, at: 100 }];
  const observer = createContinuationReviewObserver({ automatic, bots: { read: () => bot },
    currentPanes: async options => { assert.equal(options.fresh, true); return { daemon: true, panes: [pane] }; },
    readHelpers: () => helpers, readChat: () => chat, loadItems: () => items,
    readLifecycle: () => lifecycle, readQuestion: async () => typeof question === 'function' ? question() : question, now: () => 200 });
  return { identity, event, bot, pane, items, chat, helpers, automatic, observer,
    lifecycle: value => { lifecycle = value; }, question: value => { question = value; } };
}

test('fresh exact observation retains explicit unknown execution blockers without exporting private text', async () => {
  const f = fixture(), observed = await f.observer(f.identity.botId, f.event);
  assert.ok(observed);
  assert.equal(observed.activeTurn, null);
  assert.equal(observed.executionBlockers.denials.state, 'unknown');
  assert.equal(observed.executionBlockers.deliveries.state, 'unknown');
  assert.equal(observed.executionBlockers.questions.state, 'unknown');
  assert.doesNotMatch(observed.reviewText, /private/);
  assert.match(observed.sourceRevision, /^[a-f0-9]{64}$/);
  assert.equal((await f.observer(f.identity.botId, f.event)).sourceRevision, observed.sourceRevision);
  f.items[0].statusAt++;
  assert.notEqual((await f.observer(f.identity.botId, f.event)).sourceRevision, observed.sourceRevision);
});

test('pause, drain, changed session, duplicate creators and incomplete lifecycle refuse observation', async () => {
  for (const change of [f => { f.automatic.paused = true; }, f => { f.automatic.draining = true; },
    f => { f.pane.sessionId = 'changed'; }, f => { f.pane.pendingTools = true; }, f => { f.helpers.push({ ...f.helpers[0] }); },
    f => { f.lifecycle({ unresolved: 'source unavailable' }); },
    f => { f.lifecycle({ source: 'source', cursor: 100, endBoundary: 200, activeTurn: null, more: true }); },
    f => { f.lifecycle({ source: 'replacement', cursor: 100, endBoundary: 100, activeTurn: null }); }]) {
    const f = fixture(); change(f); assert.equal(await f.observer(f.identity.botId, f.event), null);
  }
});

test('observed questions stay blocked and a newer owner message changes the review revision', async () => {
  const f = fixture(), old = await f.observer(f.identity.botId, f.event);
  f.question({ id: 'approval-1', kind: 'permission' });
  const blocked = await f.observer(f.identity.botId, f.event);
  assert.equal(blocked.executionBlockers.questions.state, 'blocked');
  assert.deepEqual(blocked.executionBlockers.questions.refs, ['approval-1']);
  assert.notEqual(blocked.sourceRevision, old.sourceRevision);
  f.chat.push({ role: 'operator', id: 'new-owner-message' });
  assert.notEqual((await f.observer(f.identity.botId, f.event)).sourceRevision, blocked.sourceRevision);
});

test('the real review validator accepts explicit uncertainty and blocked questions without granting execution', async () => {
  const f = fixture();
  f.event.continuation = captureContinuation(f.identity, f.items, 'owner-message');
  const unknown = prepareContinuationReview(f.event, await f.observer(f.identity.botId, f.event), { now: 200 });
  assert.match(unknown.prompt, /coverage is unavailable/);
  assert.doesNotMatch(unknown.prompt, /private owner|unfinished private/);
  f.question({ id: 'question' });
  assert.match(prepareContinuationReview(f.event, await f.observer(f.identity.botId, f.event), { now: 200 }).prompt, /current terminal question/);
});

test('owner change, new lifecycle bytes or pause during awaited question discovery refuse the snapshot', async () => {
  for (const change of [f => f.chat.push({ role: 'operator', id: 'new-owner' }),
    f => f.lifecycle({ source: 'source', cursor: 101, endBoundary: 101, activeTurn: null, completions: [] }),
    f => { f.automatic.paused = true; }]) {
    const f = fixture(); let once = false;
    f.question(() => { if (!once) { once = true; change(f); } return null; });
    assert.equal(await f.observer(f.identity.botId, f.event), null);
  }
});

test('unrelated conversation cannot retire an original bot question', async () => {
  const f = fixture();
  f.chat.push({ role: 'bot', id: 'question-original', question: { text: 'Private question', options: ['Yes'] },
    withdrawn: true, repeated: true, questionResolution: { state: 'answered', source: 'owner' } },
  { role: 'operator', id: 'unrelated-owner', text: 'Another task' },
  { role: 'bot', id: 'unrelated-bot', text: 'Done' });
  const observed = await f.observer(f.identity.botId, f.event);
  assert.equal(observed.executionBlockers.questions.state, 'blocked');
  assert.deepEqual(observed.executionBlockers.questions.refs, ['question-original']);
  assert.doesNotMatch(JSON.stringify(observed.executionBlockers), /Private question/);
});

test('explicit owner resolution removes only its exact question and never certifies complete coverage', async () => {
  for (const resolution of [
    { role: 'question-resolution', id: 'resolution', questionId: 'question-one', resolution: 'dismissed' },
    { role: 'operator', id: 'answer', answerTo: 'question-one', text: 'Yes' },
  ]) {
    const f = fixture();
    f.chat.push(...['question-one', 'question-two'].map(id => ({ role: 'bot', id, question: { text: 'Private', options: ['Yes'] } })), resolution);
    assert.deepEqual((await f.observer(f.identity.botId, f.event)).executionBlockers.questions.refs, ['question-two']);
    f.chat.push({ role: 'question-resolution', id: 'resolution-two', questionId: 'question-two', resolution: 'answered' });
    const observed = await f.observer(f.identity.botId, f.event);
    assert.equal(observed.executionBlockers.questions.state, 'unknown');
    assert.equal(observed.executionBlockers.denials.state, 'unknown');
    assert.equal(observed.executionBlockers.deliveries.state, 'unknown');
  }
});

test('durable unsettled terminal asks block despite an empty screen; settled absence remains unknown', async () => {
  const f = fixture();
  const ask = { role: 'terminal-ask', id: 'card-one', askId: 'terminal-question', pane: f.pane.id, promptState: 'unknown' };
  f.chat.push(ask);
  assert.deepEqual((await f.observer(f.identity.botId, f.event)).executionBlockers.questions.refs, ['card-one']);
  ask.settled = true;
  assert.equal((await f.observer(f.identity.botId, f.event)).executionBlockers.questions.state, 'unknown');
  f.chat.pop();
  assert.equal((await f.observer(f.identity.botId, f.event)).executionBlockers.questions.state, 'unknown');
});

test('cancelled, routed, implicit or earlier answers cannot retire a later question', async () => {
  for (const answer of [
    { role: 'operator', id: 'answer', answerTo: 'question', deleted: { cancelled: true } },
    { role: 'operator', id: 'answer', answerTo: 'question', from: 'another-agent' },
    { role: 'operator', id: 'answer', text: 'Yes' },
  ]) {
    const f = fixture();
    f.chat.push({ role: 'question-resolution', id: 'too-early', questionId: 'question', resolution: 'answered' },
      { role: 'bot', id: 'question', question: { text: 'Private', options: ['Yes'] } }, answer);
    assert.deepEqual((await f.observer(f.identity.botId, f.event)).executionBlockers.questions.refs, ['question']);
  }
});

test('malformed or ambiguous question identities refuse observation', async () => {
  for (const rows of [
    [{ role: 'bot', question: { text: 'Private' } }],
    [{ role: 'terminal-ask', askId: 'ask', settled: false }],
    [null],
    [{ role: 'bot', id: 'duplicate', question: {} }, { role: 'bot', id: 'duplicate', question: {} }],
  ]) {
    const f = fixture(); f.chat.push(...rows);
    assert.equal(await f.observer(f.identity.botId, f.event), null);
  }
});

test('fresh durable question changes during awaited screen read invalidate the snapshot', async () => {
  const f = fixture(); let once = false;
  f.question(() => {
    if (!once) { once = true; f.chat.push({ role: 'bot', id: 'new-question', question: { text: 'Private' } }); }
    return null;
  });
  assert.equal(await f.observer(f.identity.botId, f.event), null);
});

test('screen and durable positive blockers combine without granting denied-tool coverage', async () => {
  const f = fixture();
  f.chat.push({ role: 'bot', id: 'durable', question: {} },
    { role: 'terminal-ask', id: 'terminal-card', settled: false },
    { role: 'event', id: 'task-complete', text: 'task_complete' });
  f.question({ id: 'screen-approval' });
  const observed = await f.observer(f.identity.botId, f.event);
  assert.deepEqual(observed.executionBlockers.questions.refs, ['durable', 'terminal-card', 'screen-approval']);
  assert.equal(observed.executionBlockers.denials.state, 'unknown');
  assert.equal(observed.executionBlockers.deliveries.state, 'unknown');
});

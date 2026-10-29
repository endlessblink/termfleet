import test from 'node:test';
import assert from 'node:assert/strict';

const module = await import('../bridge/helper-continuation-diagnostics.mjs').catch(error => {
  if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url?.endsWith('/bridge/helper-continuation-diagnostics.mjs')) return {};
  throw error;
});
const summary = 'Automatic continuation is unavailable because current permission and blocking conditions have not been verified.';
const project = input => {
  assert.equal(typeof module.continuationAuthorityDiagnostic, 'function', 'Missing the explicit authority-unverified diagnostic');
  return module.continuationAuthorityDiagnostic(input);
};

test('missing observations explain the authority gap without claiming work is finished', () => {
  assert.deepEqual(project(), { code: 'authority-unverified', summary,
    observation: 'missing', recordedDecision: 'unknown', recordedDisposition: 'unknown' });
});

test('waiting and partial remain declarations, never permissions or proof of a blocker', () => {
  for (const disposition of ['waiting', 'partial']) {
    const result = project({ decision: { state: 'owed', observedAt: 100 }, disposition, now: 101 });
    assert.deepEqual(result, { code: 'authority-unverified', summary,
      observation: 'recorded', recordedDecision: 'owed', recordedDisposition: disposition });
  }
});

test('stale decisions lose their apparent current state at the fixed freshness boundary', () => {
  const decision = { state: 'resolved', observedAt: 100 };
  assert.equal(project({ decision, now: 30_100 }).observation, 'recorded');
  assert.deepEqual(project({ decision, now: 30_101 }), { code: 'authority-unverified', summary,
    observation: 'stale', recordedDecision: 'unknown', recordedDisposition: 'unknown' });
});

test('malformed, future and unavailable observations cannot appear recorded', () => {
  for (const input of [null, [], { now: 100 }, { decision: [], now: 100 },
    { decision: { state: 'owed', observedAt: 101 }, now: 100 },
    { decision: { state: 'approved', observedAt: 99 }, now: 100 },
    { decision: { state: 'owed', observedAt: '99' }, now: 100 },
    { decision: { state: 'owed', observedAt: 99 }, now: NaN },
    { decision: { state: 'owed', observedAt: 99 } }]) {
    const result = project(input);
    assert.equal(result.observation, 'missing');
    assert.equal(result.recordedDecision, 'unknown');
    assert.equal(result.code, 'authority-unverified');
  }
});

test('every recognized decision stays diagnostic-only, including a recorded resolved decision', () => {
  for (const state of ['unknown', 'blocked', 'owed', 'resolved', 'continuing', 'superseded', 'reassigned']) {
    const result = project({ decision: { state, observedAt: 100 }, now: 101 });
    assert.equal(result.recordedDecision, state);
    assert.equal(result.code, 'authority-unverified');
    assert.deepEqual(Object.keys(result).sort(), ['code', 'summary', 'observation', 'recordedDecision', 'recordedDisposition'].sort());
  }
});

test('private transcript, note and instruction-shaped text are excluded and inputs preserved', () => {
  const secret = 'PRIVATE_FIXTURE_WORDS_MUST_NOT_APPEAR';
  const input = { decision: { state: 'unknown', observedAt: 100, reason: secret, transcript: secret },
    disposition: 'partial', note: secret, pendingQuestionIds: [secret], automaticAllowed: true, now: 101 };
  const before = structuredClone(input);
  const result = project(input);
  assert.deepEqual(input, before);
  assert.equal(JSON.stringify(result).includes(secret), false);
  assert.equal(JSON.stringify(project({ ...input, disposition: secret })).includes(secret), false);
  assert.equal(result.code, 'authority-unverified');
});

// S1.7 (manager, 26 Nov): a background turn of the replay plays only a recorded real turn of the same kind. The first gate of the
// reply rule went red because a raised note's real turn was handed to whatever background turn ran next, of any kind, so one saved
// trace started the same helper in a routine turn on live and in a helper-finished turn on head.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as trace from '../scripts/lib/rehearsal-trace.mjs';
const pickWake = (o) => { assert.equal(typeof trace.pickWake, 'function', 'the replay has one rule for which real turn a background turn plays'); return trace.pickWake(o); };

const wakes = [{ kind: 'chained', at: 1000 }, { kind: 'helper-finished', at: 1100 }, { kind: 'routine', at: 1050 }, { kind: 'helper-finished', at: 5000 }];

test('a background turn never plays a recorded turn of another kind, however near in time', () => {
  const used = new Set();
  assert.equal(pickWake({ wakes, used, kind: 'helper-finished', now: 1000 }), wakes[1]);
  assert.equal(pickWake({ wakes, used, kind: 'recovery', now: 1000 }), null, 'no recovery was recorded: nothing is borrowed');
  assert.equal(pickWake({ wakes, used, kind: 'chained', now: 1050 }), wakes[0]);
});

test('a raised note plays exactly the recorded turn it was raised for, once; no other turn takes that one meanwhile', () => {
  const used = new Set([wakes[1]]), raised = new Set([wakes[3]]);
  assert.equal(pickWake({ wakes, used, raised, kind: 'helper-finished', now: 5000 }), null, 'the raised one waits for its own note');
  assert.equal(pickWake({ wakes, used, raised, kind: 'helper-finished', words: 'Rehearsal note. [rehearsal wake 3]', now: 9e9 }), wakes[3]);
  assert.equal(pickWake({ wakes, used, raised, kind: 'helper-finished', words: 'again [rehearsal wake 3]', now: 9e9 }), null, 'never twice');
  assert.equal(pickWake({ wakes, used: new Set(), kind: 'chained', words: '[rehearsal wake 3]', now: 0 }), null, 'a mark of another kind plays nothing');
});

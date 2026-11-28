// The whole suite gates a ship (S1.7): the TF-216 regression lived in a test outside the old fixed list. Known failures are a stored,
// named list that can only shrink.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { suiteResults, judgeSuite } from '../scripts/lib/suite-gate.mjs';

const lines = (rows) => rows.map(([result, file, test]) => JSON.stringify({ file, test, result })).join('\n');
const A = 'termcontrol/test/a.test.mjs', B = 'tests/b.test.mjs';

test('a run is read as one result per test, by file and name; a name that also failed counts as failed', () => {
  const r = suiteResults(lines([['pass', A, 'one'], ['fail', A, 'two'], ['cancelled', B, 'three'], ['pass', A, 'two']]) + '\nnoise that is not a test line');
  assert.deepEqual([...r], [[`${A}::one`, 'pass'], [`${A}::two`, 'fail'], [`${B}::three`, 'cancelled']]);
});

test('only the listed failures may fail; a fluke passes on its one rerun', () => {
  const list = [{ file: A, test: 'two' }];
  assert.equal(judgeSuite(new Map([[`${A}::one`, 'pass'], [`${A}::two`, 'fail']]), list).ok, true);
  const fresh = new Map([[`${A}::one`, 'fail'], [`${A}::two`, 'fail']]);
  assert.deepEqual(judgeSuite(fresh, list).newFailures, [`${A}::one`], 'a new failure stops the ship');
  assert.equal(judgeSuite(fresh, list, { rerun: new Map([[`${A}::one`, 'pass']]) }).ok, true, 'unless it passes on its one rerun');
});

test('the list can only shrink: a listed test that passes must leave it, one that vanished stops, and it may not grow past the live list', () => {
  const list = [{ file: A, test: 'two' }];
  assert.deepEqual(judgeSuite(new Map([[`${A}::two`, 'pass']]), list).passedListed, [`${A}::two`]);
  assert.deepEqual(judgeSuite(new Map(), list).goneListed, [`${A}::two`]);
  assert.deepEqual(judgeSuite(new Map([[`${A}::two`, 'fail']]), list, { liveList: [] }).grown, [`${A}::two`]);
  assert.equal(judgeSuite(new Map([[`${A}::two`, 'fail']]), list, { liveList: list }).ok, true);
});

// TF-234 (manager, 28 Nov: "two unnamed reruns in one run is now too many to keep blind"): a test that failed and then passed on its
// one rerun is named, so it can be recorded on its issue; the gate's receipt keeps the names and the line it prints says them.
test('a test that failed and then passed on its rerun is named, in the verdict and in the gate', () => {
  const list = [{ file: A, test: 'two' }];
  const fresh = new Map([[`${A}::one`, 'fail'], [`${A}::two`, 'fail'], [`${A}::three`, 'pass']]);
  const verdict = judgeSuite(fresh, list, { rerun: new Map([[`${A}::one`, 'pass']]) });
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.passedOnRerun, [`${A}::one`], 'named, not only counted');
  const gate = fs.readFileSync(new URL('../scripts/private-check.mjs', import.meta.url), 'utf8');
  assert.match(gate, /passedOnRerun: verdict\.passedOnRerun/, 'the receipt keeps the names');
  assert.match(gate, /suite\.passedOnRerun\.join/, 'the line the gate prints names them');
});

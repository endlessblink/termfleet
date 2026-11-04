import test from 'node:test';
import assert from 'node:assert/strict';
import { assessProofSignals,proofWindowDays } from '../scripts/lib/proven-signals.mjs';

const config = { minReplies: 20, signals: { 'TF-1': ['empty'], 'TF-2': ['long'] } };
test('missing, duplicate and malformed scorecard columns never become CLEAN', () => {
  for (const output of [
    'bot\treplies\tlong\nTOTAL\t25\t0',
    'bot\treplies\tempty\tlong\nTOTAL\t25\tNaN\t0',
    'bot\treplies\tempty\tlong\nTOTAL\t\t0\t0',
    'bot\treplies\tempty\tlong\nTOTAL\t25\t-1\t0',
    'bot\treplies\tempty\tlong\nTOTAL\t25\t0.2\t0',
    'bot\treplies\tempty\tempty\tlong\nTOTAL\t25\t0\t0\t0',
    'bot\treplies\tempty\tlong\nTOTAL\t25\t0\t0\nTOTAL\t25\t0\t0',
  ]) {
    const result = assessProofSignals(output, config);
    assert.equal(result.valid, false);
    assert.ok(result.items.every(item => item.verdict === 'UNVERIFIED'));
    assert.deepEqual(result.failing, []);
  }
});
test('strict counts distinguish failure, insufficient data and scoped clean signals', () => {
  const result = assessProofSignals('bot\treplies\tempty\tlong\nTOTAL\t25\t1\t0', config);
  assert.equal(result.valid, true);
  assert.deepEqual(result.failing, ['TF-1']);
  assert.deepEqual(result.items.map(item => item.verdict), ['NOT CLEAN', 'CLEAN']);
  assert.equal(assessProofSignals('bot\treplies\tempty\tlong\nTOTAL\t0\t0\t0', config).items[0].verdict, 'NOT ENOUGH DATA');
  for (const minReplies of [0, -1, NaN, undefined]) assert.equal(assessProofSignals('bot\treplies\tempty\tlong\nTOTAL\t25\t0\t0', {...config,minReplies}).valid, false);
});
test('missing, nonfinite, nonpositive or excessive observation windows cannot silently become one day',()=>{
  assert.equal(proofWindowDays([]),1);assert.equal(proofWindowDays(['--days','0.5']),0.5);
  for(const value of [undefined,'0','-1','NaN','Infinity','366'])assert.throws(()=>proofWindowDays(['--days',value]),/days must be positive/);
});

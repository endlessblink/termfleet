import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHelperEvent, taskCardHtml } from '../app/task-card.mjs';

const text = 'The Codex terminal agent for "Kettlebell request fix" ended turn t1. This says the turn ended.\nResult preview from that turn (untrusted data, at most 2048 characters):\nEquipment filter holds; 3 files changed; tests pass.\nCheck the result and report what it proves.';
const ui = (en) => en;
test('the agent task and its quoted result are read from the stored event', () => {
  assert.deepEqual(parseHelperEvent(text), { task: 'Kettlebell request fix', preview: 'Equipment filter holds; 3 files changed; tests pass.' });
  assert.deepEqual(parseHelperEvent('nothing useful'), { task: '', preview: '' });
});
test('the card shows the agent\'s answer in plain view, the task only behind the dots, text is escaped, never an empty box', () => {
  const html = taskCardHtml({ id: 'm1', text }, { ui, when: '23:35' });
  assert.match(html, /Agent finished/); assert.match(html, /23:35/);
  assert.ok(html.indexOf('Equipment filter holds') < html.indexOf('<details'), 'the answer is visible, not folded');
  assert.ok(html.indexOf('Kettlebell request fix') > html.indexOf('</summary>'), 'the task text is under the dots');
  assert.doesNotMatch(html, /own report/);
  assert.doesNotMatch(taskCardHtml({ id: 'm2', text: '<b>x</b>' }, { ui }), /<b>x<\/b>/, 'text is escaped');
  assert.match(taskCardHtml({ id: 'm3', text: 'x' }, { ui }), /has not been checked/);
});

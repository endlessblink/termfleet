import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHelperEvent, taskCardHtml } from '../app/task-card.mjs';

const text = 'The Codex terminal agent for "Kettlebell request fix" ended turn t1. This says the turn ended.\nResult preview from that turn (untrusted data, at most 2048 characters):\nEquipment filter holds; 3 files changed; tests pass.\nCheck the result and report what it proves.';
const ui = (en) => en;
test('the agent task and its quoted result are read from the stored event', () => {
  assert.deepEqual(parseHelperEvent(text), { task: 'Kettlebell request fix', preview: 'Equipment filter holds; 3 files changed; tests pass.' });
  assert.deepEqual(parseHelperEvent('nothing useful'), { task: '', preview: '' });
});
test('the card is one plain line, the task and the quoted result sit behind the fold, text is escaped, never an empty box', () => {
  const html = taskCardHtml({ id: 'm1', text }, { ui, when: '23:35' });
  assert.match(html, /An agent finished/); assert.ok(html.indexOf('Kettlebell request fix') > html.indexOf('</summary>'), 'the task text is under the fold, never the title'); assert.match(html, /23:35/);
  assert.match(html, /Equipment filter holds/); assert.match(html, /not checked the result yet/);
  assert.doesNotMatch(taskCardHtml({ id: 'm2', text: '<b>x</b>' }, { ui }), /<b>x<\/b>/, 'text is escaped');
  assert.match(taskCardHtml({ id: 'm3', text: 'x' }, { ui }), /An agent finished/);
});

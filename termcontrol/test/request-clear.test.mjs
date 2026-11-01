import test from 'node:test';
import assert from 'node:assert/strict';
import { validIds, clearEvents, MAX_IDS } from '../bridge/request-clear.mjs';
import { requestLine } from '../app/work-panel.mjs';

test('only real request ids pass, deduplicated, and never an empty or huge list', () => {
  assert.deepEqual(validIds(['R-1', 'R-1', 'R-22']), ['R-1', 'R-22']);
  assert.equal(validIds(['x', '../etc']), null); assert.equal(validIds([]), null); assert.equal(validIds('R-1'), null);
  assert.equal(validIds(Array.from({ length: MAX_IDS + 1 }, (_, i) => `R-${i + 1}`)), null);
});
test('a clear is Noam\'s own status change to dropped; undo puts it back as new; both carry his owner message', () => {
  const [a] = clearEvents(['R-5'], { ownerMsg: 'tap-1' });
  assert.deepEqual([a.e, a.status, a.by, a.ownerMsg], ['status', 'dropped', 'noam', 'tap-1']);
  const [b] = clearEvents(['R-5'], { ownerMsg: 'tap-2', undo: true });
  assert.deepEqual([b.status, b.by], ['new', 'noam']);
});
test('every request line in the panel has Clear and Ask-the-bot buttons and carries its request ids', () => {
  const html = requestLine({ title: 'בקשה', status: 'בטיפול', bucket: 'open', details: [{ id: 'R-7' }, { id: 'R-8' }] }, () => 'working');
  assert.match(html, /data-ids="R-7,R-8"/); assert.match(html, /data-wp-clear/); assert.match(html, /data-wp-ask/);
});

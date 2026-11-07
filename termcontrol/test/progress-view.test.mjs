import test from 'node:test';
import assert from 'node:assert/strict';

test('S2.64: card and hand-off row share one plain progress description', async () => {
  const { progressView } = await import('../app/work-panel.mjs');
  assert.equal(progressView({ state: 'working', steps: { done: 1, total: 4 } }).label, 'שלב 2 מתוך 4');
  assert.equal(progressView({ state: 'working', steps: null }).label, 'עובד, אין הערכת זמן');
  assert.equal(progressView(null).label, null);
});

// Noam 2026-11-02 (R-21922/23): "remove the open tasks from that list, we are not using them".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('the bot list no longer shows an open-tasks count', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /\$\{b\.openTasks\} open task/);
});

// Noam 2026-11-02 (R-21905): "I dont want the בקשות part - it is completly useless".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { requestsHtml } from '../app/work-panel.mjs';
const tone = () => 'new';
const NOW = Date.now();
const row = (title, bucket, status = 'בטיפול') => ({ title, status, category: 'x', bucket, at: NOW, details: [{ id: 'R-' + title.length }] });
test('open and finished requests are not shown at all; what needs him and what runs are', () => {
  const html = requestsHtml([row('well?', 'open'), row('בוצע', 'history'), row('להפעיל את התיקון', 'owner', 'נדרש מענה')], tone, { now: NOW, processes: [{ name: 'Home storage view', what: '', startedAt: NOW - 5 * 60_000, usualMinutes: 19 }] });
  assert.doesNotMatch(html, /well\?|בוצע|wp-old|data-wp-clearall|data-wp-sort/);
  assert.match(html, /wp-lane need/);
  assert.match(html, /wp-lane running/);
});
test('with nothing waiting and nothing running the panel says so plainly', () => {
  assert.match(requestsHtml([row('well?', 'open')], tone, { now: NOW }), /אין כרגע שום דבר שממתין לך או רץ/);
});
test('the panel title is no longer "requests"', () => {
  assert.doesNotMatch(fs.readFileSync(new URL('../app/work-dashboard.mjs', import.meta.url), 'utf8'), /`בקשות · \$\{rows/);
});

// Noam 2026-11-01 (R-21805/6/12): "every process has a timeline, and it should be communicated to me"; the requests lines "are useless and clutter".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { requestsHtml, processesHtml } from '../app/work-panel.mjs';
import { isPlainPurpose } from '../app/housekeeping.mjs';
const tone = () => 'new';
const NOW = Date.parse('2026-11-02T00:10:00');
const proc = { name: 'Home storage view', what: 'בדיקת הנפח בתיקיות הנסתרות', startedAt: NOW - 9 * 60_000, usualMinutes: 19 };

test('a running process shows what it does, who runs it, how long it has run and the estimate', () => {
  const html = processesHtml([proc], NOW);
  assert.match(html, /בדיקת הנפח בתיקיות הנסתרות/);
  assert.match(html, /סוכן: Home storage view/);
  assert.match(html, /רץ 9 דקות/);
  assert.match(html, /צפי: עוד כ־10 דקות/);
});
test('past the usual time it says it should finish soon, then that it is slower than usual; never a stuck one minute left', () => {
  assert.match(processesHtml([{ ...proc, startedAt: NOW - 19 * 60_000 }], NOW), /אמור להסתיים בקרוב/);
  assert.doesNotMatch(processesHtml([{ ...proc, startedAt: NOW - 18 * 60_000 }], NOW), /עוד כ־0|עוד כ־-/);
  assert.match(processesHtml([{ ...proc, startedAt: NOW - 40 * 60_000 }], NOW), /לוקח יותר מהרגיל/);
  assert.match(processesHtml([{ ...proc, usualMinutes: 0 }], NOW), /אין עדיין נתונים להערכה/);
});
test('the panel order is: needs you, running processes, one folded line of the rest, finished', () => {
  const need = { title: 'להפעיל', status: 'נדרש מענה', category: 'x', bucket: 'owner', at: NOW, details: [{ id: 'R-1' }] };
  const echo = { title: 'well?', status: 'בטיפול', category: 'x', bucket: 'open', at: NOW, details: [{ id: 'R-2' }] };
  const html = requestsHtml([need, echo], tone, { now: NOW, processes: [proc] });
  const at = (m) => html.indexOf(m);
  assert.ok(at('wp-lane need') < at('wp-lane running') && at('wp-lane running') < at('wp-old'));
  assert.equal(processesHtml([], NOW), '');
});
test('the server lists a bot\'s running processes and the panel fetches them', () => {
  assert.match(fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8'), /\/api\/bot-processes/);
  assert.match(fs.readFileSync(new URL('../app/work-dashboard.mjs', import.meta.url), 'utf8'), /\/api\/bot-processes\?bot=/);
});

test('four terminals of one agent are one card with a count, and the raw task prompt is never the headline', () => {
  const html = processesHtml([0, 1, 2, 3].map((n) => ({ ...proc, startedAt: NOW - (3 + n * 5) * 60_000 })), NOW);
  assert.equal((html.match(/class="wp-proc"/g) || []).length, 1);
  assert.match(html, /4 משימות/);
  assert.match(html, /רץ 18 דקות/);
});

test('a process with no readable purpose is unclear and is not listed', () => {
  assert.equal(processesHtml([{ name: 'Home storage view', startedAt: NOW - 9 * 60_000, usualMinutes: 19 }], NOW), '');
  const src = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /if \(!isPlainPurpose\(purpose, agent\)\) return null/);
});

test('only a plain, finished purpose can be a process headline', () => {
  assert.ok(isPlainPurpose('Scan the hidden folders for the biggest space users'));
  assert.ok(isPlainPurpose('בדיקת הנפח בתיקיות הנסתרות'));
  for (const bad of ['Noam asks: eta for thew results of that test? and should we start with a smaller', '[Message from the bot "pc-helper"]', 'should we start with a smaller folder?', 'Scan', '']) assert.equal(isPlainPurpose(bad), false, bad);
});

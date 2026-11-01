// Noam 2026-11-01 (R-21473/74/77): 96 old requests with only his first words were unusable. Approved mockup: recent only with date
// and outcome, old ones folded, one tap to clear all, one tap to let the reviewing agent sort the old ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { requestsHtml } from '../app/work-panel.mjs';

const tone = (s) => ({ 'נדרש מענה': 'waiting', 'בטיפול': 'working' })[s] || 'new';
const NOW = Date.parse('2026-11-01T12:30:00');
const DAY = 864e5;
const row = (title, at, extra = {}) => ({ title, status: 'בטיפול', category: 'x', bucket: 'open', at, details: [{ id: 'R-' + title.length + at, text: title, ...(extra.note ? { note: extra.note } : {}) }], ...extra });

test('open requests are not a list on the panel: they are one folded line with their count', () => {
  const rows = [row('חדש', NOW - 3600e3), ...Array.from({ length: 30 }, (_, i) => row('ישן ' + i, NOW - (5 + i) * DAY))];
  const html = requestsHtml(rows, tone, { now: NOW });
  assert.equal((html.match(/data-work-kind/g) || []).length, 31, 'all rows exist once');
  const outside = html.replace(/<details class="wp-old"[\s\S]*?<\/details>/g, '');
  assert.equal((outside.match(/class="wp-req /g) || []).length, 0, 'no request line outside the fold');
  assert.match(html, /wp-old[\s\S]*31/);
});

test('each request shows when it was asked and what happened to it', () => {
  const html = requestsHtml([row('להכין טיוטות', NOW - 3600e3, { note: 'הועבר לסוכן' })], tone, { now: NOW });
  assert.match(html, /wp-when[^>]*>[^<]*היום/);
  assert.match(html, /wp-out[^>]*>הועבר לסוכן/);
});

test('Clear all and the agent sort sit on top, each carrying exactly the ids it acts on', () => {
  const rows = [row('חדש', NOW - 3600e3), row('ישן', NOW - 9 * DAY)];
  const html = requestsHtml(rows, tone, { now: NOW });
  const all = /data-wp-clearall[^>]*data-ids="([^"]*)"/.exec(html) || /data-ids="([^"]*)"[^>]*data-wp-clearall/.exec(html);
  assert.ok(all && all[1].split(',').length === 2, 'clear all covers both');
  const sort = /data-wp-sort[^>]*data-ids="([^"]*)"/.exec(html) || /data-ids="([^"]*)"[^>]*data-wp-sort/.exec(html);
  assert.ok(sort && sort[1].split(',').length === 1, 'sort covers only the old one');
});

test('nothing old: the sort button is hidden; nothing open: no buttons at all', () => {
  assert.match(requestsHtml([row('חדש', NOW - 3600e3)], tone, { now: NOW }), /data-wp-sort[^>]*hidden/);
  assert.doesNotMatch(requestsHtml([], tone, { now: NOW }), /data-wp-clearall/);
});

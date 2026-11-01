// Noam 2026-11-01 (R-21538): "cant clear or hide this" - cleared requests came back in the Done lane with an English note and buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { requestsHtml } from '../app/work-panel.mjs';
const tone = () => 'new';
const closed = (title, status, note) => ({ title, status: 'תוצאה שנשמרה', bucket: 'history', at: Date.now(), details: [{ id: 'R-1' + title.length, status, note }] });

test('cleared (dropped) requests are not listed at all', () => {
  const html = requestsHtml([closed('נוקה', 'dropped', 'Noam cleared it from the panel')], tone);
  assert.doesNotMatch(html, /נוקה/);
  assert.doesNotMatch(html, /Noam cleared/);
});

test('finished requests fold into one closed line and carry no buttons or English machine notes', () => {
  const html = requestsHtml([closed('בוצע א', 'done', 'Noam cleared it from the panel'), closed('בוצע ב', 'done', '')], tone);
  assert.match(html, /wp-lane done"><details class="wp-old"/);
  assert.match(html, /הושלם[\s\S]*2/);
  assert.doesNotMatch(html, /data-wp-clear|data-wp-ask/);
  assert.doesNotMatch(html, /Noam cleared/);
});

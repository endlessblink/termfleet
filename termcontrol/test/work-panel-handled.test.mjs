// Noam 2026-11-01 (R-21606): "either unclear or unsure why it is here if the bot is already working on it".
import test from 'node:test';
import assert from 'node:assert/strict';
import { requestsHtml } from '../app/work-panel.mjs';
const tone = () => 'new';
const NOW = Date.parse('2026-11-01T16:00:00');
const row = (details, extra = {}) => ({ title: 'נדרש בירור של הבקשה', status: 'נדרש המשך טיפול', category: 'x', bucket: 'open', at: NOW - 3600e3, details, ...extra });

test('a request with no readable title shows his own words instead of the generic line', () => {
  const html = requestsHtml([row([{ id: 'R-1', text: 'I want the fix to be live in production' }])], tone, { now: NOW });
  assert.match(html, /I want the fix to be live in production/);
  assert.doesNotMatch(html, /נדרש בירור של הבקשה/);
});

test('a request already handed to an agent says so in plain words, hides the machine note and the ask-the-bot button', () => {
  const html = requestsHtml([row([{ id: 'R-2', text: 'fix the redirects', note: 'handed to terminal', assigned: true }])], tone, { now: NOW });
  assert.match(html, /אצל סוכן/);
  assert.doesNotMatch(html, /handed to terminal/);
  assert.doesNotMatch(html, /data-wp-ask/);
  assert.match(html, /data-wp-clear/);
});

test('a request nobody has keeps the ask-the-bot button', () => {
  const html = requestsHtml([row([{ id: 'R-3', text: 'fix the redirects' }])], tone, { now: NOW });
  assert.match(html, /data-wp-ask/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { processesHtml } from '../app/work-panel.mjs';

const now = 10_000_000;
const proc = (progress, extra = {}) => ({ name: 'Codex', what: 'Income Zen review', startedAt: now - 120_000, usualMinutes: 8, now: 'Reading', progress, ...extra });

test('S2.64: real steps draw a real bar and say which step', () => {
  const html = processesHtml([proc({ state: 'working', steps: { done: 1, total: 4 }, silentMs: 1000 })], now);
  assert.match(html, /width:25%/);
  assert.match(html, /שלב 2 מתוך 4/);
});
test('S2.64: unknown steps never invent a percent: a moving no-estimate bar', () => {
  const html = processesHtml([proc({ state: 'working', steps: null, silentMs: 1000 })], now);
  assert.match(html, /wp-indet/);
  assert.match(html, /עובד, אין הערכת זמן/);
  assert.doesNotMatch(html, /width:\d+%/);
});
test('S2.64: waiting on Noam and quiet are plain states, not a bar creeping up', () => {
  assert.match(processesHtml([proc({ state: 'waiting-on-noam', steps: null })], now), /ממתין לך/);
  assert.match(processesHtml([proc({ state: 'quiet', steps: null, silentMs: 600_000 })], now), /שקט כבר 10 דקות/);
});

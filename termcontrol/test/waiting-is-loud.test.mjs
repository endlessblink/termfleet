// Noam 2026-11-02 (R-21907..10): a question the bot is blocked on must be loud and must show in the panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dueQuestionNags } from '../bridge/question-nag.mjs';
import { requestsHtml } from '../app/work-panel.mjs';
const M = 60_000;
test('a blocked question is pushed after 3 minutes, then every 10, at most 3 times, and forgotten once answered', () => {
  const seen = new Map(); const q = [{ id: 'q1', text: 'Allow the scanner?', at: 0 }];
  assert.equal(dueQuestionNags(q, seen, 2 * M).length, 0);
  assert.equal(dueQuestionNags(q, seen, 3 * M).length, 1);
  assert.equal(dueQuestionNags(q, seen, 8 * M).length, 0);
  assert.equal(dueQuestionNags(q, seen, 13 * M).length, 1);
  assert.equal(dueQuestionNags(q, seen, 23 * M).length, 1);
  assert.equal(dueQuestionNags(q, seen, 40 * M).length, 0, 'at most three pushes');
  dueQuestionNags([], seen, 41 * M);
  assert.equal(seen.size, 0);
});
test('the panel lists the question first and says the work is stopped until he answers', () => {
  const html = requestsHtml([], () => 'new', { now: Date.now(), needsYou: [{ id: 'q1', text: 'Allow the installed faster scanner to run?', at: Date.now() - 60_000 }] });
  assert.match(html, /wp-lane need/);
  assert.match(html, /Allow the installed faster scanner to run\?/);
  assert.match(html, /העבודה נעצרה עד שתענה/);
});
test('the server sends the pending questions and the sweep pushes them', () => {
  assert.match(fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8'), /needsYou: bots\.pendingQuestionsFor\(botId\)/);
  assert.match(fs.readFileSync(new URL('../bridge/bot-events.mjs', import.meta.url), 'utf8'), /dueQuestionNags\(bots\.pendingQuestionsFor/);
});

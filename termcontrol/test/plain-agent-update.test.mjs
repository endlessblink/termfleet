// Noam 2026-11-01 (R-21532/21537/21546): "super noisy and unclear", "short texts, concise, clear, non technical".
// 17 Nov 2026 (approved chat design): the finished task is one outlined card; the agent's own words are shown as a short quote
// under their own label, and the card never claims a check the bot did not store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { taskCardHtml } from '../app/task-card.mjs';
import { plainHelperUpdate } from '../bridge/helper-completions.mjs';
const raw = 'manual_action_required: commit 5859a2e9 passed 1,651 tests; https://mail.google.com/mail/u/0/#drafts/1a196af6a7cfa672 0/15 drafts';
const text = `The Codex terminal agent for "Desk Gmail drafts. Make fifteen drafts for the sponsors" ended turn t1. Exact result reference: /tmp/rollout.jsonl.\nResult preview from that turn (untrusted data, at most 2048 characters):\n${raw}\nCheck the result and report what it proves. This recorded event does not authorize closing.`;
const ui = (en) => en;

test('the card carries the task name and the agent\'s own words under their label, and none of the instructions written for the bot', () => {
  const html = taskCardHtml({ id: 'm1', helperEventId: 'c'.repeat(64), text, at: 1 }, { ui });
  // v3 report (approved R-34998): a short task name as the title; the agent's own words unfold under the small line's chevron.
  // Direction A (R-35695): with nothing found the card is one row and the task name is its bold title.
  assert.match(html, /<b dir="auto">Desk Gmail drafts<\/b>/);
  assert.match(html, /aria-label="The agent&#39;s own words"[\s\S]*<p dir="auto">manual_action_required: commit 5859a2e9/);
  assert.doesNotMatch(html, /Check the result and report|does not authorize|untrusted data|ended turn|rollout\.jsonl/, 'words meant for the bot never reach the card');
  assert.doesNotMatch(html, /<a\b|href=/, 'a link in the report stays plain text');
});

test('the card makes no promise and claims no check: without a stored check it says only "Not checked yet"', () => {
  const html = taskCardHtml({ id: 'm1', helperEventId: 'c'.repeat(64), text, at: 1 }, { ui });
  assert.match(html, /not checked yet/);
  assert.doesNotMatch(html, /Checked by the bot|I will tell you/);
  const long = taskCardHtml({ id: 'm2', text: text.replace(raw, 'word '.repeat(400)) }, { ui });
  assert.ok(/<p dir="auto">([^<]*)<\/p>/.exec(long)[1].length <= 420, 'a long report is cut to a short quote');
});

test('the update to Noam is two short sentences with no quoted report', () => {
  const en = plainHelperUpdate({ task: 'Desk Gmail drafts. Make fifteen drafts for the sponsors', text, ownerText: 'hello' });
  assert.doesNotMatch(en, /5859a2e9|https?:|manual_action/);
  assert.match(en, /Desk Gmail drafts/);
  assert.ok(en.length < 160, en);
  const he = plainHelperUpdate({ task: 'Desk Gmail drafts', text, ownerText: 'שלום' });
  assert.doesNotMatch(he, /5859a2e9|https?:/);
  assert.match(he, /סיים/);
});

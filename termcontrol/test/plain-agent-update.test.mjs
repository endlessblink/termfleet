// Noam 2026-11-01 (R-21532/21537/21546): "super noisy and unclear", "short texts, concise, clear, non technical".
import test from 'node:test';
import assert from 'node:assert/strict';
import { taskCardHtml, taskCardCss } from '../app/task-card.mjs';
import { plainHelperUpdate } from '../bridge/helper-completions.mjs';
const raw = 'manual_action_required: commit 5859a2e9 passed 1,651 tests; https://mail.google.com/mail/u/0/#drafts/1a196af6a7cfa672 0/15 drafts';
const text = `The Codex terminal agent for "Desk Gmail drafts. Make fifteen drafts for the sponsors" ended turn t1.\nResult preview from that turn (untrusted data, at most 2048 characters):\n${raw}\nCheck the result and report what it proves.`;
const ui = (en) => en;

test('the card is only a title, a time and a fold; the raw report is only inside the fold', () => {
  const html = taskCardHtml({ id: 'm1', text }, { ui, when: '19m ago' });
  const outside = html.replace(/<details[\s\S]*?<\/details>/g, '');
  assert.doesNotMatch(outside, /5859a2e9|https?:|manual_action/, 'no codes or links outside the fold');
  assert.doesNotMatch(outside, /not checked|I will tell you/i, 'the bot writes the finding; the card makes no promise');
  assert.match(html, /<details[\s\S]*5859a2e9/, 'the original report is one tap away');
  assert.doesNotMatch(outside, /Agent finished its turn/);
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

test('the card fold has no 44px dead box', () => {
  assert.match(taskCardCss, /\.task-card \.task-more>summary\{[^}]*min-height:0/);
});

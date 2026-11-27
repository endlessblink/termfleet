// TF-223 / manager R-35010: the report on a finished agent task is a reply-contract field, not free text.
// - The bot ends the turn that handled ONE finished task with:
//   - [found: ..] lines (what it verified itself);
//   - [missing: ..] lines (not done or not verified);
//   - exactly one [next: ..] line.
// - Those lines leave the chat text and are stored on that task.
// - "Checked" is that stored fact: the bot answered about exactly this result.
// - A reply without the lines is a non-fitting reply: the card keeps its title and "not checked yet", and the reply shows as written.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { takeReportBlock, applyTaskReport, taskCardFacts } from '../bridge/task-check.mjs';
import { taskCardHtml } from '../app/task-card.mjs';

test('the report lines leave the reply and are returned; [checked:] still counts as found', () => {
  const reply = 'לגבי: הארוחות.\n\n[found: ברישומים יש 43 ארוחות ב־14 תאריכים.]\n[missing: לא נבדק בחשבון שלך.]\n[missing: לא נמדד זמן התגובה לארוחה חדשה.]\n[next: לצפות בחשבון שלך ולברר את המכסה.]';
  const out = takeReportBlock(reply);
  assert.equal(out.text, 'לגבי: הארוחות.');
  assert.deepEqual(out.report, { found: ['ברישומים יש 43 ארוחות ב־14 תאריכים.'], missing: ['לא נבדק בחשבון שלך.', 'לא נמדד זמן התגובה לארוחה חדשה.'], next: 'לצפות בחשבון שלך ולברר את המכסה.' });
  assert.deepEqual(takeReportBlock('ok\n[checked: the file has 43 rows]').report, { found: ['the file has 43 rows'], missing: [], next: null });
  assert.equal(takeReportBlock('no lines here').report, null, 'a reply without the lines carries no report');
  assert.equal(takeReportBlock('```\n[found: inside code]\n```').report, null, 'code blocks are never touched');
});

test('the report is stored on the one task the turn handled, and its facts carry found, missing, next and the check', () => {
  const events = { e1: { identity: { kind: 'completion', incarnation: 100 }, at: 200 }, e2: { identity: { kind: 'completion' }, at: 300 } };
  const report = { found: ['A'], missing: ['B'], next: 'C' };
  assert.equal(applyTaskReport(events, ['e1', 'e2'], report, 999), 0, 'two tasks in one turn: it cannot say which was checked');
  assert.equal(applyTaskReport(events, ['e1'], report, 999), 1);
  const facts = taskCardFacts(events).e1;
  assert.deepEqual([facts.found, facts.missing, facts.next], [['A'], ['B'], 'C']);
  assert.deepEqual(facts.check, { text: 'A', at: 999 }, 'checked = the stored fact that the bot answered about this result');
});

test('the card draws three marked lines from the stored report: check found, ring missing, arrow next', () => {
  const row = { id: 'e1', role: 'event', at: 1_800_000_180_000, helperEventId: 'a'.repeat(64), text: 'The Codex terminal agent for "Meals not in the history" ended turn.\nResult preview from that turn (untrusted data, at most 2048 characters):\nDone.' };
  const html = taskCardHtml(row, { ui: (en) => en, facts: { finishedAt: row.at, found: ['43 meals on 14 dates are on record.'], missing: ['Not checked in your account.'], next: 'Look in your account.', check: { text: '43 meals on 14 dates are on record.', at: row.at } } });
  assert.match(html, /<li class="found">[\s\S]*43 meals on 14 dates[\s\S]*<li class="missing">[\s\S]*Not checked in your account[\s\S]*<li class="next">[\s\S]*Look in your account/);
  assert.match(html, /<bdi>checked<\/bdi>/);
});

test('the bot is told the contract in its standing rules', () => {
  const rules = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');
  assert.match(rules, /\[found: /);
  assert.match(rules, /\[missing: /);
  assert.match(rules, /\[next: /);
});

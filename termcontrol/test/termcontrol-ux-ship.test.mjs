import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { activityLine } from '../bridge/bot-run.mjs';
import { reportRows, reportHtml } from '../app/report-rows.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

test('T-013..T-016: optimistic send, real activity labels, report hierarchy without footer spam, and compact pills', () => {
  const appHtml = fs.readFileSync(path.join(process.cwd(), 'termcontrol/app/index.html'), 'utf8');
  assert.match(appHtml, /paintPendingNow\(\)/);
  assert.match(appHtml, /#main \.bot-feed \.bot-q-opts:not\(:has\(\.bot-q-thumb\)\)\{display:flex;flex-wrap:wrap;gap:8px/);

  assert.equal(activityLine('Read', { file_path: '/tmp/foo.txt' }), 'Reading foo.txt');
  assert.equal(activityLine('Edit', { file_path: '/tmp/foo.txt' }), 'Editing foo.txt');
  assert.equal(activityLine('Bash', { description: 'Check git status' }), 'Check git status');
  assert.equal(activityLine('mcp__browser__browser_navigate', { url: 'https://app.moneytor.co.il/login' }), 'Opening app.moneytor.co.il');
  assert.match(appHtml, /body\.bot-view main>\.bot-feed\{max-width:640px\}/);
  assert.match(appHtml, /a\.bot-q-link\{flex:0 0 auto;width:auto;min-height:36px;padding:0 13px;border-radius:8px/);

  const multiLineReport = 'על מה: תיקון שרת הבוטים\nשורה 1\nשורה 2\nשורה 3\nבוצע: השרת עודכן\nלא בוצע: בדיקה ידנית\nהבא: לפתוח את הצאט';
  const parsed = reportRows(multiLineReport);
  assert.ok(parsed, '3+ plain lines keep report structure');
  const html = reportHtml(parsed, { esc, inline: esc, link: (u, l) => `<a>${l}</a>` });
  assert.doesNotMatch(html, /לא בוצע/);
  assert.doesNotMatch(html, /הבא/);
});

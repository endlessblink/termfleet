// Direction A (his pick "מאשר כיוון א.", R-35695; docs/design/coach-rows-2026-11-28/rows.html "שורות · כיוון א"), S1.0.
// - A bot reply made of report lines (על מה / בוצע / לא בוצע / לנסות / הבא, About / Next) is a title and rows with a fixed
//   status column: glyph + word + colour. Rows already in the record are drawn this way too (one reader rule, nothing stored changes).
// - A link inside a row: the full address in the data font on its own line, one copy button.
// - A task with nothing found is one bordered row with its state on the far side.
// - An instruction he did not write (origin "routine", or "system" from before the ship) is a framed block headed
//   "תזכורת אוטומטית · לא נכתבה על ידך" with its time and full text; commands and paths are data-font chips. Never his bubble.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportRows, instructionHtml } from '../app/report-rows.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// The 27 Nov 10:00 row exactly as stored (origin "system", before the ship).
const routineText = "Animation reminder for Noam (his request #54). Read-only count: grep -c '^  [{] id: \"' '/media/endlessblink/data/my-projects/ai-development/bots+automation/eat-train-repeat/out/guided-20261010/review.html' . If above 0, tell Noam in one plain sentence how many animations wait for him, with the review link https://claude.ai/artifact/XrTmi2pnuXpDFwayu1jQF9\n . If 0, say nothing.";
const hebrewReport = 'על מה: הארוחות שלא מופיעות בהיסטוריה והמשך הבדיקות.\n\n- בוצע: ראיתי באפליקציה את ארבע הארוחות מ־27 באוקטובר; אין צורך להזין אותן מחדש.\n- בוצע: 218 בדיקות האפליקציה ו־21 בדיקות המכסה עברו.\n- לא בוצע: סיום הבדיקות עם ארוחה חדשה.\nלנסות: לראות את הארוחות הישנות https://api.in-theflow.com/coach/#/today/2026-10-27\nהבא: העוזר ״בירור מכסת ההנפשות״ התחיל להשלים את ההכרעה; כ־7–16 דקות.';
const englishReport = 'About: animations waiting for review.\n\nI couldn’t count them because the specified review file is missing.\n\nNext: locate the original review file before sending a numbered reminder.';

test('one reader rule: the labelled lines become a title and status rows, in the reply\'s own language and order', () => {
  const he = reportRows(hebrewReport);
  assert.equal(he.dir, 'rtl');
  assert.equal(he.title, 'הארוחות שלא מופיעות בהיסטוריה והמשך הבדיקות.');
  assert.deepEqual(he.rows.map((r) => r.kind), ['ok', 'ok', 'fail', 'try', 'next']);
  const en = reportRows(englishReport);
  assert.equal(en.dir, 'ltr');
  assert.deepEqual(en.rows.map((r) => r.kind), ['plain', 'next'], 'an unlabelled line stays, as a plain row; nothing is hidden');
  assert.equal(reportRows('Sure, I will check that now.'), null, 'an ordinary reply is not a report');
  assert.equal(reportRows('About: x\n```\ncode\n```\nNext: y'), null, 'a reply with code keeps the rich text reader');
});

test('the instruction keeps its full text; the command and the path are chips, the link has its own row', () => {
  const html = instructionHtml(routineText, { esc, link: (u, l) => `<a class="msg-link">${l}</a>` });
  const text = html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  for (const w of ['Animation reminder for Noam (his request #54).', 'If 0, say nothing.', 'review.html', 'XrTmi2pnuXpDFwayu1jQF9']) assert.ok(text.includes(w), w);
  assert.match(html, /<span class="chip" dir="ltr">grep -c '\^ {2}\[\{\] id: &quot;'<\/span>/);
  assert.match(html, /<span class="chip" dir="ltr">'\/media\/endlessblink\/[^<]*review\.html'<\/span>/);
  assert.match(html, /<span class="linkrow"><a class="msg-link">https:\/\/claude\.ai\/artifact\/XrTmi2pnuXpDFwayu1jQF9<\/a><\/span>/);
});


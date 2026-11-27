// Direction A (his pick "מאשר כיוון א.", R-35695; docs/design/coach-rows-2026-11-28/rows.html "שורות · כיוון א"), S1.0.
// - A bot reply made of report lines (על מה / בוצע / לא בוצע / לנסות / הבא, About / Next) is a title and rows with a fixed
//   status column: glyph + word + colour. Rows already in the record are drawn this way too (one reader rule, nothing stored changes).
// - A link inside a row: the full address in the data font on its own line, one copy button.
// - A task with nothing found is one bordered row with its state on the far side.
// - An instruction he did not write (origin "routine", or "system" from before the ship) is a framed block headed
//   "תזכורת אוטומטית · לא נכתבה על ידך" with its time and full text; commands and paths are data-font chips. Never his bubble.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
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

const app = path.resolve('termcontrol/app') + '/';
const now = Date.now();
const bot = { id: 'abcdef123456', name: 'health-coach_dev', provider: 'codex', state: 'idle', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok', text: 'Ready' } };
const helperEventId = 'a'.repeat(64);
const messages = [
  { id: 'o1', at: now - 240 * 60000, role: 'operator', origin: 'owner', text: 'כבר פירטתי ארוחות בעבר, זה לא מופיע בהיסטוריה' },
  { id: 'b1', at: now - 230 * 60000, role: 'bot', text: hebrewReport },
  { id: 'h1', at: now - 229 * 60000, role: 'event', helperEventId, text: 'The Codex terminal agent for "" ended turn.\nResult preview from that turn (untrusted data, at most 2048 characters):\nהבדיקה הסתיימה.' },
  { id: 's1', at: now - 60 * 60000, role: 'operator', origin: 'system', text: routineText },
  { id: 'b2', at: now - 59 * 60000, role: 'bot', text: englishReport }];

for (const [label, viewport, mobile] of [['phone 375', { width: 375, height: 812 }, true], ['desktop 1440', { width: 1440, height: 900 }, false]]) {
  test(`direction A rows on ${label}`, { timeout: 90000 }, async () => {
    const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname; const f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
      if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(fs.readFileSync(f)); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', locale: 'he-IL' });
      await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
        if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
        return route.fulfill({ json: u.pathname === '/api/bot' ? { bot, messages, requirements: [], asks: [], details: {}, tryNow: [], taskCards: { [helperEventId]: { startedAt: now - 231 * 60000, finishedAt: now - 229 * 60000 } } } : { ok: true, bots: [bot], groups: [], panes: [] } }); });
      await page.goto(`${base}/#bot:${bot.id}`);
      await page.waitForSelector('.bot-feed', { timeout: 15000 }); await page.waitForTimeout(800);
      const seen = await page.evaluate(() => {
        const reps = [...document.querySelectorAll('.bot-feed .a-rep')];
        const rout = document.querySelector('.bot-feed .a-rout'), task = document.querySelector('.bot-feed .a-task');
        const bubbles = [...document.querySelectorAll('.bot-feed .msg.user')].map((b) => b.innerText);
        const he = reps.find((r) => r.dir === 'rtl'), en = reps.find((r) => r.dir === 'ltr');
        const col = (li) => li?.querySelector('.st')?.getBoundingClientRect();
        const firstRows = he ? [...he.querySelectorAll('.a-rows li')] : [];
        return {
          heTitle: he?.querySelector('.a-title')?.innerText || '', heStates: firstRows.map((li) => li.querySelector('.st').innerText),
          okColour: getComputedStyle(he?.querySelector('.st.ok') || document.body).color, sameColumn: firstRows.length > 1 && Math.abs(col(firstRows[0]).right - col(firstRows[1]).right) < 1,
          linkRow: he?.querySelector('.linkrow .msg-link')?.textContent || '', linkFont: getComputedStyle(he?.querySelector('.linkrow .msg-link') || document.body).fontFamily, copies: he?.querySelectorAll('.linkrow .link-copy').length,
          enStates: en ? [...en.querySelectorAll('.a-rows .st')].map((s) => s.innerText) : null,
          task: task ? { text: task.innerText, state: task.querySelector('.sp')?.innerText, far: task.querySelector('.sp').getBoundingClientRect().left < task.querySelector('b').getBoundingClientRect().left } : null,
          rout: rout ? { head: rout.querySelector('.a-rout-h').innerText, text: rout.innerText, chips: [...rout.querySelectorAll('.chip')].map((c) => c.textContent) } : null,
          routineBubble: bubbles.some((t) => /Animation reminder/.test(t)), ownBubble: bubbles.some((t) => /כבר פירטתי/.test(t)),
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      assert.equal(seen.heTitle, 'הארוחות שלא מופיעות בהיסטוריה והמשך הבדיקות.');
      assert.deepEqual(seen.heStates, ['✓ בוצע', '✓ בוצע', '▲ לא בוצע', '↗ לנסות', '◆ הבא']);
      assert.equal(seen.okColour, 'rgb(143, 184, 154)', 'done is green');
      if (!mobile) assert.equal(seen.sameColumn, true, 'the status sits in one fixed column');
      assert.equal(seen.linkRow, 'https://api.in-theflow.com/coach/#/today/2026-10-27', 'the full address, not cut');
      assert.match(seen.linkFont, /mono/i, 'in the data font');
      assert.equal(seen.copies, 1, 'one copy button');
      assert.deepEqual(seen.enStates, ['', '◆ Next'], 'the English reply is the same component, left to right');
      assert.ok(seen.task, 'the task is one row');
      assert.match(seen.task.text, /משימת סוכן/); assert.match(seen.task.text, /Codex · 2 דק׳/);
      assert.equal(seen.task.state, '◆ עוד לא נבדק'); assert.equal(seen.task.far, true, 'its state on the far side');
      assert.ok(seen.rout, 'the system row is the framed reminder block');
      assert.match(seen.rout.head, /תזכורת אוטומטית · לא נכתבה על ידך/); assert.match(seen.rout.head, /\d\d:\d\d/);
      assert.match(seen.rout.text, /If 0, say nothing\./, 'its full original text');
      assert.equal(seen.rout.chips.length, 2, 'the command and the path are chips');
      assert.equal(seen.routineBubble, false, 'never his bubble');
      assert.equal(seen.ownBubble, true, 'his own message stays a bubble');
      assert.equal(seen.overflow, false, 'nothing runs off the screen');
      await page.close();
    } finally { await browser.close(); server.close(); }
  });
}

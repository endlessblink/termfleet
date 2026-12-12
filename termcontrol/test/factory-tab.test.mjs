// The phone's factory tab (Noam, 12 Dec 2026: "להעביר את מה שקשור למפעל לטאב משלו", design approved the same day).
// It tells him plainly when the factory is not working, and otherwise what waits for him, what runs and what finished.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { factoryModel, runsFromFloor, watchpostQuestions } from '../app/factory/factory-model.mjs';

const now = new Date('2026-12-12T12:00:00');
// The real answers on Noam's computer on 12 Dec 2026: one test card, one Desk run stuck in the queue, nothing pending.
const realCards = { cards: [{ id: 'TEST-1', title: 'בדיקה', options: [{ value: 'approve', label: 'אשר' }], at: '2026-12-08T22:01:00Z', state: 'answered', answer: { value: 'approve', label: 'אשר', at: '2026-12-09T09:57:00Z' } }], pending: 0 };
const realFloor = { schema: 'factory-floor.v1', at: 1797083399668, runs: [{ name: 'desk', task: 'TASK-3', station: 'queued', motion: false, title: 'A message sent in the Desk chat appears once' }], lastChecks: [], motionSource: 'inbox' };
const noDecisions = { decisions: [], pending: 0 };

test('today: the tab says the factory is not working, and why, from the real answers', () => {
  const m = factoryModel({ cards: realCards, floor: realFloor, decisions: noDecisions, now });
  assert.equal(m.idle, true);
  assert.deepEqual(m.state, { kind: 'idle', text: 'עומד' });
  assert.equal(m.waiting.length, 0);
  assert.equal(m.jobs.length, 1, 'the stuck Desk run is shown as queued, not as working');
  assert.equal(m.jobs[0].moving, false);
  assert.equal(m.lastCard, null, 'a test card is not a decision that reached him');
});

test('working: a moving build, a waiting card from each channel, and what finished', () => {
  const floor = { runs: [
    { name: 'desk', task: 'TASK-9', station: 'build', motion: true, title: 'סידור תפריט ההגדרות' },
    { name: 'watchpost', task: 'REQ-2', station: 'inbox', motion: false, title: 'דוח לילה' },
    { name: 'desk', task: 'TASK-8', station: 'published', motion: false, title: 'תיקון כפתור השמירה' },
    { name: 'desk', task: 'TASK-7', station: 'needs-repair', motion: false, title: 'ייצוא' },
    { name: 'desk', station: 'waiting-approval', motion: false, title: 'שאלה' },
    { name: 'x', station: 'something-new', title: 'לא מוכר' },
  ] };
  const cards = { cards: [{ id: 'R1', title: 'לשחרר את התיקון?', text: 'נבנה ועבר בדיקה.', options: [{ value: 'approve', label: 'לשחרר' }, { value: 'reject', label: 'לא עכשיו' }], recommended: 0, at: '2026-12-12T09:00:00Z', state: 'pending' }], pending: 1 };
  const decisions = { decisions: [
    { id: 'factory_question:16', source: 'factory_question', project: 'desk', task_id: 'TASK-9', title: 'לנסות שוב?', body: '', options: [{ value: 'approve', label: 'אישור' }, { value: 'comment', label: 'הערה' }], created_at: '2026-12-12T10:00:00Z' },
    { id: 'approval:3', source: 'approval', title: 'לא של המפעל' },
  ], pending: 2 };
  const m = factoryModel({ cards, floor, decisions, now });
  assert.equal(m.idle, false);
  assert.deepEqual(m.state, { kind: 'waiting', text: '2 החלטות מחכות לך' });
  assert.deepEqual(m.waiting.map((c) => [c.id, c.via]), [['R1', 'termfleet'], ['factory_question:16', 'watchpost']]);
  assert.deepEqual(m.waiting[1].options.map((o) => o.value), ['approve'], 'no comment button: the tab has no place to write one');
  assert.deepEqual(m.jobs.map((j) => [j.title, j.text, j.moving]), [['סידור תפריט ההגדרות', 'בבנייה', true], ['דוח לילה', 'בתור', false]]);
  assert.deepEqual(m.doneToday.map((d) => d.result), ['שוחרר', 'נכשל, צריך תיקון']);
});

test('when Watchpost or the bridge do not answer, the tab says so instead of claiming nothing runs', () => {
  const m = factoryModel({ cards: null, floor: null, decisions: null, now });
  assert.equal(m.idle, true);
  assert.deepEqual(m.reached, { cards: false, floor: false, decisions: false });
  assert.deepEqual(runsFromFloor(null), { working: [], finished: [] });
  assert.deepEqual(watchpostQuestions(null), []);
});

test('the page draws the real state at phone size, with four tabs and the factory one current', { timeout: 60000 }, async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); } catch { t.skip('playwright is not installed'); return; }
  const app = path.resolve(path.join(import.meta.dirname, '../app')) + '/';
  const server = http.createServer((q, r) => {
    const p = new URL(q.url, 'http://f').pathname, rel = p.replace(/^\/app\//, '').replace(/\/$/, '/index.html'), f = path.resolve(app, rel);
    if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.setHeader('content-type', { '.html': 'text/html', '.css': 'text/css', '.woff2': 'font/woff2' }[path.extname(f)] || 'text/javascript'); r.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch(process.env.TC_CHROME ? { executablePath: process.env.TC_CHROME } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'he-IL' });
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== base) return route.abort();
      if (u.pathname === '/api/factory/cards') return route.fulfill({ json: realCards });
      if (u.pathname === '/api/watchpost/summary') return route.fulfill({ json: { setUp: true, pending: 0 } });
      if (u.pathname === '/api/watchpost/request') {
        const { path: target } = route.request().postDataJSON();
        return route.fulfill({ json: { status: 200, body: JSON.stringify(target.startsWith('/api/factory/floor') ? realFloor : noDecisions) } });
      }
      if (u.pathname.startsWith('/app/bots/api/')) return route.fulfill({ status: 404, body: '' });
      return route.continue();
    });
    await page.goto(base + '/app/factory/index.html');
    await page.getByText('המפעל לא עובד כרגע').waitFor({ timeout: 15000 });
    const tabs = page.locator('.phone-tabs a');
    assert.deepEqual(await tabs.allInnerTexts(), ['בוטים', 'טרמינלים', 'מפעל', 'Watchpost']);
    assert.equal(await page.locator('.phone-tabs [aria-current=page]').innerText(), 'מפעל');
    assert.match(await page.locator('main').innerText(), /יש עבודה אחת בתור, והיא לא רצה[\s\S]*אף פעם לא הגיעה ממנו החלטה לטלפון/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone');
    if (process.env.TC_SHOT) await page.screenshot({ path: process.env.TC_SHOT });
  } finally { await browser.close(); server.close(); }
});

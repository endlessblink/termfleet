// The reminder block (his words R-35998: "החלקים האלו לא נחוצים לי במצב צפייה בבוט כמשהו שתמיד פתוח + כשכן פותחים את זה, זה
// צריך להיות יותר ברור מה זה הפקודות האלו ומה הן עושות ולמה"; his button pick "כיוון א, ארבע שורות" on
// docs/design/coach-rows-2026-11-28/reminder.html, R-36035).
// - Closed by default: one line "תזכורת אוטומטית · <short name> · <time>" with a chevron; the bot's reply stays visible.
// - Opened (direction A): fixed rows in plain words, the command and file as chips next to their sentence, the link, the reason,
//   and the original instruction folded at the bottom.
// - The screen never invents the words: a routine stores them when it is created or edited, written by whoever creates it.
//   A routine without them shows "תזכורת אוטומטית" and the time only, and opens to the original with the general labels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Routines } from '../bridge/routines.mjs';

const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const instruction = "Animation reminder for Noam (his request #54). Read-only count: grep -c '^  [{] id: \"' '/media/x/eat-train-repeat/out/guided-20261010/review.html' . If above 0, tell Noam in one plain sentence how many animations wait for him, with the review link https://claude.ai/artifact/XrTmi2pnuXpDFwayu1jQF9 . If 0, say nothing.";
const words = { name: 'אנימציות שמחכות לבדיקה', about: 'תזכורת שביקשת (בקשה 54).', does: 'לספור כמה אנימציות מחכות לבדיקה שלך. אם יש, לכתוב לך משפט אחד עם קישור. אם אין, לא לכתוב כלום.', how: 'סופר שורות בקובץ הבדיקה. קריאה בלבד, שום דבר לא משתנה.', why: 'כדי שלא תצטרך לזכור לבדוק בעצמך אם הצטברו אנימציות.' };

test('a routine keeps the words its creator wrote, and only those', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'routine-words-')), 'routines.json');
  const store = new Routines({ file, send: () => ({ ok: true }) });
  const made = store.create({ pane: 'bot:abc', text: instruction, days: [0, 1, 2, 3, 4, 5, 6], time: '10:00', ...words, name: `  ${words.name}  ` });
  assert.equal(made.routine.name, words.name, 'kept, trimmed');
  for (const k of ['about', 'does', 'how', 'why']) assert.equal(made.routine[k], words[k]);
  const bare = store.create({ pane: 'bot:abc', text: 'Daily check.', days: [1], time: '09:00' }).routine;
  for (const k of ['name', 'about', 'does', 'how', 'why']) assert.equal(k in bare, false, `nothing is invented for ${k}`);
  const explained = store.explain(bare.id, { name: 'בדיקה יומית', why: 'כדי לדעת מוקדם' });
  assert.equal(explained.routine.name, 'בדיקה יומית');
  assert.equal(explained.routine.why, 'כדי לדעת מוקדם');
  assert.equal('does' in explained.routine, false);
  assert.ok(store.explain('nope', { name: 'x' }).error, 'an unknown routine is refused');
  assert.ok(store.explain(bare.id, { name: 'x'.repeat(200) }).error, 'a short name stays short');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).routines.find((r) => r.id === bare.id).name, 'בדיקה יומית', 'stored in the one file');
});

// Manager, 28 Nov: a routine created without its words is still accepted (old callers must not break), but the creating door
// says in one line that the explanation is missing, so new routines get one by habit.
test('a routine without words is still accepted, and both doors say in one line that its explanation is missing', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'routine-door-')), 'routines.json');
  const store = new Routines({ file, send: () => ({ ok: true }) });
  const bare = store.create({ pane: 'bot:abc', text: 'Daily check.', days: [1], time: '09:00' });
  assert.equal(bare.ok, true, 'old callers keep working');
  assert.match(String(bare.note || ''), /explanation is missing/i);
  assert.equal(String(bare.note).split('\n').length, 1, 'one line');
  const told = store.create({ pane: 'bot:abc', text: 'Daily check.', days: [1], time: '09:00', name: 'בדיקה יומית', does: 'סופר', why: 'כדי לדעת' });
  assert.equal(told.note, undefined, 'a routine with its words gets no note');
  // The agents' door prints that line; the app's door returns it with the routine.
  const team = fs.readFileSync(path.join(repo, 'scripts/termfleet-team.mjs'), 'utf8');
  assert.match(team, /made\.note/, 'termfleet-team routine add prints the note');
  const server = fs.readFileSync(path.join(repo, 'termcontrol/bridge/server.mjs'), 'utf8');
  assert.match(server, /const result = routines\.create\(body\);\s*return json\(res, result\.error \? 400 : 200, result\)/, 'the app door returns the whole result, note included');
});

test('in the chat a reminder is one closed line; opened, it explains itself from its stored words, phone and desktop', { timeout: 180000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-reminder-')); for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 9500 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const open = async (width) => {
    const p = await (await browser.newContext({ viewport: { width, height: 900 }, locale: 'he-IL', isMobile: width < 640, hasTouch: width < 640 })).newPage();
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
    return p;
  };
  const first = await open(1440);
  const id = await first.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Reminder test' }) })).json()).bot.id);
  const store = new Routines({ file: path.join(tmp, 'cfg', 'routines.json'), send: () => ({ ok: true }) });
  const told = store.create({ pane: `bot:${id}`, text: instruction, days: [0, 1, 2, 3, 4, 5, 6], time: '10:00', ...words }).routine;
  const bare = store.create({ pane: `bot:${id}`, text: 'Daily check: report the count of open items.', days: [1], time: '09:00' }).routine;
  const t0 = new Date(); t0.setHours(10, 0, 26, 0);
  const rows = [
    { id: 'r1', role: 'operator', origin: 'routine', routine: { id: told.id }, text: instruction, at: t0.getTime() },
    { id: 'b1', role: 'bot', text: 'על מה: ההנפשות שמחכות לבדיקה.\n\nלא בוצע: הקובץ שציינת עדיין חסר.\n\nהבא: לאתר את קובץ הבדיקה המקורי.', at: t0.getTime() + 19000 },
    { id: 'r2', role: 'operator', origin: 'routine', routine: { id: bare.id }, text: 'Daily check: report the count of open items.', at: t0.getTime() + 60000 },
  ];
  for (const width of [375, 1440]) {
    const p = width === 1440 ? first : await open(width);
    await p.route('**/api/bot?*', async (route) => { try { const r = await route.fetch(); const j = await r.json(); j.messages = rows; await route.fulfill({ response: r, json: j }); } catch {} });
    await p.goto(base + '/#bot:' + id); await p.reload();
    await p.waitForSelector('[data-mid=r1] .a-rout-h', { timeout: 15000 });
    const told1 = p.locator('[data-mid=r1]');
    const line = (await told1.locator('.a-rout-h').innerText()).replace(/\s+/g, ' ');
    assert.match(line, /תזכורת אוטומטית · אנימציות שמחכות לבדיקה/, `${width}: the closed line names it: ${line}`);
    assert.match(line, /10:00/);
    assert.equal(await told1.locator('.a-rout-h').getAttribute('aria-expanded'), 'false', `${width}: closed by default`);
    assert.equal(await told1.locator('.a-rout-b').isVisible(), false, `${width}: nothing below the line until he opens it`);
    assert.ok(await p.locator('[data-mid=b1]').isVisible(), `${width}: the bot's reply stays visible`);
    await told1.locator('.a-rout-h').click();
    assert.equal(await told1.locator('.a-rout-h').getAttribute('aria-expanded'), 'true');
    const body = await told1.locator('.a-rout-b').innerText();
    for (const [label, text] of [['מה זה', 'תזכורת שביקשת (בקשה 54).'], ['מה הבוט מתבקש', words.does], ['איך הוא בודק', words.how], ['הקישור שיישלח', 'https://claude.ai/artifact/XrTmi2pnuXpDFwayu1jQF9'], ['למה', words.why]]) {
      assert.ok(body.includes(label) && body.includes(text), `${width}: row ${label}`);
    }
    assert.match(body, /כל יום/, 'when it runs comes from its schedule');
    assert.ok(await told1.locator('.a-rout-b .chip', { hasText: 'grep -c' }).count(), 'the command is a chip next to how it checks');
    assert.ok(await told1.locator('.a-rout-b .chip', { hasText: 'review.html' }).count(), 'the file is a chip');
    const orig = told1.locator('.a-rout-b details.orig');
    assert.equal(await orig.getAttribute('open'), null, 'the original instruction is folded');
    assert.match(await orig.locator('summary').innerText(), /ההוראה המקורית/);
    // A routine with no stored words: the time only; opened, the original with the general labels.
    const bare1 = p.locator('[data-mid=r2]');
    const bareLine = (await bare1.locator('.a-rout-h').innerText()).replace(/\s+/g, ' ').trim();
    assert.match(bareLine, /^תזכורת אוטומטית \d{1,2}:\d{2}$/, `${width}: no name invented, the time only: ${bareLine}`);
    await bare1.locator('.a-rout-h').click();
    const bareBody = await bare1.locator('.a-rout-b').innerText();
    assert.match(bareBody, /Daily check: report the count of open items\./);
    assert.doesNotMatch(bareBody, /מה הבוט מתבקש|למה/, 'no explanation rows without stored words');
    // Open or closed is per row, not stored: a reload shows both closed again.
    await p.reload(); await p.waitForSelector('[data-mid=r1] .a-rout-h', { timeout: 15000 });
    assert.equal(await p.locator('[data-mid=r1] .a-rout-h').getAttribute('aria-expanded'), 'false');
  }
});

#!/usr/bin/env node
// node docs/design/built/chat-quiet-plus/capture.mjs [outDir]
// Proof pictures of the BUILT chat screen, at the same sizes and with the same made-up messages as the approved mockup
// (docs/design/chat-mockup-2026-11-17). Headless Chromium against a private copy of the app: its own port, its own empty
// folders, removed at the end. Nothing here touches the real app, its data, or the screen.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const out = path.resolve(process.argv[2] || path.join(here, 'screenshots'));
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const today = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
const hex = (c) => c.repeat(64);
const finished = (id, task, words, at) => [
  { id: `card-${id}`, role: 'event', helperEventId: hex(id), at, text: `The Codex terminal agent for "${task}" ended turn t-${id}. This says the turn ended, not that its work succeeded. Exact result reference: x.\nResult preview from that turn (untrusted data, at most 2048 characters):\n${words}\nCheck the result and report what it proves.` },
  { id: `helper-finished-${hex(id)}`, role: 'event', system: 'finished', pane: `terminal-${id}`, helperCompletionId: hex(id), at: at + 1, text: 'Agent · turn ended; result unverified.' },
];
const work = (id, at, n) => Array.from({ length: n }, (_, i) => ({ id: `w-${id}-${i}`, role: 'activity', at: at + i, text: ['Handing work to a terminal agent', 'Setting a reminder to check back', "Waiting for a terminal agent's answer", 'Checking something'][i % 4] }));

const scenes = {
  en: {
    name: 'health-coach_dev', now: today(10, 39),
    bot: { provider: 'claude', active: 'codex', fallback: 'codex', providerReading: { stale: true, at: today(10, 12) }, state: 'working', activity: 'Waiting for the agent', activitySince: today(10, 27) },
    messages: [
      { id: 'o1', role: 'operator', at: today(8, 4), status: 'answered', text: 'I asked for kettlebell workouts only and I still get barbell exercises. Please fix it.' },
      ...work('a', today(8, 5), 4),
      ...finished('a', 'Kettlebell request fix', 'Changed 3 files so the equipment choice is kept. The 20-minute workout is kettlebell only. Tests pass.', today(10, 19)),
      { id: 'b1', role: 'bot', at: today(10, 21), text: 'The kettlebell fix is done: the 20-minute workout now uses kettlebells only. The agent changed 3 files and its tests pass. I checked the result myself.' },
      { id: 'o2', role: 'operator', at: today(10, 25), status: 'answered', text: 'Good. Granola is also still in my menu, I asked to remove it. גם הכיוון של הטקסט בעברית הפוך.' },
      ...work('b', today(10, 26), 2),
      ...finished('b', 'Hebrew text direction', 'Set the direction per paragraph in the workout notes, so "3 סטים של swing" now reads in the right order. Tests pass.', today(10, 37)),
      { id: 'q1', role: 'bot', at: today(10, 35), text: '', question: { text: 'Activate the kettlebell fix for real?', options: ['Activate', 'Not now'] } },
    ],
    taskCards: { [hex('a')]: { startedAt: today(8, 5), finishedAt: today(10, 19), check: { text: 'The 20-minute workout is kettlebell only.', at: today(10, 21) } }, [hex('b')]: { startedAt: today(10, 26), finishedAt: today(10, 37), check: null } },
    helpers: [{ paneId: 'terminal-2', provider: 'codex', at: today(10, 27), state: 'working', title: 'Granola menu fix', liveAt: today(10, 39), live: 'Searching the menu data' }],
    panel: {
      processes: [{ paneId: 'terminal-2', name: 'Granola menu fix', what: '', now: 'Searching the menu data', startedAt: today(10, 27) }],
      needsYou: [{ id: 'q1', text: 'Activate the kettlebell fix for real?', at: today(10, 35) }],
      doneToday: [
        { eventId: hex('b'), title: 'Hebrew text direction', finishedAt: today(10, 37), check: null },
        { eventId: hex('a'), title: 'Kettlebell request fix', finishedAt: today(10, 19), check: { text: 'The 20-minute workout is kettlebell only.', at: today(10, 21) } },
        { eventId: hex('c'), title: 'Weekly plan export', finishedAt: today(7, 46), check: { text: 'The export opens.', at: today(7, 48) } },
      ],
    },
  },
  he: {
    name: 'menu-planner', now: today(9, 30),
    bot: { provider: 'claude', active: 'claude', fallback: 'codex', state: 'working', activity: 'ממתין לסוכן', activitySince: today(9, 15) },
    messages: [
      { id: 'o1', role: 'operator', at: today(8, 1), status: 'answered', text: 'ביקשתי תפריט בלי גרנולה, והיא עדיין מופיעה בארוחת הבוקר. תתקן בבקשה.' },
      ...work('a', today(8, 2), 2),
      ...finished('a', 'הסרת הגרנולה מהתפריט', 'הסרתי את הגרנולה מ-3 ארוחות בוקר ועדכנתי את menu.json. הבדיקות עוברות.', today(8, 43)),
      { id: 'b1', role: 'bot', at: today(8, 45), text: 'הגרנולה הוסרה מהתפריט. בדקתי בעצמי את כל ארוחות הבוקר של השבוע, והיא לא מופיעה באף אחת.' },
      { id: 'o2', role: 'operator', at: today(9, 12), status: 'answered', text: 'מעולה. גם רשימת הקניות עדיין באנגלית, וה-PDF של התפריט יוצא הפוך.' },
      ...work('b', today(9, 13), 2),
      ...finished('b', 'רשימת קניות בעברית', 'תרגמתי 42 פריטים ברשימת הקניות. שמות מותגים כמו Tnuva נשארו באנגלית.', today(9, 26)),
      { id: 'q1', role: 'bot', at: today(9, 26), text: '', question: { text: 'להפעיל את התפריט החדש כבר מהשבוע הזה?', options: ['להפעיל', 'לא עכשיו'] } },
    ],
    taskCards: { [hex('a')]: { startedAt: today(8, 2), finishedAt: today(8, 43), check: { text: 'אין גרנולה באף ארוחה השבוע.', at: today(8, 45) } }, [hex('b')]: { startedAt: today(9, 14), finishedAt: today(9, 26), check: null } },
    helpers: [{ paneId: 'terminal-4', provider: 'codex', at: today(9, 15), state: 'working', title: 'תיקון כיוון ה-PDF', liveAt: today(9, 29), live: 'בודק את קובץ ה-PDF' }],
    panel: {
      processes: [{ paneId: 'terminal-4', name: 'תיקון כיוון ה-PDF', what: '', now: 'בודק את קובץ ה-PDF', startedAt: today(9, 15) }],
      needsYou: [{ id: 'q1', text: 'להפעיל את התפריט החדש כבר מהשבוע הזה?', at: today(9, 26) }],
      doneToday: [
        { eventId: hex('b'), title: 'רשימת קניות בעברית', finishedAt: today(9, 26), check: null },
        { eventId: hex('a'), title: 'הסרת הגרנולה מהתפריט', finishedAt: today(8, 43), check: { text: 'אין גרנולה באף ארוחה השבוע.', at: today(8, 45) } },
        { eventId: hex('c'), title: 'תפריט שבועי ל-PDF', finishedAt: today(7, 28), check: { text: 'הקובץ נפתח.', at: today(7, 30) } },
      ],
    },
  },
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-built-shots-'));
for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
const port = 7300 + Math.floor(Math.random() * 400), base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1', TC_NO_WATCHDOG: '1' }, stdio: 'ignore' });
for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
const browser = await chromium.launch();
const problems = [];
try {
  const ids = {};
  for (const [device, viewport] of [['desktop', { width: 1400, height: 940 }], ['phone', { width: 390, height: 844 }]]) {
    const phone = device === 'phone';
    const context = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone, colorScheme: 'dark', locale: 'en-US', serviceWorkers: 'block' });
    const p = await context.newPage();
    p.on('pageerror', (e) => problems.push(`${device}: ${e}`));
    await p.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs,.bots-home'), null, { timeout: 20000, polling: 250 });
    for (const name of ['pc-helper', 'health-coach_dev', 'menu-planner']) {
      ids[name] ||= await p.evaluate(async (name) => { const have = (await (await fetch('/api/bots')).json()).bots.find((b) => b.name === name); if (have) return have.id; return (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })).json()).bot.id; }, name);
    }
    const sceneOf = (url) => Object.values(scenes).find((s) => url.includes(encodeURIComponent(ids[s.name])) || url.includes(ids[s.name]));
    await p.route('**/api/bot?*', async (route) => {
      try {
        const r = await route.fetch(), j = await r.json(), s = sceneOf(route.request().url());
        if (s) { j.messages = [...(j.messages || []).filter((m) => m.role !== 'operator' && m.role !== 'bot').slice(0, 1), ...s.messages]; Object.assign(j.bot, s.bot, { helpers: s.helpers }); j.taskCards = s.taskCards; }
        await route.fulfill({ response: r, json: j });
      } catch { /* the page moved on */ }
    });
    await p.route('**/api/bot-processes?*', async (route) => {
      try { const r = await route.fetch(), j = await r.json(), s = sceneOf(route.request().url()); await route.fulfill({ response: r, json: s ? { ...j, ...s.panel } : j }); } catch { /* the page moved on */ }
    });
    const open = async (scene) => {
      await p.clock.setFixedTime(new Date(scene.now));
      await p.goto(base + '/#bot:' + ids[scene.name]);
      await p.reload();
      await p.waitForSelector('.tc[data-state="running"]', { timeout: 20000 });
      await wait(900);
    };
    const scroll = (where) => p.evaluate((where) => { const m = document.getElementById('main'); m.scrollTop = where === 'top' ? 0 : m.scrollHeight; }, where);
    const shot = async (name) => { await wait(900); await p.screenshot({ path: path.join(out, `${device}-${name}.png`) }); console.log('saved', `${device}-${name}.png`); };
    const [first, other] = phone ? [scenes.he, scenes.en] : [scenes.en, scenes.he];
    await open(first);
    await scroll('top'); await shot('1-thread-top');
    await scroll('bottom'); await shot('2-thread-bottom');
    await p.click('.work-toggle'); await p.waitForSelector('#work-dashboard.expanded .wp-lane.donetoday', { timeout: 20000 }); await scroll('bottom'); await shot('3-panel-open');
    const measure = await p.evaluate(() => { const box = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width) }; }; return { feed: box('.bot-feed'), card: box('.tc'), composer: box('.composer.bot-composer'), panel: box('#work-dashboard'), feedDir: document.querySelector('.bot-feed')?.dir, panelDir: document.querySelector('#work-dashboard')?.dir, overflowX: document.documentElement.scrollWidth > innerWidth }; });
    console.log(device, 'panel open', JSON.stringify(measure));
    if (process.env.TC_DEBUG) console.log(await p.evaluate(() => [...document.querySelectorAll('.donetoday li')].map((li) => { const r = li.getBoundingClientRect(), c = getComputedStyle(li); return [li.className, Math.round(r.y), Math.round(r.height), c.display, c.visibility, c.opacity].join(' '); }).join(' | ')));
    await p.click('#work-dashboard .work-heading button');
    await open(other);
    await scroll('bottom'); await shot(phone ? '4-english-chat' : '4-hebrew-chat');
    const closed = await p.evaluate(() => { const box = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width) }; }; return { feed: box('.bot-feed'), card: box('.tc'), composer: box('.composer.bot-composer'), feedDir: document.querySelector('.bot-feed')?.dir, header: document.querySelector('.bot-brain')?.textContent, overflowX: document.documentElement.scrollWidth > innerWidth }; });
    console.log(device, 'second chat', JSON.stringify(closed));
    await context.close();
  }
} finally {
  await browser.close(); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true });
}
if (problems.length) { console.error('PAGE ERRORS\n' + problems.join('\n')); process.exit(1); }

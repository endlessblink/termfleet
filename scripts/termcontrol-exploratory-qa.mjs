#!/usr/bin/env node
// Layer 3 (E2E Dogfood Gate): Playwright Browser Exploratory QA for TermControl.
// Drives the REAL termcontrol/bridge/server.mjs in an isolated temp directory on
// both 360x800 Hebrew RTL mobile and 1280x800 desktop viewports. Fails closed on
// any pageerror, console.error, unexpected >=400 HTTP response, raw protocol tag
// leak, mobile header clipping, or blocked system-card tap.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* fallback to global */ }
  const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
  for (const rel of ['playwright/index.mjs', 'playwright/index.js', 'playwright-core/index.mjs']) {
    const p = path.join(globalRoot, rel);
    if (fs.existsSync(p)) return await import(pathToFileURL(p).href);
  }
  throw new Error('Playwright not found locally or globally');
}

async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

async function run() {
  const { chromium } = await loadPlaywright();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-dogfood-qa-'));
  const cfg = path.join(root, 'config');
  const botHome = path.join(root, 'bot-home');
  const cwd = path.join(root, 'workspace');
  const extraRoot = path.join(root, 'MY PROJECTS', 'Book For (not) Kids');
  fs.mkdirSync(cfg, { recursive: true });
  fs.mkdirSync(botHome, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  fs.mkdirSync(extraRoot, { recursive: true });
  // Pause automatic background actions so the QA fixture is deterministic and never spawns real agents.
  fs.writeFileSync(path.join(cfg, 'automatic-actions.paused'), 'Exploratory QA fixture');
  const previewFile = path.join(extraRoot, 'page 1.html');
  fs.writeFileSync(previewFile, '<!doctype html><meta charset="utf-8"><h1>Book Page 1</h1>');

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  let child = null;
  let browser = null;
  let serverOut = '';

  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];

  try {
    child = spawn(process.execPath, [path.join(ROOT, 'termcontrol', 'bridge', 'server.mjs')], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        TC_CONFIG_DIR: cfg,
        TC_BOTS_HOME: botHome,
        TC_HOST: '127.0.0.1',
        TC_PORT: String(port),
        TC_BOT_CHECK_HOME: root,
        TC_CODEX_HOME: root,
        XDG_CONFIG_HOME: path.join(root, 'xdg'),
        XDG_DATA_HOME: path.join(root, 'data'),
        XDG_RUNTIME_DIR: path.join(root, 'runtime'),
        XDG_CACHE_HOME: path.join(root, 'cache'),
        TERMFLEET_REQ_DIR: path.join(root, 'requests'),
        TC_PAUSE_AUTOMATIC_ACTIONS: '1',
        TC_NO_AGENT_HEALTH: '1',
        TC_NO_CANARY: '1',
        TC_NO_TERMINAL_HEALTH: '1',
        TC_NO_WATCHDOG: '1',
        TC_NO_AUTO_CLEANUP: '1',
        TC_NO_AUTO_SLEEP: '1',
        TC_NO_DOCK_ICON: '1',
        TC_NO_WAITING_NOTIFY: '1',
      },
    });
    child.stdout.on('data', (b) => { serverOut += b; });
    child.stderr.on('data', (b) => { serverOut += b; });
    for (let i = 0; i < 200 && !serverOut.includes('TermControl bridge on'); i++) {
      if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}):\n${serverOut.slice(-1500)}`);
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.match(serverOut, /TermControl bridge on/, 'bridge must start');

    // 1. Real auth setup
    const setup = await fetch(`${origin}/setup`, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        email: 'qa@example.test',
        password: 'dogfood-qa-password-1234',
        confirm: 'dogfood-qa-password-1234',
      }),
    });
    assert.equal(setup.status, 302, 'setup must redirect with session cookie');
    const cookie = setup.headers.get('set-cookie').split(';')[0];
    const [cookieName, cookieVal] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];

    // 2. Create a Hebrew bot with extraRoots containing spaces
    const created = await fetch(`${origin}/api/bots`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'Income-Zen', provider: 'claude', fallback: 'codex', cwd }),
    });
    assert.equal(created.status, 200, 'bot creation must succeed');
    const { bot } = await created.json();

    // Grant extraRoot on bot.json (same state as approved folder access)
    const botJsonPath = path.join(cfg, 'bots', bot.id, 'bot.json');
    const botMeta = JSON.parse(fs.readFileSync(botJsonPath, 'utf8'));
    botMeta.extraRoots = [extraRoot];
    fs.writeFileSync(botJsonPath, JSON.stringify(botMeta, null, 2));

    // Seed real-world failure scenarios into chat.jsonl
    const chatFile = path.join(cfg, 'bots', bot.id, 'chat.jsonl');
    const now = Date.now();
    const seededRows = [
      { id: 'op-he-1', role: 'operator', origin: 'owner', at: now - 60_000, text: 'איפה הם? אני רוצה לראות את אישור העיצוב' },
      {
        id: 'bot-link-and-tag',
        role: 'bot',
        at: now - 45_000,
        text: `מצאתי [איור שמור](<${previewFile}>).\n\n[question]\nאפשר להמשיך?\n- כן\n[/question]\n\nהמשך טקסט.`,
      },
      {
        id: 'wait-held-1',
        role: 'start-request',
        entry: 'waiting',
        state: 'open',
        rank: 1,
        of: 'op-he-1',
        cause: { kind: 'message', of: 'op-he-1' },
        owes: 'reply',
        words: 'איפה הם? אני רוצה לראות את אישור העיצוב',
        ownerAdmissionHold: 'Queued owner request waited across a provider switch; the saved request needs review.',
        ownerHoldKind: 'judgement',
        at: now - 30_000,
      },
      {
        id: 'card-held-1',
        role: 'bot',
        at: now - 20_000,
        text: '',
        ownerHold: {
          version: 1,
          entryId: 'wait-held-1',
          messageId: 'op-he-1',
          reason: 'Queued owner request waited across a provider switch; the saved request needs review.',
        },
        question: {
          text: 'לא הצלחתי להתחיל את ההודעה שלך: "איפה הם? אני רוצה לראות את אישור העיצוב". הסיבה: ספק הבוט התחלף בזמן שההודעה חיכתה. שום דבר לא ירוץ עד שתבחר.',
          options: ['כן, לשלוח בכל זאת', 'לא, לבטל'],
          system: true,
        },
      },
    ];
    fs.appendFileSync(chatFile, seededRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    // 3. Launch real Chromium at 360x800 (Hebrew phone viewport)
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 360, height: 800 },
      serviceWorkers: 'block',
    });
    await context.addCookies([{ name: cookieName, value: cookieVal, url: origin }]);
    const page = await context.newPage();

    page.on('pageerror', (err) => pageErrors.push(String(err?.stack || err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon')) {
        badResponses.push(`${res.status()} ${res.request().method()} ${res.url()}`);
      }
    });

    await page.goto(`${origin}/#bot:${bot.id}`, { waitUntil: 'domcontentloaded' });

    const feed = page.locator('.bot-feed');
    await feed.waitFor({ timeout: 10_000 });

    // 4. Assert zero raw protocol tags leaked
    const feedText = await feed.innerText();
    assert.doesNotMatch(feedText, /\[\/?question\]|\[\/?checklist\]|\[\/?done-when\]/i, 'raw protocol tags must not appear in rendered chat');

    // 5. Assert spaced extraRoots link is live and returns HTTP 200
    const previewLink = page.locator(`[data-mid="bot-link-and-tag"] a.msg-link`, { hasText: 'איור שמור' });
    await previewLink.waitFor({ timeout: 5_000 });
    const href = await previewLink.getAttribute('href');
    assert.match(String(href || ''), /^\/view\//, `expected signed /view/ href, got: ${href}`);
    const viewRes = await fetch(`${origin}${href}`, { headers: { cookie } });
    assert.equal(viewRes.status, 200, `signed /view/ link must return 200, got ${viewRes.status}`);

    // 6. Assert 360px RTL header & model pill layout (no clipping/overlap/horizontal overflow)
    const layout360 = await page.evaluate(() => {
      const brain = document.querySelector('body.bot-view header .bot-names .bot-brain');
      const headNew = document.querySelector('body.bot-view header .head-new');
      const pill = document.querySelector('.bot-composer .bot-model-pill');
      const brainRect = brain?.getBoundingClientRect();
      const newRect = headNew?.getBoundingClientRect();
      return {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        brainDisplay: brain ? getComputedStyle(brain).display : null,
        brainOverlapsNew: Boolean(brainRect && newRect && brainRect.width > 0 && newRect.width > 0 && brainRect.left < newRect.right - 1 && brainRect.right > newRect.left + 1),
        pillDir: pill ? getComputedStyle(pill).direction : null,
      };
    });
    assert.ok(layout360.scrollW <= layout360.innerW + 1, `360px horizontal overflow: scrollWidth=${layout360.scrollW} > innerWidth=${layout360.innerW}`);
    assert.equal(layout360.brainDisplay, 'block', 'mobile .bot-brain must be display:block');
    assert.equal(layout360.brainOverlapsNew, false, 'mobile .bot-brain must not overlap + button');
    assert.equal(layout360.pillDir, 'ltr', '.bot-model-pill must be LTR');

    // 7. Tap "לא, לבטל" on the system ownerHold card quoting "אישור העיצוב" — must succeed (no preview-required!)
    const heldCard = page.locator('.bot-question[data-qid="card-held-1"]');
    await heldCard.waitFor({ timeout: 5_000 });
    const dropBtn = heldCard.locator('button[data-answer]', { hasText: 'לא, לבטל' });
    await dropBtn.click();
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.bot-failed-send').count(), 0, 'tapping system ownerHold card must never fail with preview-required');

    // 8. Open & close mobile model picker sheet
    const modelPill = page.locator('.bot-composer .bot-model-pill');
    await modelPill.click();
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // 9. Desktop viewport smoke (1280x800)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(250);
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    assert.equal(desktopOverflow, true, 'desktop 1280px must not horizontally overflow');

    // 10. Fail closed on any pageerror / console.error / unexpected >=400 response
    assert.deepEqual(pageErrors, [], `pageerror(s) detected: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `console.error(s) detected: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `unexpected >=400 response(s): ${badResponses.join(' | ')}`);

    console.log('PASS: TermControl Exploratory QA (360px RTL mobile + 1280px desktop) — 0 pageerrors, 0 console.errors, 0 unexpected >=400, all flows green.');
  } finally {
    await browser?.close();
    if (child && child.exitCode === null) {
      const exited = new Promise((r) => child.once('exit', r));
      child.kill('SIGTERM');
      await exited;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FAIL: TermControl Exploratory QA:', err?.stack || err);
  process.exit(1);
});

import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Bots } from '../termcontrol/bridge/bots.mjs';

test('chat UI hugs user bubble, attaches 👀 badge unclipped, and isolates LTR paths/commands in RTL Hebrew', async ({ page }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-chat-ux-'));
  const configDir = path.join(dir, 'config');
  const botsHome = path.join(dir, 'home');
  fs.mkdirSync(configDir);
  fs.mkdirSync(botsHome);
  const port = 7900 + Math.floor(Math.random() * 200);
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], {
    env: {
      ...process.env,
      TC_PORT: String(port),
      TC_CONFIG_DIR: configDir,
      TC_HOST: '127.0.0.1',
      TC_BOTS_HOME: botsHome,
      TC_NO_AGENT_HEALTH: '1',
      TC_NO_WATCHDOG: '1',
    },
    stdio: 'ignore',
  });

  try {
    for (let i = 0; i < 80; i++) {
      try {
        await fetch(`${base}/login`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await page.goto(base);
    await page.evaluate(() => {
      (document.querySelector('#email') as HTMLInputElement).value = 'owner@example.test';
      (document.querySelector('#password') as HTMLInputElement).value = 'synthetic-password';
      document.querySelector('form')?.requestSubmit();
    });
    await page.waitForSelector('.bots-home');

    const id = await page.evaluate(async () => {
      const res = await fetch('/api/bots', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Chat UX Fixture' }),
      });
      return (await res.json()).bot.id;
    });

    const bots = new Bots({ dir: path.join(configDir, 'bots') });
    const botMsg = bots.append(id, {
      role: 'bot',
      text: [
        'בסיס טוב ב-Desk, אבל 3 נקודות עלולות לפגוע באמינות:',
        '',
        '### נקודות לטיפול',
        '- **הודעות קודמות נשמטות:** נשלחות עד 29 הודעות בלבד למודל.',
        '- **קריאת אתר מעכבת שמירה:** אתר איטי נועל את השמירה.',
        '',
        '### הגנות שכבר עובדות',
        '- ביטול שינויים לפי רישום שמירה ובדיקת גיבויים לפני החלפה.',
        '',
        '### המלצה והצעד הבא',
        'לטפל קודם ברציפות השיחה והשמירה.',
      ].join('\n'),
    });
    const shortMsg = bots.append(id, {
      role: 'operator',
      text: 'תבדוק את /media/endlessblink/project וגם /grill-me בבקשה',
      status: 'working',
    });

    await page.goto(`${base}/#bot:${id}`);
    const msgRow = page.locator(`[data-mid="${shortMsg.id}"]`);
    const bubble = msgRow.locator('.bubble');
    const seen = msgRow.locator('.msg-seen.working');
    await bubble.waitFor();
    await seen.waitFor();

    const containerBox = await msgRow.boundingBox();
    const bubbleBox = await bubble.boundingBox();
    const seenBox = await seen.boundingBox();
    expect(containerBox).toBeTruthy();
    expect(bubbleBox).toBeTruthy();
    expect(seenBox).toBeTruthy();

    expect(bubbleBox!.width).toBeLessThan(containerBox!.width * 0.85);
    expect(seenBox!.width).toBeGreaterThanOrEqual(20);
    expect(seenBox!.height).toBeGreaterThanOrEqual(20);

    const horizontalGap = Math.min(
      Math.abs(seenBox!.x - bubbleBox!.x),
      Math.abs(seenBox!.x + seenBox!.width - (bubbleBox!.x + bubbleBox!.width)),
      Math.abs(seenBox!.x - (bubbleBox!.x + bubbleBox!.width)),
      Math.abs(seenBox!.x + seenBox!.width - bubbleBox!.x),
    );
    expect(horizontalGap).toBeLessThanOrEqual(16);

    const verticalGap = Math.abs(seenBox!.y + seenBox!.height / 2 - (bubbleBox!.y + bubbleBox!.height));
    expect(verticalGap).toBeLessThanOrEqual(16);

    const paraDir = await bubble.locator('p').first().evaluate((el) => getComputedStyle(el).direction);
    expect(paraDir).toBe('rtl');

    const bdis = bubble.locator('bdi[dir="ltr"]');
    expect(await bdis.count()).toBeGreaterThanOrEqual(2);
    const firstBdiDir = await bdis.first().evaluate((el) => getComputedStyle(el).direction);
    expect(firstBdiDir).toBe('ltr');

    const userTime = msgRow.locator('.msg-time');
    await userTime.waitFor();
    const userTimeStyle = await userTime.evaluate((el) => {
      const s = getComputedStyle(el);
      return { display: s.display, opacity: Number(s.opacity), text: el.textContent?.trim() || '' };
    });
    expect(userTimeStyle.display).not.toBe('none');
    expect(userTimeStyle.opacity).toBeGreaterThan(0.5);
    expect(userTimeStyle.text).toMatch(/\d{2}:\d{2}/);
    const userTimeBox = await userTime.boundingBox();
    expect(userTimeBox).toBeTruthy();
    expect(userTimeBox!.y).toBeGreaterThanOrEqual(bubbleBox!.y + bubbleBox!.height - 2);

    const botRow = page.locator(`[data-mid="${botMsg.id}"]`);
    const botTime = botRow.locator('.msg-time');
    await botTime.waitFor();
    const botTimeStyle = await botTime.evaluate((el) => {
      const s = getComputedStyle(el);
      return { display: s.display, opacity: Number(s.opacity), text: el.textContent?.trim() || '' };
    });
    expect(botTimeStyle.display).not.toBe('none');
    expect(botTimeStyle.opacity).toBeGreaterThan(0.5);
    expect(botTimeStyle.text).toMatch(/\d{2}:\d{2}/);

    fs.mkdirSync('.captures', { recursive: true });
    await page.screenshot({ path: '.captures/phase4-chat-ux.png', fullPage: true });
  } finally {
    server.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('mobile terminals tab second row does not overlap usage-line', async ({ page }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-mob-row2-'));
  const configDir = path.join(dir, 'config');
  const botsHome = path.join(dir, 'home');
  fs.mkdirSync(configDir);
  fs.mkdirSync(botsHome);
  const port = 7900 + Math.floor(Math.random() * 200);
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], {
    env: {
      ...process.env,
      TC_PORT: String(port),
      TC_CONFIG_DIR: configDir,
      TC_HOST: '127.0.0.1',
      TC_BOTS_HOME: botsHome,
      TC_NO_AGENT_HEALTH: '1',
      TC_NO_WATCHDOG: '1',
    },
    stdio: 'ignore',
  });

  try {
    for (let i = 0; i < 80; i++) {
      try {
        await fetch(`${base}/login`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'terminals'));
    await page.goto(base);
    await page.evaluate(() => {
      (document.querySelector('#email') as HTMLInputElement).value = 'owner@example.test';
      (document.querySelector('#password') as HTMLInputElement).value = 'synthetic-password';
      document.querySelector('form')?.requestSubmit();
    });
    await page.waitForSelector('.fleet-content[data-tab="terminals"]');

    const fleetbarBox = await page.locator('.fleet-content .fleetbar').boundingBox();
    const toolsBox = await page.locator('.fleet-content .fleet-tools').boundingBox();
    expect(fleetbarBox).toBeTruthy();
    expect(toolsBox).toBeTruthy();

    const usageCount = await page.locator('.fleet-content .usage-line').count();
    if (usageCount > 0) {
      const usageBox = await page.locator('.fleet-content .usage-line').boundingBox();
      expect(usageBox).toBeTruthy();
      expect(usageBox!.y + usageBox!.height).toBeLessThanOrEqual(fleetbarBox!.y + 1);
      expect(usageBox!.y + usageBox!.height).toBeLessThanOrEqual(toolsBox!.y + 1);
    }

    fs.mkdirSync('.captures', { recursive: true });
    await page.screenshot({ path: '.captures/mobile-terminals-row2.png' });
  } finally {
    server.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

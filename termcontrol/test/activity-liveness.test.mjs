import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { activityLine } from '../bridge/bot-run.mjs';
import { Bots } from '../bridge/bots.mjs';
import { chromium } from 'playwright';
import { openBotChat } from './fixtures/bot-chat-page.mjs';

test('activityLine unwraps /bin/bash -lc and translates real commands into plain activity labels', () => {
  assert.equal(
    activityLine('command_execution', { command: '/bin/bash -lc "cd /media/project && pytest tests/test_flow.py"' }),
    'Running tests',
  );
  assert.equal(
    activityLine('command_execution', { command: '/bin/bash -lc "npx playwright test e2e/mobile.spec.ts"' }),
    'Checking the app in a browser',
  );
  assert.equal(
    activityLine('command_execution', { command: '/bin/bash -lc "npm run build"' }),
    'Building and checking code',
  );
  assert.equal(
    activityLine('command_execution', { command: "/bin/bash -lc 'rg -n foo src/'" }),
    'Searching project files',
  );
  assert.equal(
    activityLine('command_execution', { command: '/bin/bash -lc "cat src/index.ts"' }),
    'Reading project files',
  );
  assert.equal(
    activityLine('command_execution', { command: '/bin/bash -lc "lean-ctx read src/app.ts"' }),
    'Reading project files',
  );
  assert.equal(
    activityLine('command_execution', { command: '/bin/bash -lc "git status -sb"' }),
    'Checking project changes',
  );
  assert.equal(
    activityLine('command_execution', { command: '/bin/bash -lc "FOO=1 python3 scripts/verify_flow.py"' }),
    'Running verify_flow.py',
  );
  // Must never leak raw shell wrapper as the user-facing activity label.
  const generic = activityLine('command_execution', { command: '/bin/bash -lc "sleep 10"' });
  assert.doesNotMatch(generic, /\/bin\/bash|-lc/);
});

test('bots.summary() exposes lastEventAt and updates it on every live event while working', async (t) => {
  const root = fs.mkdtempSync('/tmp/tf-activity-liveness-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, dir), { recursive: true });
    fs.writeFileSync(path.join(home, dir, file), '{}');
  }
  const socket = path.join(root, 'daemon.sock');
  fs.writeFileSync(socket, '');
  let clock = 1_796_464_000_000;
  let emitEvent, release;
  const bots = new Bots({
    dir: path.join(root, 'bots'),
    now: () => clock,
    checks: { home, socket },
    bins: { codex: 'codex', claude: 'claude' },
    providerGate: () => {},
    fill: () => null,
    contextTokens: () => 0,
    notify: () => {},
    run: async (_runner, _text, { onEvent }) => {
      emitEvent = onEvent;
      return new Promise((resolve) => { release = resolve; });
    },
  });
  bots.requirementsDir = path.join(root, 'requirements');
  const { bot } = bots.create({ name: 'Liveness bot', cwd: root, provider: 'codex', fallback: 'claude' });
  const sent = bots.send(bot.id, 'Run a long check.', { owner: true, sendId: 'live-1' });
  assert.equal(sent.ok, true);
  for (let i = 0; i < 100 && !emitEvent; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(typeof emitEvent, 'function');

  const initial = bots.summary(bot.id);
  assert.equal(initial.state, 'working');
  assert.equal(initial.lastEventAt, clock);

  clock += 45_000;
  emitEvent({ activity: 'Running tests' });
  const afterFirst = bots.summary(bot.id);
  assert.equal(afterFirst.activity, 'Running tests');
  assert.equal(afterFirst.lastEventAt, clock);

  // Even a repeated activity refreshes lastEventAt so the UI knows the bot is still alive.
  clock += 60_000;
  emitEvent({ activity: 'Running tests' });
  const afterRepeat = bots.summary(bot.id);
  assert.equal(afterRepeat.lastEventAt, clock);

  release({ text: 'All checks finished cleanly.' });
  for (let i = 0; i < 100 && bots.running.has(bot.id); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(bots.summary(bot.id).lastEventAt, null);
});

test('phone chat at 360px RTL clips bot header cleanly, keeps model pill LTR, and translates Thinking to Hebrew', { timeout: 30000 }, async () => {
  const browser = await chromium.launch();
  try {
    const { page } = await openBotChat(browser, {
      viewport: { width: 360, height: 800 },
      bot: {
        name: 'Income-Zen',
        provider: 'claude',
        active: 'claude',
        model: 'claude-fable-5-1',
        fallback: 'claude',
        state: 'working',
        activity: 'Thinking',
        activitySince: Date.now() - 5000,
      },
      messages: [
        { id: 'op1', role: 'operator', at: Date.now() - 10000, text: 'בדיקה בעברית' },
        { id: 'bot-view-1', role: 'bot', at: Date.now() - 5000, text: 'הנה [איור שמור](/view/0123456789abcdefABCDEF/L3RtcC9ib29r/page%201.html)' },
      ],
    });
    await page.setViewportSize({ width: 360, height: 800 });
    const check = await page.evaluate(() => {
      const brain = document.querySelector('body.bot-view header .bot-names .bot-brain');
      const headNew = document.querySelector('body.bot-view header .head-new');
      const pill = document.querySelector('.bot-composer .bot-model-pill');
      const busy = document.querySelector('.busyline .busytext');
      const viewLink = document.querySelector('[data-mid="bot-view-1"] a.msg-link');
      const brainRect = brain?.getBoundingClientRect();
      const newRect = headNew?.getBoundingClientRect();
      return {
        brainDisplay: brain ? getComputedStyle(brain).display : null,
        brainOverlapsNew: Boolean(brainRect && newRect && brainRect.left < newRect.right - 1 && brainRect.right > newRect.left + 1),
        pillDir: pill ? getComputedStyle(pill).direction : null,
        busyText: busy?.textContent?.trim() || '',
        viewHref: viewLink?.getAttribute('href') || null,
      };
    });
    assert.equal(check.brainDisplay, 'block', 'mobile .bot-brain must be display:block so text-overflow:ellipsis works');
    assert.equal(check.brainOverlapsNew, false, 'mobile .bot-brain must not overflow behind the + button');
    assert.equal(check.pillDir, 'ltr', '.bot-model-pill must be LTR so English model names truncate at the end');
    assert.match(check.busyText, /חושב/, `expected Hebrew Thinking label, got: ${check.busyText}`);
    assert.equal(check.viewHref, '/view/0123456789abcdefABCDEF/L3RtcC9ib29r/page%201.html', 'signed /view/ markdown link in bot reply must render clickable');
  } finally {
    await browser.close();
  }
});

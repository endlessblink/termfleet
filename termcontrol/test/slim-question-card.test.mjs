// S2.98 (Noam R-26071 / R-26078 / R-26082, mockup approved 10 Nov: docs/design/terminal-question-card-2026-11-10/mockup.html).
// His real question from the Freelance Desk helper: the card showed background and a file path as a numbered list, the question
// last and cut off, and far too much text. Now: one question, full-width choices with their words, the rest behind "Why?".
import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = path.resolve('.'), shots = process.env.TC_SHOTS_DIR || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the terminal question card shows the question, whole choices, and folds the background behind Why', { timeout: 150000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-card-')); for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 8700 + Math.floor(Math.random() * 200), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    for (const [name, width] of [['desk', 1100], ['phone', 390]]) {
      const p = await (await browser.newContext({ viewport: { width, height: 760 }, hasTouch: width < 500, isMobile: width < 500 })).newPage();
      const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
      await p.goto(base + '/');
      await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
      await p.waitForFunction(() => document.querySelector('.fleet-tabs') && window.__tc?.mountAsk, null, { timeout: 20000, polling: 250 });
      const info = await p.evaluate(() => {
        const ask = { id: 'a1', kind: 'question', async: true, customAnswerSupported: true, header: '', detail: '', questionIndex: 0, questionCount: 1,
          title: 'The repair is prepared and passes 75 focused checks; evidence: /media/x/data/my-projects/ai-development/bots+automation/freelance-desk/.worktrees/desk-thread-memory-20261104/docs/reviews/desk-context-recovery-20261110.md. Your repository’s one-owner freeze requires an identified release owner, while another automatic release is active. Which terminal should own integration and release of this repair?',
          options: [{ key: '1', label: 'Make this helper the sole owner after the active release finishes', detail: '' }, { key: '2', label: 'Keep the existing Desk owner; I will identify it', detail: '' }] };
        document.querySelector('main').innerHTML = '';
        window.__tc.mountAsk('pane-x', ask, () => {});
        const box = document.querySelector('.askbox'), buttons = [...box.querySelectorAll('.opts button')], why = box.querySelector('.ask-why'), other = box.querySelector('.typeinstead');
        const opts = box.querySelector('.opts').getBoundingClientRect();
        return { q: box.querySelector('.ask-q')?.innerText, steps: box.querySelectorAll('.ask-steps').length, labels: buttons.map((b) => b.innerText.trim()),
          full: buttons.every((b) => Math.abs(b.getBoundingClientRect().width - opts.width) < 2), sameBorder: new Set(buttons.map((b) => getComputedStyle(b).borderColor)).size === 1,
          whyOpen: why.open, whyText: why.querySelector('p').textContent, pathTitle: why.querySelector('.ask-path')?.title, other: other.innerText, otherShown: getComputedStyle(other).display !== 'none',
          overflow: document.documentElement.scrollWidth > innerWidth };
      });
      assert.equal(info.q, 'Which terminal should own integration and release of this repair?', 'the question is the one line on top, whole');
      assert.equal(info.steps, 0, 'nothing is split into numbered lines');
      assert.deepEqual(info.labels, ['Make this helper the sole owner after the active release finishes', 'Keep the existing Desk owner; I will identify it']);
      assert.ok(info.full && info.sameBorder, 'the choices are full-width and equal');
      assert.equal(info.whyOpen, false, 'the background is folded until asked for');
      assert.match(info.whyText, /passes 75 focused checks; evidence: desk-context-recovery-20261110\.md\. Your repository/);
      assert.match(info.pathTitle, /^\/media\/x\/.*desk-context-recovery-20261110\.md\.$/, 'the full path stays on hover');
      assert.equal(info.other, 'Other answer'); assert.ok(info.otherShown, 'an own answer is offered for a question asked without stopping');
      assert.equal(info.overflow, false, `${name}: nothing spills sideways`);
      assert.deepEqual(errors, []);
      if (shots) { await p.locator('.askbox').screenshot({ path: `${shots}/card-${name}.png` }); await p.locator('.ask-why summary').click(); await wait(150); await p.locator('.askbox').screenshot({ path: `${shots}/card-${name}-why.png` }); }
    }
  } finally { await browser.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('the split rule: the question is the part ending with a question mark; a plain or one-sentence text stays whole', async () => {
  const src = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const found = /function splitAsk\(text\)\{[\s\S]*?\n\}/.exec(src);
  assert.ok(found, 'the card has the split rule');
  const body = found[0];
  const splitAsk = new Function(`${body}; return splitAsk;`)();
  assert.deepEqual(splitAsk('Short question?'), { q: 'Short question?', why: '' });
  assert.deepEqual(splitAsk('Create a new key and save it.'), { q: 'Create a new key and save it.', why: '' });
  assert.deepEqual(splitAsk('The repair is ready. Another release is running. Who should release it?'), { q: 'Who should release it?', why: 'The repair is ready. Another release is running.' });
  assert.deepEqual(splitAsk('Two ways exist. Should I use the first? It is faster.'), { q: 'Should I use the first? It is faster.', why: 'Two ways exist.' });
});

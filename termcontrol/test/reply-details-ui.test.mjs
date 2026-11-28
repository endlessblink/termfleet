// Noam 2026-10-23 (R-353, "המסך הזה לא כלכך עוזר לי"): a per-item table in a bot reply does not help.
// The reply stays plain; the per-item list waits under a collapsed Details toggle, on the PC and the phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { openBotChat } from './fixtures/bot-chat-page.mjs';

const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
const bots = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');

test('the bot view carries the per-reply item list', () => {
  assert.match(server, /view\.details = replyDetails\(view\.messages, itemsView\(\{ source: `bot:\$\{view\.bot\.id\}`/);
});

// S2.99 (Noam 10 Nov, by button): the fold under every reply was removed; his requests stay tracked behind the
// scenes. The two source checks of that fold (drawn collapsed, stays open on repaint) went with it. What is left
// to guard is that the fold does not come back while the server still carries the list.
test('a bot reply no longer shows a Details fold, even when the server sends its item list', async () => {
  const browser = await chromium.launch();
  try {
    const { page, errors } = await openBotChat(browser, {
      messages: [{ id: 'r1', role: 'bot', at: 1, text: 'Two things were finished.' }],
      details: { r1: [{ id: 'R-7', words: 'make the list shorter', did: 'Shortened the list', evidence: 'checked on the phone', status: 'done' }] },
    });
    await page.getByText('Two things were finished.').first().waitFor();
    assert.equal(await page.locator('.reply-details').count(), 0);
    assert.doesNotMatch(await page.locator('.bot-feed').innerText(), /R-7|make the list shorter/, 'no per-item list on his screen');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the toggle is a 44px tap target and wraps on a phone', () => {
  assert.match(html, /\.reply-details>summary\{[^}]*min-height:44px/);
  assert.match(html, /\.reply-details li\{[^}]*overflow-wrap:anywhere/);
});

test('bots are told to answer in plain sentences, not with a per-item table', () => {
  assert.doesNotMatch(bots, /per-item table/);
  assert.match(bots, /1-3 plain sentences[^']*No item ids, no quoted words, no table/);
});

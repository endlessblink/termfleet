import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

// S2.88 — a terminal question with no buttons has a working answer path: his words go to the bot.
const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');

test('an option-less terminal question card carries an answer box, not only a terminal link', () => {
  assert.match(html, /m\.kind==='question'\?`<form class="term-ask-via-bot">/);
  // S2.161 decision A: the card can sit in the conversation or in the waiting sheet, so it is wired through inCards (both).
  assert.match(html, /inCards\('\.term-ask-via-bot'\)/);
});

test('the answer goes to the bot as a normal message naming the terminal and its question', () => {
  const wired = html.slice(html.indexOf("inCards('.term-ask-via-bot')"));
  assert.match(wired.slice(0, 1400), /fetch\('\/api\/bot\/send'/);
  assert.match(wired.slice(0, 1400), /m\.label/);
});

test('the page script still parses', () => {
  const scripts = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const biggest = scripts.sort((a, b) => b.length - a.length)[0];
  assert.doesNotThrow(() => transformSync(biggest, { loader: 'js' }));
});

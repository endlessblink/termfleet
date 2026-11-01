// Noam 2026-11-01 (R-21602): "I talk to it in hebrew and it writes in english".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { languageOf, replyLanguageProblem } from '../bridge/reply-language.mjs';
import { replyHint as languageHint } from '../bridge/reply-contract.mjs';
import { Bots } from '../bridge/bots.mjs';

test('language is read from his letters, ignoring code, links and ids', () => {
  assert.equal(languageOf('אני רוצה שהתיקון יהיה בפרודקשן'), 'he');
  assert.equal(languageOf('please make the fix live in production'), 'en');
  assert.equal(languageOf('תקן בבקשה את הכתובת https://example.com/aaaaaaaaaaaaaaaaaaaa commit 5859a2e9'), 'he');
  assert.equal(languageOf('ok'), null);
});

test('an English reply to a Hebrew message is a problem; Hebrew, short and English-to-English are not', () => {
  const he = 'אני רוצה שהתיקון יהיה בפרודקשן';
  assert.match(replyLanguageProblem(he, 'The website agent is working on this now. It is checking the site and both domains.'), /Hebrew/);
  assert.equal(replyLanguageProblem(he, 'הסוכן עובד על זה עכשיו. הוא בודק את האתר ושני הדומיינים.'), '');
  assert.equal(replyLanguageProblem(he, 'בסדר, `npm test` עבר.'), '');
  assert.equal(replyLanguageProblem(he, 'Done.'), '');
  assert.equal(replyLanguageProblem('please fix it', 'The website agent is working on this now. It is checking the site.'), '');
});

test('the turn is told to answer in Hebrew when he wrote Hebrew', () => {
  assert.match(languageHint('אני רוצה שהתיקון יהיה בפרודקשן'), /Hebrew/);
  assert.equal(languageHint('hello there my friend'), '');
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('an English reply to a Hebrew message is held and rewritten once, and only the Hebrew reply shows', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-lang-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const replies = ['The website agent is working on this now. It is checking the site and both domains and preparing the redirects.', 'הסוכן של האתר עובד על זה עכשיו. הוא בודק את האתר ואת שני הדומיינים.'];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-lang-bots-')), notify: () => {}, run: async (r, t) => { prompts.push(String(t)); return { text: replies[Math.min(prompts.length - 1, 1)] }; } });
  const { bot } = bots.create({ name: 'Lang', cwd: os.tmpdir() });
  bots.send(bot.id, 'אני רוצה שהתיקון יהיה בפרודקשן', { owner: true });
  for (let i = 0; i < 800 && (bots.running.has(bot.id) || !prompts.length); i++) await wait(5);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /Reply contract[\s\S]*Hebrew/);
  assert.match(prompts[1], /Hebrew/);
  const shown = bots.messages(bot.id).filter((m) => m.role === 'bot').map((m) => m.text);
  assert.deepEqual(shown, [replies[1]]);
});

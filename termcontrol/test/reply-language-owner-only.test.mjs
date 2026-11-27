// TF-225 (coach chat, 27 Nov ~10:00, his screenshot 13:40): he speaks Hebrew with the coach, a routine sent its English
// instruction, and the coach answered "About: ... Next: ..." in English. The reply language must follow what HE typed, never a
// routine's or the system's row, which are stored as operator rows too.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (bots, id, prompts, n) => { for (let i = 0; i < 1600 && (bots.running.has(id) || prompts.length < n); i++) await wait(5); };

test('after his Hebrew messages, an English routine instruction is answered in Hebrew (TF-225)', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-lang-owner-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const english = 'About: animations waiting for review. I could not count them because the review file is missing. Next: I will look for it.';
  const hebrew = 'לגבי: אנימציות שמחכות לבדיקה. לא הצלחתי לספור אותן כי קובץ הבדיקה חסר. הבא: אחפש אותו.';
  const replies = ['קיבלתי, אני כאן.', english, hebrew];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-lang-owner-bots-')), notify: () => {},
    run: async (r, t) => { prompts.push(String(t)); return { text: replies[Math.min(prompts.length - 1, replies.length - 1)] }; } });
  const { bot } = bots.create({ name: 'Coach', cwd: os.tmpdir() });
  bots.send(bot.id, 'שלום, מה המצב עם האנימציות?', { owner: true });
  await settle(bots, bot.id, prompts, 1);
  // The routine's instruction arrives the way server.mjs sends it: bots.send(id, text), not typed by him.
  bots.send(bot.id, 'Animation reminder for Noam (his request #54). Read-only count: grep -c pending /home/x/review.md and report how many wait.');
  await settle(bots, bot.id, prompts, 2);
  assert.ok(prompts.length >= 2, 'the routine turn ran');
  assert.match(prompts[1], /Hebrew/, 'the routine turn is told to answer in his language, Hebrew');
  const shown = bots.messages(bot.id).filter((m) => m.role === 'bot').map((m) => m.text);
  assert.ok(!shown.includes(english), 'the English answer never shows in his Hebrew chat');
});

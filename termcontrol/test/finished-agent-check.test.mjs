// Noam 2026-11-01 (R-21562/63): "this is useless!!! it should check and then write". Chosen: always check when an agent finishes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function make() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-fin-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-fin-bots-')), notify: () => {}, run: async (r, t) => { prompts.push(String(t)); return { text: 'The drafts were not created: 0 of 15. I am looking into why.' }; } });
  return { bots, prompts };
}
test('a quiet wake costs one bot turn, shows no extra row, and the bot answers with its finding', async () => {
  const { bots, prompts } = make();
  const { bot } = bots.create({ name: 'Checker', cwd: os.tmpdir() });
  bots.wake(bot.id, 'check the result', 'helper-finished', { quiet: true });
  for (let i = 0; i < 600 && (bots.running.has(bot.id) || !prompts.length); i++) await wait(5);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /check the result/);
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'event').length, 0);
  assert.ok(bots.messages(bot.id).some((m) => m.role === 'bot' && /0 of 15/.test(m.text)));
});
test('when a started agent finishes, the bot is woken to check it (rule helper-finished) and no canned line is posted', async () => {
  const { bots } = make();
  const { bot } = bots.create({ name: 'Checker', cwd: os.tmpdir() });
  bots.append(bot.id, { role: 'operator', text: 'draft the fifteen posts', at: 1000 });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'drafts', at: 2000 }]));
  const woke = [];
  bots.wake = (id, text, rule) => { woke.push({ id, text, rule }); return { ok: true }; };
  const seen = new Map();
  const look = (turn) => checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn }], readAsk: async () => null, answer: async () => ({}) });
  await look('working');
  assert.equal(woke.length, 0, 'not while it is still working');
  await look('idle');
  assert.equal(woke.length, 1, 'woken once');
  assert.equal(woke[0].id, bot.id);
  assert.equal(woke[0].rule, 'helper-finished');
  assert.match(woke[0].text, /has finished\. Read its result/);
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'bot').length, 0, 'nothing is said in the bot\'s name until it has checked');
});

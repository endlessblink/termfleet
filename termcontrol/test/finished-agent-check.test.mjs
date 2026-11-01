// Noam 2026-11-01 (R-21562/63): "this is useless!!! it should check and then write". Chosen: always check when an agent finishes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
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
test('the completion handler wakes the bot (rule helper-finished) and posts no canned line', () => {
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  const at = src.indexOf("identity.kind === 'completion') {\n      try {\n        const helper");
  const block = src.slice(at, at + 1400);
  assert.match(block, /automaticOpen\?\.\(\) === true\) this\.wake\(id,[\s\S]*'helper-finished', \{ quiet: true \}\)/);
  assert.doesNotMatch(block, /plainHelperUpdate/);
});

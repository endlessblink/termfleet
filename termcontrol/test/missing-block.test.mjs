import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { readMissingBlocks } from '../bridge/prompt-record.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function make(replies) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wo-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wo-bots-')), notify: () => {}, run: async (r, t) => { prompts.push(String(t)); return { text: replies[Math.min(prompts.length - 1, replies.length - 1)] }; } });
  return { bots, prompts };
}
const settle = async (bots, id, n, prompts) => { for (let i = 0; i < 600 && (bots.running.has(id) || prompts.length < n); i++) await wait(5); };

const REQUEST = 'install the faster search and get me the results';
test('S2.23: a reply to a new request that has no done-when block is recorded as missing', async () => {
  const { bots, prompts } = make(['On it, no block here.', 'ok']);
  const { bot } = bots.create({ name: 'Missing', cwd: os.tmpdir() });
  bots.send(bot.id, REQUEST, { owner: true });
  await settle(bots, bot.id, 1, prompts); await wait(60);
  const rows = readMissingBlocks(bots.folder(bot.id));
  assert.equal(rows.length, 1); assert.equal(rows[0].block, 'done-when');
});
test('S2.23: a reply that carries the block is not counted, and the work still goes on', async () => {
  const { bots, prompts } = make(['Starting.\n[done-when]\n- tool installed\n[/done-when]', 'ok']);
  const { bot } = bots.create({ name: 'Present', cwd: os.tmpdir() });
  bots.send(bot.id, REQUEST, { owner: true });
  await settle(bots, bot.id, 1, prompts); await wait(60);
  assert.equal(readMissingBlocks(bots.folder(bot.id)).length, 0);
  assert.equal(bots.read(bot.id).workOrder?.state, 'confirmed');
});

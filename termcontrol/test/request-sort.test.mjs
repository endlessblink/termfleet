// Noam 2026-11-01 (R-21477): hand the old queue to an agent that keeps what is still relevant and clears the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function make(reply) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-sort-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-sort-bots-')), notify: () => {}, run: async (r, text) => { prompts.push(String(text)); return { text: reply }; } });
  return { bots, prompts };
}
const settle = async (bots, id) => { for (let i = 0; i < 600 && bots.running.has(id); i++) await wait(5); };

test('the bot reviews the old list; ids it keeps stay, the rest are cleared, and the keep line is not shown', async () => {
  const { bots, prompts } = make('Reviewed. [keep: R-2]\nR-2 is still open and I am starting it.');
  const { bot } = bots.create({ name: 'Sorter', cwd: os.tmpdir() });
  const applied = [];
  bots.sortApplied = (id, kept, all) => applied.push({ id, kept, all });
  const sent = bots.sortRequests(bot.id, [{ id: 'R-1', text: 'old one', at: 1 }, { id: 'R-2', text: 'still needed', at: 2 }, { id: 'R-3', text: 'stale', at: 3 }]);
  assert.equal(sent.ok, true);
  await settle(bots, bot.id);
  assert.match(prompts[0], /R-1[\s\S]*R-2[\s\S]*R-3/);
  assert.match(prompts[0], /\[keep:/);
  assert.deepEqual(applied, [{ id: bot.id, kept: ['R-2'], all: ['R-1', 'R-2', 'R-3'] }]);
  const shown = bots.messages(bot.id).filter((m) => m.role === 'bot').map((m) => m.text).join('\n');
  assert.doesNotMatch(shown, /\[keep:/);
  assert.match(shown, /starting it/);
});

test('a reply without a keep line clears nothing', async () => {
  const { bots } = make('I looked but could not decide.');
  const { bot } = bots.create({ name: 'Sorter2', cwd: os.tmpdir() });
  let called = 0; bots.sortApplied = () => { called++; };
  bots.sortRequests(bot.id, [{ id: 'R-1', text: 'x', at: 1 }]);
  await settle(bots, bot.id);
  assert.equal(called, 0);
});

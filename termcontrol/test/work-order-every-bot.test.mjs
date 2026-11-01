// Noam 2026-11-02 (R-21975): "I fear that you wont add this to all bots and future bots" - Work Orders are the default for every bot, old and new; only an explicit false turns them off.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workOrdersOn } from '../bridge/work-order.mjs';
import { Bots } from '../bridge/bots.mjs';
test('every bot has Work Orders unless it is explicitly turned off', () => {
  assert.equal(workOrdersOn({}), true);
  assert.equal(workOrdersOn({ workOrders: true }), true);
  assert.equal(workOrdersOn({ workOrders: false }), false);
  assert.equal(workOrdersOn(null), false);
});
test('a brand-new bot, with no flag set, gets the done-when step on its first real request', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-woe-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}'); fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-woe-bots-')), notify: () => {}, run: async (r, t) => { prompts.push(String(t)); return { text: 'ok' }; } });
  const { bot } = bots.create({ name: 'Newbie', cwd: os.tmpdir() });
  bots.send(bot.id, 'install the faster search and get me the results', { owner: true });
  for (let i = 0; i < 600 && (bots.running.has(bot.id) || !prompts.length); i++) await new Promise((r) => setTimeout(r, 5));
  assert.match(prompts[0], /\[Work Order\] This is a real request/);
});

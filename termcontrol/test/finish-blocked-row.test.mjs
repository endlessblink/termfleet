// Noam 2026-11-02 (R-21927, R-21941): a finished or blocked terminal agent must reach him and its bot without a model turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents, blockedLine } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';
const M = 60_000;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-fb-'));
function setup() {
  const bots = new Bots({ dir: tmp(), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  const t0 = 1_000_000_000_000;
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'Home storage view', at: t0, name: 'Codex' }]));
  const woke = [];
  bots.wake = (id, text, why) => { woke.push({ text, why }); return { ok: true }; };
  return { bots, bot, woke, t0, seen: new Map() };
}
const rows = (bots, bot) => bots.messages(bot.id).filter((m) => m.role === 'event' && m.system);
test('blockedLine reads the agent\'s own plain "blocked on" sentence', () => {
  assert.match(blockedLine('Blocked on a config file outside my writable roots'), /outside my writable roots/);
  assert.equal(blockedLine('Timing the scan'), null);
});
test('a finished agent gets one system row with its own last line, and its bot is woken with that text', async () => {
  const { bots, bot, woke, t0, seen } = setup();
  const look = (now, turn, task) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', provider: 'claude', turn, statedTask: task }], readAsk: async () => null });
  await look(t0 + M, 'working', 'Scanning the disk'); await look(t0 + 2 * M, 'idle', 'Accessible scan finished in 16m, saved results');
  await look(t0 + 3 * M, 'idle', 'Accessible scan finished in 16m, saved results');
  const r = rows(bots, bot);
  assert.equal(r.length, 1);
  assert.match(r[0].text, /finished · Accessible scan finished in 16m/);
  assert.match(woke.find((w) => w.why === 'helper-finished').text, /Accessible scan finished in 16m/);
});
test('an agent that says it is blocked gets a blocked row and its bot is told the exact text, once', async () => {
  const { bots, bot, woke, t0, seen } = setup();
  const look = (now, task) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', provider: 'codex', turn: 'working', statedTask: task }], readAsk: async () => null });
  await look(t0 + M, 'Blocked on a config file outside my writable roots'); await look(t0 + 2 * M, 'Blocked on a config file outside my writable roots');
  const r = rows(bots, bot);
  assert.equal(r.length, 1);
  assert.match(r[0].text, /blocked · Blocked on a config file outside my writable roots/);
  const w = woke.filter((x) => x.why === 'helper-blocked');
  assert.equal(w.length, 1);
  assert.match(w[0].text, /outside my writable roots/);
  assert.match(w[0].text, /way around/i);
});

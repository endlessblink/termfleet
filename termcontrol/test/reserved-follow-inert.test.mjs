import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';

// S2.39: a follow reserved before an ask sends input must not report a finish for an agent that has not been given the work.
test('a reserved follow on an idle agent writes no finished row and wakes nobody', async () => {
  const bots = new Bots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-reserved-')), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  const now = Date.now();
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([
    { paneId: 'terminal-r', task: 'about to be asked', followed: true, at: now, reserved: { delivery: 'D-0000000a', at: now } }]));
  const woke = [];
  bots.wake = (id, text) => { woke.push(text); return { ok: true }; };
  for (let i = 0; i < 2; i++) await checkBotEvents({ bots, seen: new Map(), now, panes: [{ id: 'terminal-r', turn: 'idle' }], readAsk: async () => null, answer: async () => ({}) });
  assert.equal(bots.messages(bot.id).filter(m => m.pane === 'terminal-r' && m.system).length, 0, 'no finished row');
  assert.equal(woke.length, 0, 'no wake');
});

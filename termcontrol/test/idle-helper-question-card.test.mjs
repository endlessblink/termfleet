import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';

function setup() {
  const bots = new Bots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-idleq-')), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'income review' }]));
  const woke = [];
  bots.wake = (id, text) => { woke.push(text); return { ok: true }; };
  return { bots, bot, woke };
}

test('S2.57: a question an IDLE Codex helper left open reaches the owning chat as a card and wakes the bot', async () => {
  const { bots, bot, woke } = setup();
  const ask = { id: 'ask-key', kind: 'question', title: 'Create a new RiseUp key and save it in Doppler', options: [] };
  await checkBotEvents({ bots, seen: new Map(), now: 1000, panes: [{ id: 'terminal-h', provider: 'codex', turn: 'idle' }], readAsk: async () => ask });
  const cards = bots.messages(bot.id).filter((m) => m.role === 'terminal-ask');
  assert.equal(cards.length, 1, 'one card for the helper\'s open question');
  assert.match(cards[0].text, /RiseUp key/);
  assert.ok(woke.some((w) => /waiting for Noam/.test(w)), 'the bot is told');
});
test('S2.57: an idle helper with no open question gets no card', async () => {
  const { bots, bot } = setup();
  await checkBotEvents({ bots, seen: new Map(), now: 1000, panes: [{ id: 'terminal-h', provider: 'codex', turn: 'idle' }], readAsk: async () => null });
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'terminal-ask').length, 0);
});

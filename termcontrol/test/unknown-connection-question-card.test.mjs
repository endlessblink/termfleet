import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';

// S2.74/S2.71 (Noam R-25437, 8 Nov): the Income-Zen Codex helper asked for the account balances, its turn ended
// and its header read "Connection unknown". The sweep only read the helper's record while its state was
// waiting or idle, so the open question never became a card. The record does not depend on the connection.
function setup() {
  const bots = new Bots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-unkq-')), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'income review' }]));
  const woke = [];
  bots.wake = (id, text) => { woke.push(text); return { ok: true }; };
  return { bots, bot, woke };
}
const ask = { id: 'ask-balances', kind: 'question', title: 'What are the current Yahav and Pepper balances?', options: [] };

for (const [label, pane] of [
  ['connection unavailable', { id: 'terminal-h', provider: 'codex', turn: 'idle', connection: 'unavailable' }],
  ['provider presence unknown', { id: 'terminal-h', provider: 'codex', turn: 'idle', providerPresence: { state: 'unknown' } }],
]) {
  test(`a Codex helper whose ${label} still gets its open question as a card`, async () => {
    const { bots, bot, woke } = setup();
    await checkBotEvents({ bots, seen: new Map(), now: 1000, panes: [pane], readAsk: async () => ask });
    const cards = bots.messages(bot.id).filter((m) => m.role === 'terminal-ask');
    assert.equal(cards.length, 1, 'one card for the open question');
    assert.match(cards[0].text, /Yahav/);
    assert.ok(woke.some((w) => /waiting for Noam/.test(w)), 'the bot is told');
  });
}

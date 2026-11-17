// Noam 2026-11-01 (R-21846): "this is also a systemic failure of what I asked of it" - the bot restricted installs he never restricted and judged the result against its own plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';
import { brainBrief as standingBrief } from '../bridge/bots.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-fid-'));
function setup() {
  const bots = new Bots({ dir: tmp(), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  bots.append(bot.id, { role: 'operator', text: 'research faster tools, install them and measure how much quicker the scan is', at: 1000 });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'scan', at: 2000 }]));
  const woke = [];
  bots.wake = (id, text, kind) => { woke.push(text); return { ok: true }; };
  return { bots, bot, woke };
}
test('the words Noam used for a piece of work are found from the hand-off time', () => {
  const { bots, bot } = setup();
  bots.append(bot.id, { role: 'operator', text: 'a later unrelated message', at: 9000 });
  assert.equal(bots.askedWords(bot.id, 2000), 'research faster tools, install them and measure how much quicker the scan is');
});
test('when an agent finishes the bot is told to check the result against his own words, including what is not done', async () => {
  const { bots, woke } = setup();
  const seen = new Map();
  await checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'working' }], readAsk: async () => null, answer: async () => ({}) });
  await checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', turn: 'idle' }], readAsk: async () => null, answer: async () => ({}) });
  assert.match(woke[0], /against Noam's own words for this work \("research faster tools, install them and measure/);
  assert.match(woke[0], /anything he asked for that is not done/);
});
test('the standing rules forbid invented limits and make his words the yardstick', () => {
  // Checked where the rules act: the brief a bot is given forbids invented limits, and the wake a bot gets when an
  // agent finishes names his own words as the yardstick (the test above reads that wake itself).
  assert.match(standingBrief({ id: 'aaaaaaaaaaaa', name: 'Fixture', provider: 'claude', cwd: '/tmp' }), /Never add limits Noam did not ask for/);
  const { woke } = setup();
  assert.deepEqual(woke, [], 'nothing is sent to the bot before an agent finishes');
});

// Noam 2026-11-01 (R-21839/R-21832): "those that got stuck or unclear shouldnt be there and should be solved automatically".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';
import { isPlainPurpose } from '../app/housekeeping.mjs';
const M = 60_000;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-ol-'));
function setup(startedMinutesAgo) {
  const dir = tmp();
  const bots = new Bots({ dir, run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'scan the disk', at: Date.now() - startedMinutesAgo * M }]));
  // five past runs of about 10 minutes, as completion events with starts in helpers.json
  const other = bots.create({ name: 'Other', cwd: os.tmpdir() }).bot;
  const starts = [], events = {};
  for (let i = 0; i < 5; i++) { starts.push({ paneId: 'p' + i, at: 1_000_000 }); events['e' + i] = { identity: { kind: 'completion', paneId: 'p' + i }, at: 1_000_000 + 10 * M }; }
  fs.writeFileSync(path.join(bots.folder(other.id), 'helpers.json'), JSON.stringify(starts));
  const ob = bots.read(other.id); ob.helperEvents = events; bots.write(ob);
  const woke = [];
  bots.wake = (id, text, kind) => { woke.push({ text, kind }); return { ok: true }; };
  return { bots, woke };
}
const look = (bots, seen) => checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', provider: 'claude', turn: 'working' }], readAsk: async () => null, answer: async () => ({}) });

test('a process running over twice its usual time (and 30+ minutes) wakes its bot once to decide, and never asks Noam', async () => {
  const { bots, woke } = setup(45);
  const seen = new Map();
  await look(bots, seen); await look(bots, seen);
  assert.equal(woke.filter((w) => /has been working for 45 minutes/.test(w.text)).length, 1);
  assert.match(woke[0].text, /Do not ask Noam to do anything/);
});
test('a normal-length run is left alone', async () => {
  const { bots, woke } = setup(12);
  await look(bots, new Map());
  assert.equal(woke.length, 0);
});
test('a headline that is just the agent name is not a purpose', () => {
  assert.equal(isPlainPurpose('Home storage view', 'Home storage view'), false);
  assert.equal(isPlainPurpose('Scan the hidden folders for big space users', 'Home storage view'), true);
});

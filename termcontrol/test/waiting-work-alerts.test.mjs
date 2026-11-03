import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';

const paneId = 'terminal-h', start = 1793641615509, alertAt = 1793745667454;
function fixture(t, items = [{ id: 'R-1', where: paneId, status: 'waiting' }]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-waiting-alerts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bots = new Bots({ dir, fill: () => null, run: async () => ({ text: '' }) });
  const { bot } = bots.create({ name: 'Private alert fixture', cwd: dir });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId, at: start, task: 'original request' }]));
  // Three real-shaped completed records supply the same eight-minute baseline.
  for (let i = 0; i < 3; i++) {
    const folder = path.join(dir, `history-${i}`); fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'helpers.json'), JSON.stringify([{ paneId: 'done', at: start }]));
    fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify({ helperEvents: { one: { identity: { kind: 'completion', paneId: 'done' }, at: start + 8 * 60000 } } }));
  }
  const wakes = [];
  bots.wake = (_id, text) => { wakes.push(text); return { ok: true }; };
  bots.openWork = () => { if (items instanceof Error) throw items; return items; };
  const look = (overrides = {}, seen = new Map(), now = alertAt) => checkBotEvents({ bots, seen, now,
    panes: [{ id: paneId, provider: 'claude', turn: 'idle', producing: true, statedTask: 'Waiting for owner', ...overrides }],
    readAsk: async () => null, notify: () => {} });
  const elapsed = () => ({ wakes: wakes.filter(text => /has been working for/.test(text)),
    rows: bots.messages(bot.id).filter(row => /running \d+ min/.test(row.text || '')) });
  return { look, elapsed };
}

test('recorded1734-minute idle/waiting inputs never emit elapsed work, including fresh sweep memory', async t => {
  const f = fixture(t, [{ id: 'R-1', where: paneId, status: 'waiting' }, { id: 'R-2', where: 'another-pane', status: 'partial' }]);
  for (let i = 0; i < 3; i++) await f.look({}, new Map(), alertAt + i * 600000);
  assert.deepEqual(f.elapsed(), { wakes: [], rows: [] });
});

for (const [name, overrides, items] of [
  ['genuinely active turn despite waiting assignments', { turn: 'working' }, undefined],
  ['pending tool despite idle label', { pendingTools: true }, undefined],
  ['unknown turn', { turn: undefined }, undefined],
  ['mixed waiting and actionable work', {}, [{ where: paneId, status: 'waiting' }, { where: paneId, status: 'partial' }]],
  ['empty assignment inventory', {}, []],
  ['unavailable assignment inventory', {}, new Error('private fixture unavailable')],
]) test(`${name} retains elapsed-work alerts`, async t => {
  const f = fixture(t, items); await f.look(overrides);
  assert.equal(f.elapsed().wakes.length, 1);
  assert.match(f.elapsed().wakes[0], /working for 1734 minutes.*about 8/);
  assert.equal(f.elapsed().rows.length, 1);
});

test('actual work resuming after an idle waiting gate still alerts', async t => {
  const f = fixture(t), seen = new Map();
  await f.look({}, seen);
  assert.equal(f.elapsed().wakes.length, 0);
  await f.look({ turn: 'working' }, seen, alertAt + 60000);
  assert.equal(f.elapsed().wakes.length, 1);
});

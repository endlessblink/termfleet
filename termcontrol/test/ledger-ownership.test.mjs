// The ledger's hand-off rows say who holds an item and under which mark. Did it arrive, is it finished: the delivery and hand-off
// entries with that mark say so, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkStalls } from '../bridge/watchdog.mjs';
import { leftOpen } from '../bridge/bot-events.mjs';
import { linkObservedHelper } from '../bridge/helper-link.mjs';

const M = 60_000, MARK = 'D-000000aa';
function setup(t, state) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-lo-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(dir, f));
  const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, notify: () => {}, checks: { home: dir, socket: '/no' }, run: async () => ({ text: 'x' }) }), { bot } = bots.create({ name: 'Ledger', cwd: dir });
  bots.requirementsDir = path.join(dir, 'req'); fs.mkdirSync(bots.requirementsDir);
  const at = Date.now() - 90 * M, rows = [{ e: 'capture', id: 'R-1', n: 1, msgId: 'm', words: 'check the labels', source: `bot:${bot.id}`, project: 'x', at, topics: [] }, { e: 'assign', id: 'R-1', pane: 'p1', delivery: MARK, at: at + 1, by: 'b' }];
  fs.writeFileSync(path.join(bots.requirementsDir, 'ledger.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  bots.drain = () => {};
  if (state) { bots.noteDelivery?.(bot.id, { state: 'asked', delivery: MARK, pane: 'p1', provider: 'claude', owes: true, task: 'labels' }); if (state !== 'asked') bots.deliveries?.set(bot.id, MARK, state, { reason: 'why' }); }
  const items = [{ id: 'R-1', status: 'assigned', words: 'check the labels', source: `bot:${bot.id}`, at, assigned: [{ pane: 'p1', delivery: MARK, at: at + 1 }] }], panes = [{ id: 'p1', turn: 'working', alive: true, provider: 'claude', sessionId: 's', updatedAt: Date.now() - 45 * M }];
  return { bots, id: bot.id, items, panes, stalls: () => checkStalls({ bots, panes, items, flagged: new Map(), lastAt: () => Date.now() - 45 * M }).filter((f) => f.kind === 'item').length,
    open: () => bots.openWork(bot.id)[0], left: () => /1 unfinished request was assigned/.test(leftOpen(bots, bot.id, 'p1')), link: () => linkObservedHelper({ botId: bot.id, requestId: 'R-1', paneId: 'p1' }, { items, panes, bots }).ok };
}
test('a message that never arrived is nobody\'s unfinished work, for every reader; received, unverified and older ones are', (t) => {
  for (const state of ['asked', 'typed', 'held', 'refused', 'lost']) { const f = setup(t, state); assert.deepEqual([f.stalls(), f.left(), f.link(), f.open().arrival], [0, false, false, state], state); }
  for (const state of ['received', 'unverified']) { const f = setup(t, state); assert.deepEqual([f.stalls(), f.left(), f.link(), f.open().arrival], [1, true, true, state], state); }
  const old = setup(t, null); assert.deepEqual([old.stalls(), old.left(), old.link(), old.open().arrival], [1, true, true, null], 'a row from before the entries keeps its meaning');
});
test('finished work is not called forgotten', (t) => {
  const f = setup(t, 'received'); f.bots.handOffs.finish(f.id, 'p1', { by: 'screen' });
  assert.equal(f.stalls(), 0);
});
test('the ledger row carries the mark and no state of its own', () => {
  const src = fs.readFileSync(new URL('../../scripts/termfleet-team.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /:queued/); assert.match(src, /e: 'assign', id, pane: pane\.id, delivery, by:/);
});

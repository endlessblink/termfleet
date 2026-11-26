// TF-219 (Freelance-desk, 26 Nov morning: about ten sends to finished helpers were refused): for status, a terminal's work is the last
// hand-off the agent actually received. A send that was refused or lost, or that it has not received yet, creates no work, so finished
// work stays finished and a flicker on that terminal is not "still working".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';

const M = 60_000, pane = 'terminal-h';
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-srw-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, checks: { home: dir, socket: '/nonexistent' }, notify: () => {}, run: async () => ({ text: 'x' }) });
  bots.closing = true;
  const { bot } = bots.create({ name: 'Status', cwd: dir }), id = bot.id, t0 = Date.now() - 60 * M;
  fs.writeFileSync(path.join(bots.folder(id), 'helpers.json'), JSON.stringify([{ paneId: pane, task: 'checks', provider: 'codex', at: t0 }]));
  bots.handOffs.begin(id, { state: 'working', pane, task: 'checks' }); bots.handOffs.finish(id, pane, { by: 'record' });
  const woke = []; bots.wake = (...a) => { woke.push(a[1]); return { ok: true }; };
  const seen = new Map(), before = bots.messages(id).length;
  const look = (m, p) => checkBotEvents({ bots, seen, now: t0 + m * M, panes: [{ id: pane, provider: 'codex', alive: true, sessionId: 's', ...p }], readAsk: async () => null, answer: async () => ({}), closeCheck: () => [] });
  const said = () => bots.messages(id).slice(before).filter((r) => (r.role === 'event' && /· running \d+ min$/.test(r.text)) || r.role === 'stuck').map((r) => r.text);
  const send = (delivery) => bots.noteDelivery(id, { state: 'asked', delivery, pane, provider: 'codex', to: 'a helper', words: 'More work.', kind: 'send', owes: true, task: 'checks' });
  return { bots, id, look, said, woke, send };
}

for (const end of ['refused', 'lost', 'not received yet']) test(`a send to a finished helper that was ${end} creates no work: no "still working"`, async (t) => {
  const f = setup(t);
  assert.equal(f.send('D-0000aa01').ok, true);
  if (end === 'refused') f.bots.noteDelivery(f.id, { delivery: 'D-0000aa01', state: 'refused', reason: 'agent_input_provider_ambiguous_or_changed' });
  if (end === 'lost') f.bots.deliveries.set(f.id, 'D-0000aa01', 'lost', { reason: 'It was never seen.' });
  for (const [m, p] of [[6, { turn: 'idle', producing: true }], [12, { turn: 'idle' }], [20, { turn: 'idle', producing: true }], [40, { turn: 'working', stalledForMs: 30 * M }], [41, { turn: 'idle' }]]) await f.look(m, p);
  assert.deepEqual(f.said(), [], 'the finished work stays finished');
  assert.deepEqual(f.woke.filter((w) => /working for|no recorded activity/.test(w)), [], 'no wake about it');
});

test('a send the helper received is work again: it may be reported as working', async (t) => {
  const f = setup(t);
  f.send('D-0000aa02'); f.bots.deliveries.set(f.id, 'D-0000aa02', 'received');
  for (const m of [6, 12, 18]) await f.look(m, { turn: 'working' });
  assert.ok(f.said().length >= 1, 'received work is reported while it runs');
});

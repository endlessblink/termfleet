// S2.24: a bot's saved state is split into separate stores with one writer and atomic saves.
// Before it, everything sat in one bot.json that was rewritten whole on every save, and two commands rewrote that file
// from outside the bridge's lock, so a helper event or waiting message saved in between was erased.
// This file imports only what the old version also has, so on the old version it fails by its assertions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-stores-'));
const make = (dir) => new Bots({ dir, run: async () => ({ text: 'ok' }), fill: () => null });
const event = (n) => ({ state: 'observed', at: n, text: `helper ${n} finished`, queueText: `result ${n}`, identity: { kind: 'completion', paneId: `pane-${n}` } });
const order = { words: 'make the report', checks: [{ text: 'the report exists', met: false }] };
const raw = (dir, id, name) => fs.readFileSync(path.join(dir, id, name), 'utf8');

function seeded() {
  const dir = tmp(), bots = make(dir);
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const full = bots.read(bot.id);
  full.helperEvents = { e1: event(1), e2: event(2) };
  full.queued = ['a message that waits'];
  full.inflight = { text: 'the reply in progress', at: 5 };
  full.workOrder = order;
  assert.equal(bots.write(full), true);
  return { dir, bots, id: bot.id };
}

test('a restart reads back every helper event, waiting message, reply in progress and the Work Order', () => {
  const { dir, id } = seeded();
  const after = make(dir).read(id); // the new service
  assert.deepEqual(Object.keys(after.helperEvents), ['e1', 'e2']);
  assert.deepEqual(after.helperEvents.e2, event(2));
  assert.deepEqual(after.queued, ['a message that waits']);
  assert.deepEqual(after.inflight, { text: 'the reply in progress', at: 5 });
  assert.deepEqual(after.workOrder, order);
  assert.equal(after.name, 'Quill');
});

test('the settings file no longer carries the helper events, the waiting messages or the Work Order', () => {
  const { dir, id } = seeded();
  const settings = JSON.parse(raw(dir, id, 'bot.json'));
  assert.equal(settings.name, 'Quill');
  for (const moved of ['helperEvents', 'queued', 'workOrder']) assert.equal(moved in settings, false, `${moved} has its own store`);
  assert.deepEqual(settings.inflight, { text: 'the reply in progress', at: 5 }, 'the reply in progress stays where the desktop app reads it');
});

test('putting the settings file back from an older copy cannot erase a helper event or a waiting message', () => {
  const dir = tmp(), bots = make(dir);
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const file = path.join(dir, bot.id, 'bot.json');
  const olderCopy = fs.readFileSync(file, 'utf8');          // what an outside command read ...
  const full = bots.read(bot.id);
  full.helperEvents = { e1: event(1) };
  full.queued = ['a message that waits'];
  assert.equal(bots.write(full), true);                     // ... the bridge saves an event and a message meanwhile ...
  const stale = JSON.parse(olderCopy); stale.watches = [{ path: '/somewhere', head: null }];
  fs.writeFileSync(file, JSON.stringify(stale, null, 1));   // ... and the command writes its older copy back
  const after = make(dir).read(bot.id);
  assert.deepEqual(after.helperEvents, { e1: event(1) }, 'the helper event is still there');
  assert.deepEqual(after.queued, ['a message that waits'], 'the waiting message is still there');
  // and the next save keeps both
  assert.equal(bots.write({ ...bots.read(bot.id), job: 'writes reports' }), true);
  const saved = make(dir).read(bot.id);
  assert.equal(saved.job, 'writes reports');
  assert.deepEqual(saved.helperEvents, { e1: event(1) });
  assert.deepEqual(saved.queued, ['a message that waits']);
});

test('changing a setting does not rewrite the helper events', () => {
  const dir = tmp(), bots = make(dir);
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const full = bots.read(bot.id);
  full.helperEvents = Object.fromEntries(Array.from({ length: 400 }, (_, n) => [`e${n}`, { ...event(n), text: 'x'.repeat(500) }]));
  assert.equal(bots.write(full), true);
  assert.equal(bots.write({ ...bots.read(bot.id), job: 'writes reports' }), true);
  assert.ok(fs.statSync(path.join(dir, bot.id, 'bot.json')).size < 20_000, 'the settings file stays small beside 200 KB of helper events');
  assert.equal(Object.keys(make(dir).read(bot.id).helperEvents).length, 400);
});

test('a save cut by a crash after its commit record is finished by the next read and the next save', () => {
  const { dir, bots, id } = seeded();
  const folder = path.join(dir, id);
  for (const name of ['queue.json', 'helper-events.json']) assert.ok(fs.existsSync(path.join(folder, name)), `${name} is its own store`);
  // The crash: the commit record of a save that adds a third event and a second waiting message is on disk, the files are not yet replaced.
  const turn = JSON.parse(raw(dir, id, 'queue.json')), helper = JSON.parse(raw(dir, id, 'helper-events.json')), settings = JSON.parse(raw(dir, id, 'bot.json'));
  const rev = settings.stateRev + 1;
  const files = {
    'queue.json': JSON.stringify({ version: 1, rev, data: { ...turn.data, queued: [...turn.data.queued, 'a second message'] } }),
    'helper-events.json': JSON.stringify({ version: 1, rev, data: { ...helper.data, helperEvents: { ...helper.data.helperEvents, e3: event(3) } } }),
    'bot.json': JSON.stringify({ ...settings, stateRev: rev, storeRevs: { ...settings.storeRevs, 'queue.json': rev, 'helper-events.json': rev } }),
  };
  fs.writeFileSync(path.join(folder, 'stores.commit.json'), JSON.stringify({ version: 1, rev, files }));
  const seen = make(dir).read(id);
  assert.deepEqual(Object.keys(seen.helperEvents), ['e1', 'e2', 'e3'], 'the whole new state, not half of it');
  assert.deepEqual(seen.queued, ['a message that waits', 'a second message']);
  assert.equal(bots.write({ ...seen, job: 'after the crash' }), true);
  assert.equal(fs.existsSync(path.join(folder, 'stores.commit.json')), false, 'the next save finished the cut one');
  const after = make(dir).read(id);
  assert.deepEqual(Object.keys(after.helperEvents), ['e1', 'e2', 'e3']);
  assert.deepEqual(after.queued, ['a message that waits', 'a second message']);
  assert.equal(after.job, 'after the crash');
});

test('an old single bot.json still loads whole and moves to the stores at its first save', () => {
  const dir = tmp(), bots = make(dir);
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const folder = path.join(dir, bot.id);
  const old = { ...bots.read(bot.id), helperEvents: { e1: event(1) }, queued: ['from before the split'], workOrder: order };
  for (const name of fs.readdirSync(folder)) if (name !== 'chat.jsonl') fs.rmSync(path.join(folder, name), { recursive: true, force: true });
  fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify(old, null, 1)); // exactly what the old version left
  const loaded = make(dir).read(bot.id);
  assert.deepEqual(loaded.helperEvents, { e1: event(1) });
  assert.deepEqual(loaded.queued, ['from before the split']);
  assert.deepEqual(loaded.workOrder, order);
  assert.equal(bots.write({ ...loaded, job: 'first save' }), true);
  const after = make(dir).read(bot.id);
  assert.deepEqual(after.helperEvents, { e1: event(1) });
  assert.deepEqual(after.queued, ['from before the split']);
  assert.deepEqual(after.workOrder, order);
  assert.equal('helperEvents' in JSON.parse(raw(dir, bot.id, 'bot.json')), false, 'moved out at the first save');
});

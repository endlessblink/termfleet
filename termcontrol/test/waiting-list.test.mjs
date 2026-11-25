// One waiting list: a message waits because its entry in the chat is open, and for no other reason. Accepted and then a restart: answered
// exactly once. What the old queue file held is owed or not by what the chat says. Same on the old file and on the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { moveToRecord, RecordKeeper } from '../bridge/chat-record.mjs';
import { updateBotState } from '../bridge/bot-stores.mjs';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function setup(t, { moved = false, rows = [] } = {}) {
  const dir = fs.mkdtempSync('/tmp/tc-wl-'), home = path.join(dir, 'home'), root = path.join(dir, 'bots');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}'); fs.writeFileSync(path.join(home, '.claude/.credentials.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const asked = [];
  // A new process over the same folder; `run` is what its model does. Nothing of the one before is told it is over: that is a hard stop.
  const start = (run = async () => ({ text: 'עניתי.' })) => {
    const bots = new Bots({ dir: root, fill: () => null, checks: { home, socket: path.join(home, 'daemon.sock') }, notify: () => {}, run: async (...args) => { asked.push(JSON.stringify(args)); return run(asked.length); } });
    bots.requirementsDir = path.join(dir, 'req'); bots.ownerWordsBase = dir;
    return bots;
  };
  const first = start(), { bot } = first.create({ name: 'Waits', cwd: os.tmpdir() }), id = bot.id, folder = first.folder(id);
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), [{ id: 'n0', at: 1, role: 'note', text: 'start' }, ...rows].map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
  let keeper = null;
  if (moved) { await moveToRecord(folder, { approved: true }); keeper = new RecordKeeper({ retryMs: 50 }); keeper.keep(folder); }
  t.after(async () => { keeper?.close(); await tick(80); fs.rmSync(dir, { recursive: true, force: true }); });
  const idle = async (bots) => { for (let i = 0; i < 200 && (bots.running.has(id) || (bots.queues.get(id) || []).length); i++) await tick(); await tick(20); };
  const resume = async (run) => { const bots = start(run); bots.resumeInterrupted(); await idle(bots); return bots; };
  const entries = (bots, state) => bots.messages(id).filter((m) => m.entry === 'waiting' && (!state || m.state === state));
  const replies = (bots) => bots.messages(id).filter((m) => m.role === 'bot' && !m.side).length;
  const times = (words) => asked.filter((a) => a.includes(words)).length;
  return { start, id, folder, asked, idle, resume, entries, replies, times };
}

for (const moved of [false, true]) {
  const where = moved ? 'on the record' : 'on the old file';
  test(`accepted, then the process dies at once: answered exactly once after the restart (${where})`, async (t) => {
    const f = await setup(t, { moved }), dead = f.start(); dead.closing = true; // it starts no turn, and nobody tells it to save
    dead.send(f.id, 'המסר שלי MARK-A', { owner: true, sendId: 'a' });
    assert.deepEqual(f.entries(dead, 'open').length, 1);
    const b = await f.resume();
    assert.equal(f.times('MARK-A'), 1); assert.equal(f.replies(b), 1);
    assert.deepEqual(f.entries(b).map((e) => [e.state, 'words' in e]), [['answered', false]]);
    const c = await f.resume(); await f.resume();
    assert.equal(f.times('MARK-A'), 1, 'and never again'); assert.equal(f.replies(c), 1);
    assert.equal(b.view(f.id).messages.some((m) => m.entry), false, 'never drawn');
  });

  test(`stopped while the model works: picked up once, and an answer already in the chat is not given again (${where})`, async (t) => {
    const f = await setup(t, { moved }), dead = f.start(() => new Promise(() => {}));
    dead.send(f.id, 'MARK-B', { owner: true, sendId: 'b' }); await tick(60);
    assert.equal(f.entries(dead, 'running').length, 1);
    dead.closing = true;
    const b = await f.resume();
    assert.equal(f.times('MARK-B'), 2); assert.match(f.asked.at(-1), /cut off by a restart/); assert.equal(f.replies(b), 1);
    await f.resume(); assert.equal(f.times('MARK-B'), 2);
    // Published, and then killed before anything else was saved.
    const g = await setup(t, { moved }), late = g.start(() => new Promise(() => {}));
    late.send(g.id, 'MARK-C', { owner: true, sendId: 'c' }); await tick(60);
    late.append(g.id, { role: 'bot', text: 'the answer', answered: late.running.get(g.id).startedAt }); late.closing = true;
    const n = await g.resume(); assert.equal(g.times('MARK-C'), 1); assert.equal(g.replies(n), 1); assert.equal(g.entries(n, 'answered').length, 1);
  });

  test(`what the old queue file held: owed only when the chat says so, with the reason, and nothing is said to him (${where})`, async (t) => {
    const rows = [{ id: 'o1', at: 10, role: 'operator', origin: 'owner', text: 'I dont see any animations' }, { id: 'b1', at: 11, role: 'bot', text: 'Here they are.' }, { id: 'o2', at: 12, role: 'operator', origin: 'owner', text: 'and the last one' }];
    const f = await setup(t, { rows, moved });
    updateBotState(f.folder, (bot) => { bot.queued = ['I dont see any animations', 'I dont see any animations', '[Closing reply needed] Your last turn ended', `[Event, not from Noam; helper event ${'a'.repeat(64)}] old`, 'and the last one']; return bot; });
    const seen = f.start(); seen.closing = true;
    assert.equal(seen.summary(f.id).queued, 5); assert.deepEqual(f.entries(seen), [], 'looking writes nothing'); seen.queues.reopen(f.id);
    assert.deepEqual([...(seen.queues.get(f.id) || [])], ['and the last one']);
    assert.deepEqual(f.entries(seen).map((e) => [e.state, Boolean(e.reason)]), [['not-owed', true], ['not-owed', true], ['not-owed', true], ['not-owed', true], ['open', false]]);
    assert.equal(seen.read(f.id).queued, undefined);
    const b = await f.resume(); await f.resume();
    assert.equal(f.times('and the last one'), 1); assert.equal(f.asked.length, 1); assert.equal(f.replies(b), 2);
  });
}

test('a message of his that waits can be deleted after a restart, and Stop ends everything that waits', async (t) => {
  const f = await setup(t), dead = f.start(); dead.closing = true;
  const a = dead.send(f.id, 'MARK-D', { owner: true, sendId: 'd' }).message; dead.send(f.id, 'MARK-E', { owner: true, sendId: 'e' });
  const b = f.start(); b.closing = true;
  assert.equal(b.retract(f.id, a.id).cancelled, true);
  b.stop(f.id);
  const c = await f.resume(); assert.equal(f.asked.length, 0); assert.deepEqual(f.entries(c).map((e) => e.state), ['cancelled', 'cancelled']);
});

test('the same words sent twice are two messages; what a turn gives back is the same entry; order is kept', async (t) => {
  const f = await setup(t), b = f.start(); b.closing = true;
  b.send(f.id, 'again', { owner: true, sendId: '1' }); b.send(f.id, 'again', { owner: true, sendId: '2' });
  assert.equal(f.entries(b, 'open').length, 2);
  b.queues.take(f.id, [...b.queues.get(f.id)]); assert.equal(b.queues.get(f.id).length, 0);
  b.queues.add(f.id, 'newer'); b.queues.get(f.id).unshift('again', 'again');
  assert.deepEqual([...b.queues.get(f.id)].map((x) => x.split('\n').at(-1)), ['again', 'again', 'newer']); assert.equal(f.entries(b).length, 3);
  const other = f.start(); assert.deepEqual(other.queues.get(f.id), b.queues.get(f.id), 'another process reads the same list');
});

test('a message that comes before the cut-off turn is picked up takes nothing away from it', async (t) => {
  const f = await setup(t), dead = f.start(() => new Promise(() => {}));
  dead.send(f.id, 'MARK-F', { owner: true, sendId: 'f' }); await tick(60); dead.closing = true;
  const b = f.start(); b.send(f.id, 'MARK-G', { owner: true, sendId: 'g' }); await f.idle(b);
  assert.equal(f.times('MARK-G') >= 1, true); assert.equal(f.entries(b, 'running').length, 1, 'still known as cut off');
  b.kick(f.id); await f.idle(b);
  assert.match(f.asked.at(-1), /cut off by a restart[\s\S]*MARK-F/); assert.equal(f.entries(b).some((e) => ['open', 'taken', 'running'].includes(e.state)), false);
  const n = f.asked.length; await f.resume(); assert.equal(f.asked.length, n);
});

test('a saved request that waits behind a turn is named by its entry, not by a fingerprint of its words', async (t) => {
  const f = await setup(t), b = f.start();
  b.running.set(f.id, { turnId: 'x', startedAt: Date.now() });
  const msg = b.append(f.id, { role: 'operator', origin: 'owner', text: 'do it' });
  assert.equal(b.retainBusyOwnerTask(f.id, msg, [{ id: 'R-1' }], 'do it').ok, true);
  const intake = b.read(f.id).ownerTaskIntake, entry = f.entries(b, 'open')[0];
  assert.ok(entry); assert.equal(intake.origins[0].waitingId, entry.id); assert.equal(entry.of, msg.id); assert.doesNotMatch(JSON.stringify(intake), /brainSha256/);
});

test('no other place keeps what waits', () => {
  const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8'), bots = src('../bridge/bots.mjs');
  assert.doesNotMatch(bots, /bot\.queued|current\.queued|saveQueue|brainSha256|queues = new Map/);
  assert.doesNotMatch(src('../bridge/bot-stores.mjs'), /fields: \['queued'\]/);
});

// Copies of real bots, given by path and never stored here: TF_WAITING_BOTS=<folder of bot folders>.
test('what waits in copied bots is owed or not by the rule, and nothing is asked or said', async (t) => {
  const given = process.env.TF_WAITING_BOTS; if (!given) return;
  const dir = fs.mkdtempSync('/tmp/tc-wlc-'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(given, path.join(dir, 'bots'), { recursive: true });
  const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, notify: () => {}, checks: { home: dir, socket: '/nonexistent' }, run: async () => { throw Error('no turn may run'); } }); bots.requirementsDir = path.join(dir, 'req');
  const rows = (id) => JSON.stringify(bots.messages(id).filter((m) => !m.entry)), was = Object.fromEntries(bots.list().map((b) => [b.id, rows(b.id)])), out = {};
  let drained = 0; bots.drain = () => { drained++; };
  bots.resumeInterrupted();
  for (let i = 0; i < 2; i++) await checkBotEvents({ bots, seen: new Map(), panes: [], readAsk: async () => null, notify: () => { throw Error('no notification'); }, closeCheck: () => [] });
  for (const b of bots.list()) { const e = bots.messages(b.id).filter((m) => m.entry === 'waiting'); if (e.length) out[b.name] = Object.entries(Object.groupBy(e, (x) => `${x.state}: ${x.reason || ''}`)).map(([k, v]) => `${v.length} ${k}`); assert.equal(rows(b.id), was[b.id], `${b.name}: nothing said or edited`); assert.deepEqual(bots.queues.get(b.id), []); assert.equal(bots.read(b.id).queued, undefined); }
  assert.equal(drained, 0);
  console.log(JSON.stringify(out));
});

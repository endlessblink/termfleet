// TF-215 / TF-216 (coach, 25 Nov 23:44): a message of his that came while the bot was busy waited forever, and a finished helper was
// reported as "still working" for ten hours. A message that comes while the bot is busy is an entry in the one waiting list and nothing
// else; a hand-off whose entry says it is over makes no progress line, no wake and no nudge.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { moveToRecord, RecordKeeper } from '../bridge/chat-record.mjs';

const M = 60_000, tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function setup(t, { moved = false, provider = 'codex' } = {}) {
  const dir = fs.mkdtempSync('/tmp/tc-bw-'), home = path.join(dir, 'home'), root = path.join(dir, 'bots');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}'); fs.writeFileSync(path.join(home, '.claude/.credentials.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const asked = [], memory = { full: false };
  // `run` is the stand-in model; `memory.full` is how full its working memory reads (the coach is over the line at every turn).
  const start = (run = async () => ({ text: 'עניתי.' })) => {
    const bots = new Bots({ dir: root, fill: () => (memory.full ? 18 : null), checks: { home, socket: path.join(home, 'daemon.sock') }, notify: () => {}, run: async (...args) => { asked.push(JSON.stringify(args)); return run(asked.length); } });
    bots.requirementsDir = path.join(dir, 'req'); bots.ownerWordsBase = dir; bots.preflight = () => ({ ok: true });
    return bots;
  };
  const first = start(), { bot } = first.create({ name: 'Busy', cwd: os.tmpdir(), provider, fallback: null }), id = bot.id, folder = first.folder(id);
  const saved = first.read(id); if (provider === 'codex') saved.sessions.codex = 'session-before'; first.write(saved);
  let keeper = null;
  if (moved) { await moveToRecord(folder, { approved: true }); keeper = new RecordKeeper({ retryMs: 50 }); keeper.keep(folder); }
  t.after(async () => { keeper?.close(); await tick(80); fs.rmSync(dir, { recursive: true, force: true }); });
  const idle = async (bots) => { for (let i = 0; i < 300 && (bots.running.has(id) || (bots.queues.get(id) || []).length); i++) await tick(); await tick(20); };
  const replies = (bots) => bots.messages(id).filter((m) => m.role === 'bot' && !m.side).length;
  const times = (words) => asked.filter((a) => a.includes(words)).length;
  const live = (bots) => bots.messages(id).filter((m) => m.entry === 'waiting' && ['open', 'taken', 'running'].includes(m.state));
  return { start, id, asked, memory, idle, replies, times, live };
}

for (const moved of [false, true]) for (const provider of ['codex', 'claude']) {
  const where = `${provider}, ${moved ? 'record' : 'file'}`;
  test(`a message sent while a turn runs, then a fresh start, is answered after the turn ends (${where})`, async (t) => {
    const f = await setup(t, { moved, provider }); let release;
    const b = f.start((n) => (n === 1 ? new Promise((r) => { release = r; }) : { text: 'עניתי.' }));
    b.send(f.id, 'first request MARK-1', { owner: true, sendId: 'one' });
    for (let i = 0; i < 200 && !release; i++) await tick(1);
    assert.equal(b.send(f.id, 'second request MARK-2', { owner: true, sendId: 'two' }).ok, true);
    f.memory.full = true; // the next turn starts a fresh conversation
    release({ text: 'finished the first.' }); await f.idle(b);
    assert.equal(f.times('MARK-2'), 1, 'his second message reached the model once');
    assert.equal(f.replies(b), 2); assert.deepEqual(f.live(b), [], 'nothing is left waiting');
  });

  test(`two messages of his a moment apart, the bot starting fresh at every turn: both answered, in order (${where})`, async (t) => {
    const f = await setup(t, { moved, provider }); f.memory.full = true; let release;
    const b = f.start((n) => (n === 1 ? new Promise((r) => { release = r; }) : { text: 'עניתי.' }));
    b.send(f.id, 'first request MARK-1', { owner: true, sendId: 'one' });
    for (let i = 0; i < 200 && !release; i++) await tick(1);
    b.send(f.id, 'second request MARK-2', { owner: true, sendId: 'two' });
    release({ text: 'finished the first.' }); await f.idle(b);
    // A fresh start carries the earlier chat along, so the first message may be quoted again: count turns, not mentions.
    assert.equal(f.asked.length, 2, 'two turns, one per message');
    assert.match(f.asked[0], /MARK-1/); assert.doesNotMatch(f.asked[0], /MARK-2/); assert.match(f.asked[1], /MARK-2/);
    assert.equal(f.replies(b), 2); assert.deepEqual(f.live(b), []);
  });
}

test('a finished hand-off on a terminal that flickers "working" writes no progress line, no wake and no nudge', async (t) => {
  const f = await setup(t), b = f.start(); b.closing = true;
  const t0 = Date.now() - 60 * M, pane = 'terminal-h';
  fs.writeFileSync(path.join(b.folder(f.id), 'helpers.json'), JSON.stringify([{ paneId: pane, task: 'checks', provider: 'codex', at: t0 }]));
  const e = b.handOffs.begin(f.id, { state: 'working', pane, task: 'checks' }); b.handOffs.finish(f.id, pane, { by: 'record' });
  assert.equal(b.handOffs.all(f.id).findLast((x) => x.id === e.id).state, 'finished');
  const woke = []; b.wake = (...a) => { woke.push(a[1]); return { ok: true }; };
  const seen = new Map(), before = b.messages(f.id).length;
  const look = (now, p) => checkBotEvents({ bots: b, seen, now, panes: [{ id: pane, provider: 'codex', alive: true, sessionId: 's', ...p }], readAsk: async () => null, answer: async () => ({}), closeCheck: () => [] });
  for (const [m, p] of [[6, { turn: 'idle', producing: true }], [12, { turn: 'idle' }], [20, { turn: 'idle', producing: true }], [40, { turn: 'working', stalledForMs: 30 * M }], [41, { turn: 'idle' }], [90, { turn: 'idle', producing: true }]]) await look(t0 + m * M, p);
  // (Seen working on two looks in a row is new work typed there, with a hand-off of its own: not this case.)
  assert.deepEqual(b.messages(f.id).slice(before).filter((r) => r.role === 'event' || r.role === 'stuck').map((r) => r.text), [], 'no "still working" line');
  assert.deepEqual(woke, [], 'no wake');
});

test('a waiting note about a terminal whose hand-off was already over is not owed; the result itself and his message are delivered', async (t) => {
  const f = await setup(t), b = f.start(); b.closing = true;
  const pane = 'terminal-64b07d9e-80b6-4326-9f2d-b85c84e1b980-444c23bc-bacd-49db-b84e-3d6e75d98bd2';
  const e = b.handOffs.begin(f.id, { state: 'working', pane, task: 'checks' }); b.handOffs.finish(f.id, pane, { by: 'record' });
  b.queues.add(f.id, `[Event, not from Noam; helper event ${'5'.repeat(64)}] The Codex terminal agent finished. RESULT-MARK`);
  b.queues.add(f.id, `[Event, not from Noam] Your terminal agent for "checks" has been working for 204 minutes; such work usually takes about 8. Read it now (termfleet-team read ${pane}) STALE-MARK`);
  b.queues.add(f.id, `[Event, not from Noam] Automatic helper recovery: ${pane} was idle with unfinished assigned work; nudge failed. STALE-MARK`);
  b.queues.add(f.id, `[Event, not from Noam] Your terminal agent finished; look at it.\n[hand-off ${e.id}] HANDED-MARK`);
  b.send(f.id, 'his routine reminder OWNER-MARK', { owner: true, sendId: 'r' });
  const n = f.start(); n.kick(f.id); await f.idle(n);
  assert.equal(f.times('STALE-MARK'), 0, 'the notes about a finished terminal are not given to the model');
  assert.deepEqual(['RESULT-MARK', 'HANDED-MARK', 'OWNER-MARK'].map((w) => f.times(w)), [1, 1, 1]);
  const stale = n.messages(f.id).filter((m) => m.entry === 'waiting' && m.state === 'not-owed');
  assert.equal(stale.length, 2); assert.ok(stale.every((m) => m.reason && !('words' in m)));
});

test('no second record of a waiting message, and no gate beside the list', () => {
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /ownerTaskIntake|busyOwnerAdmissions|retainBusyOwnerTask|promoteBusyOwnerTask|releaseStaleIntake/);
});

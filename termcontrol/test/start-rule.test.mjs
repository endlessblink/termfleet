// TF-217 (Freelance-desk, 26 Nov 05:00-06:40): a routine turn, and the bridge's follow-ups of it, started four helpers for a 21-day-old
// request with no word from Noam. Noam: an old request is never resumed blindly. A turn may start work only by its cause, stored once
// on its waiting entries: his message (any of his open requests in that chat), a routine (its own job only), or nothing. Follow-ups,
// cut-off turns and helper results inherit the cause; a result chain has no clock. Work on old findings carries a stale mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Bots } from '../bridge/bots.mjs';
import { record } from '../bridge/requirements.mjs';
import { useDirectFolderAnswers } from './fixtures/direct-folder-answers.mjs';
useDirectFolderAnswers(); // S2.164: these tests check bot rules, not how the bridge looks at folders (see the fixture)

const H = 3_600_000, tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function setup(t) {
  const dir = fs.mkdtempSync('/tmp/tc-sr-'), home = path.join(dir, 'home'), root = path.join(dir, 'bots');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clock = { off: 0 }, prompts = [], seen = []; // the bridge's clock runs at real speed, moved ahead by `off`
  let inTurn = null;
  const start = () => {
    const bots = new Bots({ dir: root, now: () => Date.now() + clock.off, fill: () => null, checks: { home, socket: '/nonexistent' }, notify: () => {},
      run: async (runner, text) => { prompts.push(String(text)); const slot = bots.running.get(bots.list()[0].id); if (inTurn) { try { seen.push(await inTurn(bots, slot, String(text))); } catch (error) { seen.push({ threw: String(error.stack || error).slice(0, 300) }); throw error; } } return { text: `Answered ${prompts.length}.` }; } });
    bots.requirementsDir = path.join(dir, 'req'); bots.ownerWordsBase = dir; bots.preflight = () => ({ ok: true }); bots.terminalDigest = () => ''; bots.liveNow = () => null;
    for (const destination of [bots.dir, bots.ownerWordsBase, bots.reqDir()]) {
      const relative = path.relative(dir, destination); assert.ok(!relative.startsWith('..') && !path.isAbsolute(relative), 'Private stores required before signing.');
    }
    return bots;
  };
  const first = start(), { bot } = first.create({ name: 'Rule', cwd: dir, provider: 'codex', fallback: null }), id = bot.id;
  const idle = async (bots) => { for (let i = 0; i < 300 && (bots.running.has(id) || (bots.queues.get(id) || []).length); i++) await tick(); await tick(20); };
  const ask = (bots, slot, requestIds, extra = {}) => bots.askStart({ botId: id, issuingTurnId: slot?.turnId }, { form: 'task', provider: 'codex', task: 'helper work', requestIds, ...extra });
  const items = (bots, words) => bots.openWork(id).filter((w) => String(w.words).includes(words)).map((w) => w.id);
  return { start, first, id, dir, clock, prompts, seen, idle, ask, items, during: (fn) => { inTurn = fn; } };
}

test('a routine turn may start its own job, never work on his earlier requests', async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the backup script REQ-A.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const old = f.items(b, 'REQ-A'); assert.ok(old.length);
  f.during((bots, slot) => ({ his: f.ask(bots, slot, old), own: f.ask(bots, slot, []) }));
  b.send(f.id, 'Daily routine: sort the notes.', { sendId: 'auto-1' }); await f.idle(b);
  const r = f.seen.at(-1);
  assert.equal(r.his.ok, false, 'a routine does not resume his request'); assert.match(r.his.reason, /routine/i);
  assert.equal(r.own.ok, true, 'its own job may start');
  assert.equal(b.messages(f.id).filter((m) => m.role === 'start-request' && !m.entry && m.state === 'refused' && /routine/i.test(m.reason || '')).length, 1, 'the reason is stored on the start entry');
});

test("a bridge follow-up of a routine turn inherits the routine's cause and starts nothing for his requests", async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the backup script REQ-B.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const old = f.items(b, 'REQ-B');
  let n = 0;
  f.during((bots, slot, text) => { n++; if (n === 1) { bots.wake(f.id, 'You just told Noam "All done." Did you see the result?', undefined, { quiet: true }); return null; } return f.ask(bots, slot, old); });
  b.send(f.id, 'Daily routine: sort the notes.', { sendId: 'auto-2' }); await f.idle(b);
  assert.ok(n >= 2, 'the follow-up ran'); assert.equal(f.seen.at(-1).ok, false);
});

test('a turn owed to nothing (a note with no message or routine behind it) starts nothing', async (t) => {
  const f = setup(t), b = f.first;
  f.during((bots, slot) => f.ask(bots, slot, []));
  b.wake(f.id, 'Automatic helper recovery: a terminal was idle.', undefined, { quiet: true }); await f.idle(b);
  assert.equal(f.seen.at(-1).ok, false);
});

test('in a turn owed to his message any of his open requests may continue; old findings carry the stale mark', async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the backup script REQ-C.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const old = f.items(b, 'REQ-C');
  // Saved findings for it, then the code changed after them.
  record([{ e: 'status', id: old[0], status: 'partial', note: 'found the cause', evidence: 'notes.md', by: 'bot' }], { dir: path.join(f.dir, 'req') });
  const repo = path.join(f.dir, 'repo'); fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { env: { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.invalid', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.invalid', GIT_COMMITTER_DATE: new Date(Date.now() + 60_000).toISOString() } });
  git('init', '-q'); fs.writeFileSync(path.join(repo, 'a.txt'), 'x'); git('add', '.'); git('commit', '-qm', 'later change');
  f.during((bots, slot) => f.ask(bots, slot, old, { cwd: repo }));
  b.send(f.id, 'Continue with that.', { owner: true, sendId: 'm2' }); await f.idle(b);
  const r = f.seen.at(-1);
  assert.equal(r.ok, true, `his own message may continue his older request ${JSON.stringify(r)}`);
  assert.ok(r.stale && r.stale.codeAt > r.stale.findingsAt, 'findings older than the code: marked stale');
  assert.ok(b.messages(f.id).some((m) => m.role === 'start-request' && !m.entry && m.stale), 'the mark is stored on the start entry');
});

test("a helper's result continues his request however long it ran (no clock), and a cut-off turn keeps its cause", async (t) => {
  const f = setup(t), b = f.first;
  let started = null;
  f.during((bots, slot) => { const r = f.ask(bots, slot, f.items(bots, 'REQ-D')); if (r.ok && !started) { bots.settleStart(f.id, { id: r.id, state: 'started', pane: 'terminal-p' }); started = bots.handOffs.all(f.id).find((e) => e.startId === r.id); } return r; });
  b.send(f.id, 'Please repair the backup script REQ-D.', { owner: true, sendId: 'm1' }); await f.idle(b);
  assert.equal(f.seen.at(-1).ok, true); assert.ok(started);
  f.clock.off += 3 * H; // three hours later its result arrives
  b.handOffs.finish(f.id, 'terminal-p', { by: 'screen' });
  b.wake(f.id, 'The terminal agent you started has finished. Read its result.', 'helper-finished', { handOffs: [started] }); await f.idle(b);
  assert.equal(f.seen.at(-1).ok, true, 'the next step of his request may start');
  // Cut off by a restart in the middle of a turn owed to his message: picked up, it may still start work.
  let hang = true;
  const dead = f.start(); f.during(async (bots, slot) => { if (hang && bots === dead) { await new Promise(() => {}); } return f.ask(bots, slot, f.items(bots, 'REQ-D')); });
  dead.send(f.id, 'And check the restore too.', { owner: true, sendId: 'm2' }); await tick(60); dead.closing = true; hang = false;
  const n = f.start(); n.resumeInterrupted(); await f.idle(n);
  assert.equal(f.seen.at(-1).ok, true, 'the picked-up turn keeps the cause of the turn it continues');
});

test('a turn not owed to his message gets his unfinished requests as background, never as an order', async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the backup script REQ-E.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const own = f.prompts.at(-1);
  b.send(f.id, 'Daily routine: sort the notes.', { sendId: 'auto-3' }); await f.idle(b);
  const routine = f.prompts.at(-1);
  assert.match(own, /You own every one/);
  assert.doesNotMatch(routine, /You own every one|must be moving|Noam's unfinished requests, in his words/);
  assert.match(routine, /needs his word/);
});

// Send door, step 1 (manager, 26 Nov): a send asks the bridge first, under the same rule as a start, with the reason stored.
const asked = (bots, requestIds, n) => bots.noteDelivery(bots.list()[0].id, { state: 'asked', delivery: `D-0000000${n}`, pane: 'terminal-00000000-0000-4000-8000-000000000001-0000-4000-8000-000000000001', provider: 'codex', to: 'a helper', words: 'More work.', kind: 'send', owes: requestIds.length > 0, task: 'work', requestIds });
const deliveryOf = (bots, n) => bots.messages(bots.list()[0].id).findLast((m) => m.entry === 'delivery' && m.delivery === `D-0000000${n}`);

test('send door: a routine turn may not send work on his requests; the refusal is stored and nothing is typed', async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the backup script REQ-S1.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const old = f.items(b, 'REQ-S1');
  f.during((bots) => ({ his: asked(bots, old, 1), own: asked(bots, [], 2) }));
  b.send(f.id, 'Daily routine: sort the notes.', { sendId: 'auto-s1' }); await f.idle(b);
  const r = f.seen.at(-1);
  assert.equal(r.his.ok, false, 'a routine does not send work on his request'); assert.match(r.his.reason, /routine/i);
  assert.equal(deliveryOf(b, 1)?.state, 'refused', 'the refusal is stored on the delivery entry'); assert.match(deliveryOf(b, 1)?.reason || '', /routine/i);
  assert.equal(r.own.ok, true, 'its own job may go');
});

test('send door: a turn owed to nothing sends nothing; a turn owed to his message may send for his open requests', async (t) => {
  const f = setup(t), b = f.first;
  f.during((bots) => asked(bots, [], 3));
  b.wake(f.id, 'Automatic helper recovery: a terminal was idle.', undefined, { quiet: true }); await f.idle(b);
  assert.equal(f.seen.at(-1).ok, false); assert.equal(deliveryOf(b, 3)?.state, 'refused');
  f.during((bots) => asked(bots, f.items(bots, 'REQ-S2'), 4));
  b.send(f.id, 'Please send the fix to the helper, REQ-S2.', { owner: true, sendId: 'm2' }); await f.idle(b);
  assert.equal(f.seen.at(-1).ok, true, 'his own message: his open request may go');
  assert.equal(deliveryOf(b, 4)?.state, 'asked');
});

// Send door, step 3 (approved desktop release, 26 Nov): continue, never replace.
test('send door: a request a helper already worked on goes back to that helper; a new one starts only after continuing it was refused, and says why', async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the export REQ-S3.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const req = f.items(b, 'REQ-S3'), pane = 'terminal-00000000-0000-4000-8000-0000000000e1-0000-4000-8000-0000000000e1';
  fs.writeFileSync(path.join(b.folder(f.id), 'helpers.json'), JSON.stringify([{ paneId: pane, provider: 'codex', sessionId: '01a218b1-4484-7d33-afef-53fd40f380b0', task: 'export', at: Date.now(), ended: Date.now() }]));
  let n = 0;
  f.during((bots, slot) => {
    n++;
    if (n === 1) { const first = f.ask(bots, slot, req); bots.settleStart(f.id, { id: first.id, state: 'started', pane }); return { first, again: f.ask(bots, slot, req) }; }
    bots.noteDelivery(f.id, { state: 'asked', delivery: 'D-000000e1', pane, provider: 'codex', to: 'a helper', words: 'Next step.', kind: 'send', owes: true, task: 'export', requestIds: req });
    bots.noteDelivery(f.id, { state: 'refused', delivery: 'D-000000e1', reason: 'Its card was closed and a card continuing it could not be opened.' });
    return { after: f.ask(bots, slot, req) };
  });
  b.send(f.id, 'Go on with REQ-S3.', { owner: true, sendId: 'm2' }); await f.idle(b);
  const r1 = f.seen.find((x) => x?.again);
  assert.equal(r1.first.ok, true);
  assert.equal(r1.again.ok, false, 'a second helper for the same request is refused'); assert.match(r1.again.reason, new RegExp(`Continue it: termfleet-team send ${pane}`));
  b.send(f.id, 'Then start a fresh one for REQ-S3.', { owner: true, sendId: 'm3' }); await f.idle(b);
  const r2 = f.seen.at(-1).after;
  assert.equal(r2.ok, true, 'continuing was refused, so a new helper may start');
  const work = b.messages(f.id).findLast((m) => m.entry === 'hand-off' && m.startId === r2.id);
  assert.match(work?.couldNotContinue || '', /^could not be continued: Its card was closed/);
});

test('send door: a refused follow-up to an earlier helper of the request is carried by the next new helper, even with a later one beside it', async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the import REQ-S4.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const req = f.items(b, 'REQ-S4'), early = 'terminal-00000000-0000-4000-8000-0000000000f1-0000-4000-8000-0000000000f1', later = 'terminal-00000000-0000-4000-8000-0000000000f2-0000-4000-8000-0000000000f2';
  fs.writeFileSync(path.join(b.folder(f.id), 'helpers.json'), JSON.stringify([{ paneId: early, provider: 'codex', sessionId: '01a218b1-4484-7d33-afef-53fd40f380b1', task: 'import', at: Date.now(), ended: Date.now() }]));
  f.during((bots, slot) => {
    const first = f.ask(bots, slot, req); bots.settleStart(f.id, { id: first.id, state: 'started', pane: early });
    bots.noteDelivery(f.id, { state: 'asked', delivery: 'D-000000f1', pane: early, provider: 'codex', to: 'a helper', words: 'Next step.', kind: 'send', owes: true, task: 'import', requestIds: req });
    bots.noteDelivery(f.id, { state: 'refused', delivery: 'D-000000f1', reason: 'The terminal service did not continue it.' });
    const second = f.ask(bots, slot, req); bots.settleStart(f.id, { id: second.id, state: 'started', pane: later });
    return { second, third: f.ask(bots, slot, req) };
  });
  b.send(f.id, 'Go on with REQ-S4.', { owner: true, sendId: 'm2' }); await f.idle(b);
  const r = f.seen.at(-1);
  assert.equal(r.third.ok, true, 'the later helper still works on it, so another may start beside it');
  const work = b.messages(f.id).findLast((m) => m.entry === 'hand-off' && m.startId === r.third.id);
  assert.match(work?.couldNotContinue || '', /^could not be continued: The terminal service did not continue it/);
});

// Send door (manager, 26 Nov): a real helper's record has no conversation id when it starts; it is bound once, from its terminal's
// status, and the continue rule reads it from there. Without it a finished helper could never be continued.
test('a helper\'s conversation id is bound once from its terminal\'s status, and then the finished helper can be continued', async (t) => {
  const f = setup(t), b = f.first;
  b.send(f.id, 'Please repair the calendar REQ-S5.', { owner: true, sendId: 'm1' }); await f.idle(b);
  const req = f.items(b, 'REQ-S5'), pane = 'terminal-00000000-0000-4000-8000-0000000000a5-0000-4000-8000-0000000000a5';
  const id1 = '01a21988-2f29-7de3-afd0-f349ab67e462', id2 = '01a21988-e9a1-7fe0-b920-5372ec428758';
  fs.writeFileSync(path.join(b.folder(f.id), 'helpers.json'), JSON.stringify([{ paneId: pane, provider: 'codex', task: 'calendar', at: Date.now() }]));
  const bind = (panes) => (typeof b.bindHelperConversations === 'function' ? b.bindHelperConversations(f.id, panes) : 0);
  bind([{ id: pane, provider: 'codex', sessionId: id1 }]);
  assert.equal(b.helpers(f.id).at(-1).sessionId, id1, 'the id seen in its status is stored on the helper record');
  bind([{ id: pane, provider: 'codex', sessionId: id2 }]);
  assert.equal(b.helpers(f.id).at(-1).sessionId, id1, 'bound once: a later, different id does not replace it');
  bind([{ id: pane, provider: 'claude', sessionId: id2 }]);
  const list = JSON.parse(fs.readFileSync(path.join(b.folder(f.id), 'helpers.json'), 'utf8')); list[0].ended = Date.now();
  fs.writeFileSync(path.join(b.folder(f.id), 'helpers.json'), JSON.stringify(list));
  f.during((bots, slot) => { const first = f.ask(bots, slot, req); bots.settleStart(f.id, { id: first.id, state: 'started', pane }); return { again: f.ask(bots, slot, req) }; });
  b.send(f.id, 'Go on with REQ-S5.', { owner: true, sendId: 'm2' }); await f.idle(b);
  const r = f.seen.at(-1);
  assert.equal(r.again.ok, false, 'its work is over and its conversation is known, so it is continued, not replaced');
  assert.match(r.again.reason, new RegExp(`Continue it: termfleet-team send ${pane}`));
});

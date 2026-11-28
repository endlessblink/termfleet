// S1.7, one record per fact (manager decision 26 Nov): whether a reply is owed is stored once on each waiting entry, and every reply
// check runs BEFORE a reply is shown. A reply that fails is held and never shown; the corrected reply answers the still-owed entry,
// once. No path shows a reply and then sends it back for correction. A turn whose entries owe no reply and that produced nothing new
// is stored in the record, not shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function setup(t, replies) {
  const dir = fs.mkdtempSync('/tmp/tc-ro-'), home = path.join(dir, 'home'), root = path.join(dir, 'bots');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const prompts = [];
  const bots = new Bots({ dir: root, fill: () => null, checks: { home, socket: '/nonexistent' }, notify: () => {},
    run: async (runner, text) => { prompts.push(String(text)); return { text: replies[prompts.length - 1] ?? 'Nothing more to add.' }; } });
  bots.requirementsDir = path.join(dir, 'req'); bots.ownerWordsBase = dir; bots.preflight = () => ({ ok: true }); bots.terminalDigest = () => ''; bots.liveNow = () => null;
  const { bot } = bots.create({ name: 'Owed', cwd: dir, provider: 'codex', fallback: null }), id = bot.id;
  const idle = async () => { for (let i = 0; i < 400 && (bots.running.has(id) || (bots.queues.get(id) || []).length); i++) await tick(); await tick(20); };
  const shown = () => bots.messages(id).filter((m) => m.role === 'bot' && !m.side && String(m.text || '').trim());
  const entries = () => bots.messages(id).filter((m) => m.entry === 'waiting');
  return { bots, id, prompts, idle, shown, entries };
}

test('a reply that says it waits for him with no question card is held before it shows; the corrected reply answers his message once', async (t) => {
  const f = setup(t, ['I am waiting for your answer on the colour.', 'I picked blue, as on the old screen. Nothing needs you.']);
  f.bots.send(f.id, 'Please choose a colour for the export button.', { owner: true, sendId: 'm1' }); await f.idle();
  const shown = f.shown();
  assert.equal(shown.length, 1, `one visible reply, not the claim and then its correction: ${JSON.stringify(shown.map((m) => m.text))}`);
  assert.match(shown[0].text, /picked blue/);
  assert.ok(f.bots.messages(f.id).some((m) => m.publication?.draft === 'I am waiting for your answer on the colour.'), 'the held draft stays in the record');
  assert.equal(f.entries().filter((e) => ['open', 'taken', 'running'].includes(e.state)).length, 0, 'nothing is left waiting');
});

test('a correction that fails a hard check again (an internal status word) is never shown: his message is kept for Retry, plainly', async (t) => {
  const f = setup(t, ['The export is in_progress.', 'The export button is still in_progress.']);
  f.bots.send(f.id, 'Please choose a colour for the export button.', { owner: true, sendId: 'm1' }); await f.idle();
  assert.equal(f.shown().length, 0, `no reply that failed the checks is shown: ${JSON.stringify(f.shown().map((m) => m.text))}`);
  assert.equal(f.prompts.length, 2, 'one correction, no loop');
  assert.ok(f.bots.messages(f.id).some((m) => m.role === 'needs-you' && m.kept), 'he sees the request is kept, with Retry');
});

test('a bridge note (a recovery nudge) owes no reply: with nothing new its answer is stored, not shown', async (t) => {
  const f = setup(t, ['Still working on the export button, nothing new yet.']);
  f.bots.wake(f.id, 'Automatic helper recovery: a terminal was idle.', undefined, { quiet: true }); await f.idle();
  assert.equal(f.prompts.length, 1, 'the note reached the model');
  assert.equal(f.shown().length, 0, 'no visible status reply with no new fact');
  const note = f.entries().find((e) => e.owes === 'none');
  assert.ok(note, 'the note entry stores that it owes no reply');
  assert.match(String(note.unshown?.text || ''), /nothing new yet/, 'the reply is kept in the record');
});

test('his message owes a reply, stored once on its entry', async (t) => {
  const f = setup(t, ['Done: I listed the three files you asked about.']);
  f.bots.send(f.id, 'Which files changed today?', { owner: true, sendId: 'm1' }); await f.idle();
  assert.equal(f.entries()[0].owes, 'reply');
  assert.equal(f.shown().length, 1);
});

test("TF-217 part 4: a held reply about a helper's result keeps that result owed; the correction reports it once, with no Retry move", async (t) => {
  const f = setup(t, ['A helper is rewriting the export button now.', 'Fixed. The export button works now.', 'Try: open the export screen and press Export. The helper changed the button; I have not seen it on your screen yet.']);
  f.bots.send(f.id, 'Please fix the export button.', { owner: true, sendId: 'm1' }); await f.idle();
  const before = f.shown().length;
  const identity = { botId: f.id, paneId: 'terminal-0a1b2c3d-1111-2222-3333-444455556666', incarnation: '1', provider: 'codex', sessionId: 's1', turnId: 'turn-1', kind: 'completion' };
  f.bots.completionObservation = (id, event) => ({ paused: false, draining: false, cancelled: false, botGeneration: event.parentIdentity.generationId, ownerMessageId: event.parentIdentity.ownerMessageId,
    activeTurn: null, sourceRevision: 'r1', observedAt: f.bots.now(), identity: event.identity, executionBlockers: { denials: { state: 'clear', refs: [] }, deliveries: { state: 'clear', refs: [] } } });
  f.bots.acceptHelperEvent(f.id, { identity, text: 'The helper finished: the export button handler was rewritten.', enrollmentKey: 'k1', enrollment: { source: 'synthetic', cursor: 1 } });
  await f.idle();
 
  assert.ok(f.prompts.some((p) => p.includes('export button handler was rewritten')), 'the result reached the model');
  assert.equal(f.bots.messages(f.id).filter((m) => m.role === 'needs-you').length, 0, 'no "use Retry" row for a held reply');
  const after = f.shown().slice(before);
  assert.equal(after.length, 1, `the result is reported once: ${JSON.stringify(after.map((m) => m.text))}`);
  assert.match(after[0].text, /^Try:/);
});

test("a terminal's question to Noam owes a reply, stored where the note is written", async (t) => {
  const f = setup(t, ['Your helper asks whether it may delete the old cache; I recommend yes.']);
  f.bots.wake(f.id, 'Your terminal agent for "cleanup" is waiting for Noam: "Delete the old cache?".', 'helper-asks', { owes: 'reply' }); await f.idle();
  assert.equal(f.entries()[0].owes, 'reply');
  assert.equal(f.shown().length, 1, 'his terminal is waiting on him: the bot tells him');
  const events = fs.readFileSync(new URL('../bridge/bot-events.mjs', import.meta.url), 'utf8');
  assert.match(events, /'helper-asks', \{ owes: 'reply' \}/, 'the terminal-question note is written owing a reply');
});

test('a "longer than usual" note owes one reply while its hand-off runs; a second about the same hand-off, or one about finished work, owes none', async (t) => {
  const f = setup(t, ['The export rewrite is taking longer than usual; I will look again at 14:30.', 'Still on it.', 'Still on it, nothing new.']);
  const pane = 'terminal-0a1b2c3d-1111-2222-3333-444455556666';
  const e = f.bots.handOffs.begin(f.id, { state: 'started', pane, task: 'rewrite the export button' });
  const note = (n) => f.bots.wake(f.id, `Your terminal agent for "export" has been working for ${n} minutes. Read it now (termfleet-team read ${pane}).`, 'helper-quiet', { about: { pane, kind: 'overlong' } });
  note(60); await f.idle();
  assert.equal(f.shown().length, 1, 'the estimate slipped: said once');
  note(120); await f.idle();
  assert.equal(f.shown().length, 1, 'never two identical updates');
  f.bots.handOffs.set(f.id, e.id, 'finished', { by: 'record' });
  f.bots.wake(f.id, `Automatic helper recovery: ${pane} was idle with unfinished assigned work.`, undefined, { about: { pane, kind: 'recovery' } }); await f.idle();
  assert.equal(f.shown().length, 1, 'work that is over owes no recovery reply');
  assert.deepEqual(f.entries().map((x) => x.owes), ['reply', 'none', 'none']);
});

test('a correction that fails a judgement check again (claim, ready, promise, wait, long) is shown once, the failed check stored on it, with no further turn (manager, 26 Nov)', async (t) => {
  const f = setup(t, ['I am waiting for your answer on the colour.', 'Waiting for you to pick a colour, the blue one is my choice.']);
  f.bots.send(f.id, 'Please choose a colour for the export button.', { owner: true, sendId: 'm1' }); await f.idle();
  assert.equal(f.prompts.length, 2, 'one correction, no further turn');
  const shown = f.shown();
  assert.equal(shown.length, 1, `the correction is shown once: ${JSON.stringify(shown.map((m) => m.text))}`);
  assert.match(shown[0].text, /blue one/);
  assert.equal(shown[0].failedCheck, 'wait', 'the failed check is stored on the shown reply');
  assert.equal(f.bots.messages(f.id).filter((m) => m.role === 'needs-you').length, 0, 'no Retry card');
  assert.ok(f.bots.messages(f.id).some((m) => m.publication?.draft === 'I am waiting for your answer on the colour.'), 'the first draft stays held in the record');
});

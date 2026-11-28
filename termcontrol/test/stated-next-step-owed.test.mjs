// A bot's stated next step is a stored commitment with an owner (E-25; his words R-36089: "זו בדיוק בעיה שטרמפליט אמור להיות מסוגל
// לפתור בלעדיך. זה משהו מבני במערכת ששבור ברמה יסודית."). Completes D100 for the bot's own promises. Found 28 Nov: the coach's
// animation reminder failed the same way every day from 17 Nov; each reply ended "Next: locate the original review file", the turn
// closed as answered, the coach found the file once (25 Nov) and kept nothing, and the routine's record said ok every time.
//   1. A commitment is created only from the reply contract's own [next: ..] line, never from prose.
//   2. It wakes its bot at most COMMITMENT_WAKES times; then it ends as asked (a real card) or the bridge withdraws it, saying why.
//   3. What the bot learns closing it ([kept: <evidence>]) is stored on the commitment and read by the next run of the same routine.
//   4. A routine's record stops saying ok when its run ended with something not done.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { Routines } from '../bridge/routines.mjs';
// Read this way so the test fails by assertion, not by a missing module, on a version without commitments.
const { COMMITMENT_WAKES = null } = await import('../bridge/commitments.mjs').catch(() => ({}));

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function setup(t, reply) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-next-')), home = path.join(dir, 'home'), root = path.join(dir, 'bots');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}'); fs.writeFileSync(path.join(home, '.claude/.credentials.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const asked = [], outcomes = [];
  const bots = new Bots({ dir: root, fill: () => null, checks: { home, socket: path.join(home, 'daemon.sock') }, notify: () => {},
    run: async (...args) => { const prompt = JSON.stringify(args); asked.push(prompt); return { text: reply(prompt, asked.length) }; } });
  bots.requirementsDir = path.join(dir, 'req'); bots.ownerWordsBase = dir;
  bots.onRoutineOutcome = (routineId, outcome) => outcomes.push({ routineId, ...outcome });
  const { bot } = bots.create({ name: 'Coach', cwd: os.tmpdir() }), id = bot.id;
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const idle = async () => { for (let i = 0; i < 400 && (bots.running.has(id) || (bots.queues.get(id) || []).length); i++) await tick(); await tick(30); };
  const commitments = () => bots.messages(id).filter((m) => m.role === 'commitment');
  const runRoutine = async (text = 'Animation reminder: count the review file.') => { bots.send(id, text, { routine: { id: 'r1' } }); await idle(); };
  return { bots, id, asked, outcomes, idle, commitments, runRoutine };
}
const MISSING = 'לא בוצע: הקובץ שציינת חסר.';

test('1. a commitment comes only from the [next:] line; prose that merely says "הבא:" creates none', async (t) => {
  const prose = setup(t, () => `על מה: ההנפשות.\n\n${MISSING}\n\nהבא: לאתר את קובץ הבדיקה.`);
  await prose.runRoutine();
  assert.equal(prose.commitments().length, 0, 'nothing is guessed from text');
  const tagged = setup(t, (p, n) => (n === 1 ? `על מה: ההנפשות.\n\n${MISSING}\n[missing: הקובץ שציינת חסר]\n[next: לאתר את קובץ הבדיקה]` : '[dropped: נבדק ידנית]'));
  await tagged.runRoutine();
  const [c] = tagged.commitments();
  assert.ok(c, 'one commitment is stored');
  assert.equal(c.words, 'לאתר את קובץ הבדיקה');
  assert.deepEqual(c.scope, { kind: 'routine', routine: 'r1' });
  assert.equal(c.owner, tagged.id);
  const shown = tagged.bots.messages(tagged.id).find((m) => m.role === 'bot' && !m.side);
  assert.match(shown.text, /הבא: לאתר את קובץ הבדיקה/, 'he still sees the next step as a line of the reply');
  assert.doesNotMatch(shown.text, /\[next:/);
});

// The name stays the same on every version (the release's fix proof compares test names between the live version and this one).
test('2. an open commitment wakes its bot at most two times, then the bridge withdraws it and says why; it never loops', async (t) => {
  assert.equal(COMMITMENT_WAKES, 2, 'one wake to do it, one to correct or ask');
  const f = setup(t, () => `${MISSING}\n[next: לאתר את קובץ הבדיקה]`);
  await f.runRoutine();
  await f.idle(); await tick(100); await f.idle();
  const wakes = f.asked.filter((p) => p.includes('[Commitment ')).length;
  assert.equal(wakes, COMMITMENT_WAKES, `woken exactly ${COMMITMENT_WAKES} times`);
  const [c] = f.commitments();
  assert.equal(c.state, 'withdrawn');
  assert.equal(c.by, 'bridge');
  assert.match(c.reason, /not closed after 2 wakes/);
  assert.equal(f.commitments().length, 1, 'restating it while woken does not open a second one');
  // A real question card while woken ends it as asked.
  const g = setup(t, (p, n) => (n === 1 ? `${MISSING}\n[next: לאתר את קובץ הבדיקה]` : 'לא מצאתי את הקובץ.\n\n[question]\nאיפה נשמר דף הבדיקה של ההנפשות עכשיו?\n- אשלח את המיקום (recommended)\n- לבטל את התזכורת\n[/question]'));
  await g.runRoutine();
  const [asked] = g.commitments();
  assert.equal(asked.state, 'asked');
  assert.ok(g.bots.messages(g.id).some((m) => m.id === asked.card && m.question), 'linked to the card he sees');
  assert.equal(g.asked.filter((p) => p.includes('[Commitment ')).length, 1, 'no wake after it was asked');
});

test('2b. turns the bridge adds under the same run never open another commitment or another wake: no loop', async (t) => {
  // Found in the rehearsal on the coach's copy: after each wake its open work order started another turn under the same routine run,
  // which restated the next step; without this rule each one opened a fresh commitment and woke the bot again, forever.
  const f = setup(t, (p) => (p.includes('[Commitment ') ? 'מצאתי אותו.\n[kept: נמצא ב-/srv/x/review.html]' : `${MISSING}\n[next: לאתר את קובץ הבדיקה]`));
  await f.runRoutine();
  const cause = f.bots.lastCause.get(f.id);
  for (let i = 0; i < 3; i++) { f.bots.queues.add(f.id, `[Event, not from Noam] keep going ${i}`, { cause, owes: 'reply' }); f.bots.drain(f.id); await f.idle(); }
  assert.equal(f.commitments().length, 1, 'one run owns one commitment');
  assert.equal(f.asked.filter((p) => p.includes('[Commitment ')).length, 1, 'one wake, then it was kept');
  assert.equal(f.outcomes.length, 1, 'the run reports its outcome once, from the turn that took the routine itself');
});

test('3. what the bot learns closing it is kept on the commitment and the next run of the same routine reads it', async (t) => {
  const f = setup(t, (p, n) => (n === 1 ? `${MISSING}\n[next: לאתר את קובץ הבדיקה]` : n === 2 ? 'מצאתי אותו.\n[kept: דף הבדיקה נמצא עכשיו ב-/srv/eat/out/guided-20261128/review.html]' : 'עניתי.'));
  await f.runRoutine();
  const [c] = f.commitments();
  assert.ok(c, 'the stated next step is stored');
  assert.equal(c.state, 'done');
  assert.match(c.evidence, /guided-20261128\/review\.html/);
  await f.runRoutine();
  const next = f.asked.at(-1);
  assert.match(next, /guided-20261128\/review\.html/, 'the next run of the routine is told what was learned');
});

test('4. a routine whose run ended with something not done is not recorded as ok', async (t) => {
  const f = setup(t, (p, n) => (n === 1 ? `${MISSING}\n[missing: הקובץ שציינת חסר]\n[next: לאתר את הקובץ]` : n === 2 ? '[dropped: נבדק ידנית]' : 'נספרו 3 הנפשות.'));
  await f.runRoutine();
  assert.deepEqual(f.outcomes.map((o) => [o.routineId, o.ok]), [['r1', false]]);
  assert.match(f.outcomes[0].reason, /הקובץ שציינת חסר/);
  await f.runRoutine();
  assert.equal(f.outcomes.at(-1).ok, true);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'routine-outcome-')), 'routines.json');
  const store = new Routines({ file, send: () => ({ ok: true }) });
  const r = store.create({ pane: 'bot:x', text: 'Count.', days: [1], time: '10:00', name: 'n', does: 'd', why: 'w' }).routine;
  assert.equal(typeof store.recordOutcome, 'function', 'the routine store records a run\'s outcome');
  store.recordOutcome(r.id, { ok: false, reason: 'not done: the file is missing', at: 5 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).routines[0].lastResult, { at: 5, ok: false, reason: 'not done: the file is missing' });
});

// Manager, 28 Nov, addition 1 ("No silent end"): when the bridge itself withdraws a commitment after the last wake, he is told in the
// chat, in his language, what the bot said it would do and that it was not done. It is something he would have hit.
test('5. a commitment the bridge withdraws is told to him in one plain row in his language', async (t) => {
  const f = setup(t, () => `${MISSING}\n[next: לאתר את קובץ הבדיקה]`);
  await f.runRoutine();
  await f.idle(); await tick(100); await f.idle();
  const [c] = f.commitments();
  assert.equal(c?.state, 'withdrawn');
  const told = f.bots.messages(f.id).filter((m) => m.role === 'stuck' && m.commitment === c.id);
  assert.equal(told.length, 1, 'one row for him');
  assert.match(told[0].text, /לאתר את קובץ הבדיקה/, 'it names what the bot said it would do');
  assert.match(told[0].text, /לא נעשה/, 'and says it was not done, in his language');
});

// Manager, 28 Nov, addition 2 ("No blind spot"): a reply that reports something not done ([missing: ..]) and declares no [next: ..]
// is held by the reply contract like its other failures, so a bot that forgets the tag cannot put us back where we were.
test('6. a reply with [missing:] and no [next:] is held; the correction that declares the next step is stored', async (t) => {
  const f = setup(t, (p, n) => (n === 1 ? `${MISSING}\n[missing: הקובץ שציינת חסר]`
    : n === 2 ? `${MISSING}\n[missing: הקובץ שציינת חסר]\n[next: לאתר את קובץ הבדיקה]` : '[dropped: נבדק ידנית]'));
  await f.runRoutine();
  assert.ok(f.asked[1] && /\[next:/.test(f.asked[1]), 'the correction asks for the [next:] line');
  const shown = f.bots.messages(f.id).filter((m) => m.role === 'bot' && !m.side);
  assert.equal(shown.length >= 1, true);
  assert.equal(shown.some((m) => /הקובץ שציינת חסר/.test(m.text) && !/הבא:/.test(m.text)), false, 'the reply without a next step never showed');
  assert.equal(f.commitments().length, 1, 'the corrected reply stored its next step');
});

// Manager, 28 Nov ("never two identical updates"): a wake's reply that closes nothing is not drawn as a message; it stays in the record
// and counts in the folded work steps. What he sees for a commitment: the original reply with its "הבא" row, and ONE ending (the
// closing reply, its card, or the bridge's warning row). Decided by the commitment's stored state in the one reader, never by texts.
test('7. a wake reply that closes nothing is a work step, not a message; the closing reply is shown', async (t) => {
  const f = setup(t, () => `${MISSING}\n[next: לאתר את קובץ הבדיקה]`);
  await f.runRoutine(); await f.idle(); await tick(100); await f.idle();
  const view = f.bots.view(f.id).messages;
  const replies = view.filter((m) => m.role === 'bot' && /הקובץ שציינת חסר/.test(m.text || ''));
  assert.equal(replies.length, 1, 'only the original reply is drawn as a message');
  assert.equal(view.filter((m) => m.role === 'activity' && m.wakeReply).length, 2, 'the two wake replies are work steps');
  assert.equal(view.filter((m) => m.role === 'stuck' && m.commitment).length, 1, 'and the one ending: the warning row');
  const g = setup(t, (p, n) => (n === 1 ? `${MISSING}\n[next: לאתר את קובץ הבדיקה]` : n === 2 ? 'עדיין מחפש.\n[next: לאתר את קובץ הבדיקה]' : 'מצאתי אותו.\n[kept: נמצא ב-/srv/x/review.html]'));
  await g.runRoutine();
  const gv = g.bots.view(g.id).messages;
  assert.equal(gv.filter((m) => m.role === 'bot' && /עדיין מחפש/.test(m.text || '')).length, 0, 'the wake that closed nothing is not a message');
  assert.equal(gv.filter((m) => m.role === 'bot' && /מצאתי אותו/.test(m.text || '')).length, 1, 'the closing reply is');
});

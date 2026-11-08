// Noam 2026-11-01 (R-21475): "endless noise". Runs of small step rows ("Checking something" x5) fold into one line that opens; sentences the bot said stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldSteps, stepsHtml } from '../app/housekeeping.mjs';
const a = (text, id) => ({ id, role: 'activity', text, at: 1 });
const ui = (en) => en;

test('two or more small step rows in a row become one folded row; narration and other rows stay', () => {
  const out = foldSteps([a('↳ Checking something', 1), a('↳ Reading a terminal agent', 2), a('↳ Checking something', 3), a('↳ The terminal list is out of date and I am opening a new one', 4), a('↳ Starting a terminal agent', 5), { id: 6, role: 'handoff' }]);
  assert.deepEqual(out.map((m) => m.role), ['steps', 'activity', 'activity', 'handoff']);
  assert.equal(out[0].items.length, 3);
});

test('the folded line says how many steps and merges repeats when opened', () => {
  const [row] = foldSteps([a('↳ Checking something', 1), a('↳ Checking something', 2), a('↳ Reading a terminal agent', 3)]);
  const html = stepsHtml(row, { ui });
  assert.match(html, /3 steps/);
  assert.match(html, /Checking something[\s\S]{0,40}×2/);
});

test('a single step row is left alone', () => {
  assert.deepEqual(foldSteps([a('↳ Checking something', 1)]).map((m) => m.role), ['activity']);
});

test('Goal/Task declarations and waiting lines fold with the steps (R-21561)', () => {
  const out = foldSteps([a("↳ Goal: Confirm whether Desk can create Gmail drafts now. Task: Checking the draft feature's release and test evidence.", 1), a("↳ Waiting for a terminal agent's answer", 2)]);
  assert.deepEqual(out.map((m) => m.role), ['steps']);
});

test('a handoff row shows only who it went to, not the instruction text', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => l.includes("m.role==='handoff')return `<a class=\"bot-handoff\""));
  assert.ok(line);
  assert.doesNotMatch(line, /m\.text\.slice\(0,219\)/);
});

test('bookkeeping notes are not shown: the closing note with the manager text after it, and the agent-finished status note (R-25431)', async () => {
  const { foldHousekeeping } = await import('../app/housekeeping.mjs');
  const n = (id, text) => ({ id, role: 'note', text, at: id });
  const out = foldHousekeeping([
    n(1, 'Closed the "Noam exact words: x" terminal; its work was finished. Continue remaining verification from existing saved evidence. Next: Establish ownership.'),
    n(2, 'An agent finished its work, but I have not answered you about it yet (question-waiting). Its own report: The agent ended its turn without a readable report.'),
    { id: 3, role: 'bot', text: 'Done.', at: 3 }]);
  assert.deepEqual(out.map((m) => m.role), ['bot']);
});

test('one quiet line: narration, hand-off, notes and a held-reply notice of one turn merge into ONE row; a real message ends the run (R-25436)', async () => {
  const { foldWork, stepsHtml } = await import('../app/housekeeping.mjs');
  assert.equal(typeof foldWork, 'function', 'the one-line-per-turn rule exists');
  const m = (id, role, extra = {}) => ({ id, role, text: 'x', at: id, ...extra });
  const out = foldWork([m(1, 'operator'), m(2, 'activity', { text: '↳ Your confirmation closes the verification helper and I am recording it now' }), m(3, 'handoff', { to: 'Rough-Cut agent' }),
    m(4, 'error', { text: 'Reply held: [Reply contract] Your last reply says a result is ready but does not give it.' }), m(5, 'steps', { items: [m(6, 'activity'), m(7, 'activity')] }), m(8, 'bot')]);
  assert.deepEqual(out.map((x) => x.role), ['operator', 'steps', 'bot']);
  assert.equal(out[1].items.length, 5);
  const ui = (en) => en;
  const quiet = stepsHtml(out[1], { ui });
  assert.match(quiet, /Worked · 5 steps/); assert.doesNotMatch(quiet, /Reply contract/);
  const live = stepsHtml(out[1], { ui, live: { steps: { done: 3, total: 5 } } });
  assert.match(live, /Working on it · 3 of 5 steps/); assert.match(live, /scaleX\(0\.6\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { foldHousekeeping, countedNotes, housekeepingHtml } from '../app/housekeeping.mjs';

const sys = (id, text) => ({ id, role: 'system', text, at: id });
const ui = (en) => en;
test('a run of two or more system notes becomes one housekeeping row; a single note and real messages stay', () => {
  const out = foldHousekeeping([{ id: 'a', role: 'bot', text: 'hi' }, sys(1, 'Closed: x'), sys(2, 'Bot archived'), sys(3, 'Closed: x'), { id: 'b', role: 'operator', text: 'yo' }, sys(4, 'Stopped')]);
  assert.deepEqual(out.map((m) => m.role), ['bot', 'housekeeping', 'operator', 'system']);
  assert.equal(out[1].items.length, 3);
});
test('repeats merge with a count and the title says how many notes and how many repeat', () => {
  const items = [sys(1, 'Closed: x'), sys(2, 'Bot archived'), sys(3, 'Closed: x')];
  assert.deepEqual(countedNotes(items), [{ text: 'Closed: x', n: 2 }, { text: 'Bot archived', n: 1 }]);
  const html = housekeepingHtml({ id: 'h', items }, { ui });
  assert.match(html, /Housekeeping · 3 notes, 1 repeated/); assert.match(html, /\(2×\)/); assert.match(html, /<details class="housekeeping"/);
});
test('note text is escaped', () => {
  assert.doesNotMatch(housekeepingHtml({ id: 'h', items: [sys(1, '<img src=x>'), sys(2, 'b')] }, { ui }), /<img/);
});

test('the real chat stores these lines with role note (not system): they fold too', () => {
  const note = (id, text) => ({ id, role: 'note', text, at: id });
  const out = foldHousekeeping([note(1, 'Closed: x'), note(2, 'Bot archived'), note(3, 'Stopped')]);
  assert.deepEqual(out.map((m) => m.role), ['housekeeping']);
});

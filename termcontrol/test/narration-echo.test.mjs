// Noam 2026-11-01 (R-21697): "still super messy" - the same sentence as a narration row and again as the reply, with ** stars and [done: R-..] showing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropEchoedNarration, cleanNarration, foldHousekeeping } from '../app/housekeeping.mjs';
import { stripCockpitLines } from '../bridge/reply-contract.mjs';
const act = (text, id) => ({ id, role: 'activity', text, at: 1, progress: true });
const bot = (text, id) => ({ id, role: 'bot', text, at: 2 });

test('the narration sentences before a final reply are dropped; short steps stay; narration with no reply yet stays', () => {
  const said = 'בטרמינל **pc-helper** מופיעה השאלה **Trust this folder** כדי לאפשר לבדיקה להתחיל. [done: R-21695]';
  const reply = 'בטרמינל pc-helper מופיעה השאלה Trust this folder — זה האישור שעליו דיברתי.\nבחר 1 ולחץ Enter.';
  const out = dropEchoedNarration([act('אני בודק את ההודעה', 'a0'), act(said, 'a1'), bot(reply, 'b1')]);
  assert.deepEqual(out.map((m) => m.id), ['a0', 'b1']);
});

test('narration shows as plain text: no stars, no done line', () => {
  assert.equal(cleanNarration('בטרמינל **pc-helper** מופיעה השאלה. [done: R-21695]'), 'בטרמינל pc-helper מופיעה השאלה.');
});

test('the done line never stays in a stored narration row', () => {
  assert.equal(stripCockpitLines('אני בודק. [done: R-1]'), 'אני בודק.');
});

test('with no final reply yet (still working) the narration shows; after the reply it does not', () => {
  const said = act('The investigation found that the terminal is not connected to a visible view.', 'a1');
  assert.deepEqual(dropEchoedNarration([said]).map((m) => m.id), ['a1']);
  assert.deepEqual(dropEchoedNarration([said, bot('Waiting for you to open Sessions.', 'b1')]).map((m) => m.id), ['b1']);
  const operator = { id: 'o1', role: 'operator', text: 'hi' };
  assert.deepEqual(dropEchoedNarration([said, operator, bot('Done.', 'b2')]).map((m) => m.id), ['a1', 'o1', 'b2'], 'a turn boundary stops the drop');
});

test('the routine "Closed the terminal" note is not shown', () => {
  const rows = [{ id: 'n1', role: 'note', text: 'Closed the "Desk Gmail drafts" terminal; its work was finished.', at: 1 }, { id: 'b1', role: 'bot', text: 'Done.', at: 2 }];
  assert.deepEqual(foldHousekeeping(rows).map((m) => m.id), ['b1']);
});

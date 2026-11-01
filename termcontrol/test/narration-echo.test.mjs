// Noam 2026-11-01 (R-21697): "still super messy" - the same sentence as a narration row and again as the reply, with ** stars and [done: R-..] showing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropEchoedNarration, cleanNarration } from '../app/housekeeping.mjs';
import { stripCockpitLines } from '../bridge/reply-contract.mjs';
const act = (text, id) => ({ id, role: 'activity', text, at: 1, progress: true });
const bot = (text, id) => ({ id, role: 'bot', text, at: 2 });

test('a narration row that the reply repeats is dropped; different narration stays', () => {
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

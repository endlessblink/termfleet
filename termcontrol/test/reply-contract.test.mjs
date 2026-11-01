// Noam 2026-11-01 (R-21626): "still too long, not structured, mixes english and hebrew for no reason".
import test from 'node:test';
import assert from 'node:assert/strict';
import { replyHint, replyProblem, stripCockpitLines } from '../bridge/reply-contract.mjs';
const he = 'אני רוצה שהתיקון יהיה בפרודקשן';
const long = Array.from({ length: 140 }, (_, i) => 'מילה' + i).join(' ');

test('every turn is told the contract in Noam\'s language', () => {
  assert.match(replyHint(he), /Hebrew[\s\S]*4 short lines/);
  assert.equal(replyHint('please fix this today'), '');
  assert.equal(replyHint('ok'), '');
});

test('too long, English labels in Hebrew, and the wrong language are each a problem; a short Hebrew reply is not', () => {
  assert.equal(replyProblem(he, long)?.kind, 'long');
  assert.equal(replyProblem(he, 'התיקון עלה לאתר ונבדק. Try: פתחו את הקישור https://example.com/x')?.kind, 'labels');
  assert.equal(replyProblem(he, 'The website agent is working on this now. It is checking the site and both domains and the redirects.')?.kind, 'language');
  assert.equal(replyProblem(he, 'התיקון עלה לאתר. הבדיקה שלי עברה. אפשר לפתוח את https://example.com/x'), null);
});

test('cockpit Goal/Task lines never reach the chat', () => {
  assert.equal(stripCockpitLines('אני בודק עכשיו את הפרסום. Goal: לתקן את הקישורים. Task: מאמת.'), 'אני בודק עכשיו את הפרסום.');
  assert.equal(stripCockpitLines('Plain text'), 'Plain text');
});

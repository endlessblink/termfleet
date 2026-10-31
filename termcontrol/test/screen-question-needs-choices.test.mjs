// Fake "Needs you" cards (Noam 2026-10-26..28): an agent merely asking a question in its reply text
// was read as a prompt waiting for him. A real prompt always shows numbered choices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { screenStillAsks } from '../bridge/bot-events.mjs';

test('a real Claude permission prompt with choices is a prompt', () => {
  assert.equal(screenStillAsks(' Bash command\n   rm -rf build\n Do you want to proceed?\n ❯ 1. Yes\n   2. No, and tell Claude what to do differently (esc)'), true);
});
test('a Codex menu with choices is a prompt', () => {
  assert.equal(screenStillAsks('Allow command?\n› 1. Yes, just this once\n  2. No (esc skip)'), true);
});
test('an agent asking a question in its reply text is not a prompt', () => {
  assert.equal(screenStillAsks('● I finished the migration plan.\n  Do you want to proceed with step 2 tomorrow?\n\n> '), false);
  assert.equal(screenStillAsks('Done. Do you want to make this edit to the other file too?'), false);
});

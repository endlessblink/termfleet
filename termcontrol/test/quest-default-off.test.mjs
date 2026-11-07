import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('R-25096: Workstream Quest starts switched off for every profile, even one with old quest progress', () => {
  const src = fs.readFileSync(new URL('../../src/lib/gamification.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export function workstreamQuestEnabledPreference'));
  assert.doesNotMatch(fn.slice(0, 700), /GAMIFICATION_STORAGE_KEY\) !== null/, 'old progress no longer turns quests on');
  assert.match(src, /workstreamQuest\.enabled\.v2/, 'a new storage key resets earlier saved "on" answers');
});

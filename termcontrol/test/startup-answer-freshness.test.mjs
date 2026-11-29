import test from 'node:test';
import assert from 'node:assert/strict';
import { answerScreenChoice } from '../bridge/send.mjs';
import { screenPromptAsk } from '../bridge/asks.mjs';

const pane = { id: 'fixture-startup', provider: 'codex' };
const hooks = 'Hooks need review\n2 hooks are new or changed.\n› 1. Review hooks\n  2. Trust all and continue\n  3. Continue without trusting\nenter confirm · esc skip';

test('an old startup approval writes nothing when the menu has disappeared or changed', async () => {
  const prompt = screenPromptAsk(pane, hooks);
  assert.ok(prompt);
  for (const screen of ['Ready for your task', hooks.replace('Hooks need review', 'Another permission')]) {
    const writes = [];
    const result = await answerScreenChoice(pane, prompt, '2', {
      screen: async () => screen, write: async key => writes.push(key),
      live: async () => new Set([pane.id]), pause: async () => {}, record: () => {},
    });
    assert.deepEqual(writes, [], 'never press a key from a stale question');
    assert.equal(result.notSent, true);
  }
});

// Noam 12 Nov 2026 (R-27298): "we need to make sure it never gets stuck for any reason relaiably."
// 13 of 15 agent terminals sat on a startup screen; their cards read "unknown" and nobody was asked,
// because a terminal whose agent never began has no status and nothing looked at its screen (S2.106).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pendingAsk } from '../bridge/asks.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOKS = [
  '  Hooks need review', '  2 hooks are new or changed.', '  Hooks can run outside the sandbox after you trust them.', '',
  '› 1. Review hooks', '  2. Trust all and continue', "  3. Continue without trusting (hooks won't run)", '', '  enter confirm · esc skip',
].join('\n');
const fresh = (id = 'terminal-a') => ({ id, provider: 'codex', project: 'desk', cwd: '/x/desk', alive: true, turn: 'unknown' });
const none = { codexApproval: () => null, codexQuestion: () => null, codexTranscript: () => null };

test('a terminal that never began and shows a startup menu asks Noam with the real choices', () => {
  // Before the watch this returned nothing, so the card read "unknown" and no question existed.
  const ask = pendingAsk(fresh(), { screen: HOOKS, ...none });
  assert.ok(ask, 'the startup menu is a question for him');
  assert.equal(ask.kind, 'permission');
  assert.match(ask.title, /Hooks need review/);
  // TF-231 / D88: every startup card also offers Stop.
  assert.deepEqual(ask.options.map((o) => o.key), ['1', '2', '3', 'stop']);
});

test('a terminal that already has a conversation is not read as a startup question', () => {
  assert.equal(pendingAsk({ ...fresh(), sessionId: 'abc', turn: 'idle' }, { screen: HOOKS, ...none }), null);
});

test('the chat service runs the watch and gives the terminal list the screen of terminals that have not begun', () => {
  const server = fs.readFileSync(path.join(REPO, 'termcontrol/bridge/server.mjs'), 'utf8');
  assert.match(server, /createStartupWatch\(/);
  assert.match(server, /automaticInterval\(\(\) => watchStartups\(\)[^\n]*'startup-watch'\)/);
  assert.match(server, /startupScreens\.get\(p\.id\)/);
});

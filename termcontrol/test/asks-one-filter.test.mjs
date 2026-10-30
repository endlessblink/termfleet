// One rule for "not Noam's words": the transcript asks refuse exactly what the request ledger refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { injected } from '../../scripts/termfleet-asks.mjs';
import { ownerTextOf } from '../bridge/requirements.mjs';

test('helper events, notices and other bots are never Noam\'s requests', () => {
  for (const t of ['[Event, not from Noam] the helper finished its task', '[System notice] terminal closed',
    '(You were cut off by a restart while working on this; check what already happened before redoing anything.)',
    '[Message from the bot Agent-Manager] please merge it']) {
    assert.equal(ownerTextOf(t), null, `ledger refuses: ${t}`);
    assert.equal(injected(t), true, `asks refuse too: ${t}`);
  }
});

test('his own words still count', () => {
  for (const t of ['add a stop button so I can stop the agent', 'למה זה לא עובד?']) assert.equal(injected(t), false, t);
});

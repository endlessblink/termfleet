import test from 'node:test';
import assert from 'node:assert/strict';
import { FRESH_AT } from '../bridge/bots.mjs';

test('S2.5: a bot starts a fresh conversation at 10 percent of the window (Noam, 9 Nov)', () => assert.equal(FRESH_AT, 10));

// S2.99 proof test (Noam 10 Nov): bot-only notices and "Message received" were drawn in his chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldHousekeeping } from '../app/housekeeping.mjs';

test('a notice written for the bot and the "Message received" line are not drawn', () => {
  const rows = [
    { id: 1, role: 'operator', text: 'hello' },
    { id: 2, role: 'note', text: 'ההודעה התקבלה.' },
    { id: 3, role: 'event', text: 'NOT delivered: Your 4 messages to terminal terminal-76bb remain stored because that terminal was closed.' },
    { id: 5, role: 'stuck', pane: 'terminal-76bb', text: 'NOT delivered: Your 4 messages to terminal terminal-76bb remain stored because that terminal was closed.' },
    { id: 4, role: 'bot', text: 'On it.' },
  ];
  assert.deepEqual(foldHousekeeping(rows).map((m) => m.id), [1, 4]);
});

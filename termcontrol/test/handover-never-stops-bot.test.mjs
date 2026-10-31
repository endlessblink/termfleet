import test from 'node:test';
import assert from 'node:assert/strict';
import { captureContext } from '../bridge/provider-context.mjs';

const bot = { id: 'aaaaaaaaaaaa', name: 'x_dev', cwd: '/tmp', job: '', rules: '', active: 'claude', provider: 'claude', sessions: { claude: { id: 's1', started: true } } };
const chat = [{ role: 'operator', text: 'hi', id: 'm1', images: 2 }, { role: 'bot', text: 'hello' }];

test('lost image references are listed, never a reason to stop', () => {
  const c = captureContext({ ...bot, sessions: {} }, chat, { resolveTranscript: () => null });
  assert.equal(c.payload.attachmentsNotCarried.length, 1);
});
test('an unreadable old transcript is the only thing that still throws in the full capture (the caller then falls back)', () => {
  assert.throws(() => captureContext(bot, chat, { resolveTranscript: () => null }), /transcript is unavailable/);
  const c = captureContext({ ...bot, sessions: {} }, chat, { resolveTranscript: () => null, limitation: 'x' });
  assert.equal(c.payload.limitation, 'x');
});

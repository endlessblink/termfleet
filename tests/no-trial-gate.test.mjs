import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, lastAssistantText } from '../scripts/termfleet-no-trial-gate.mjs';

const active = { id: 'S2.7', at: Date.now() };
const bad = ['Please try it on your phone.', 'Press Start on the trial page.', 'After a day of real use I will compare.', 'You can test it now.', 'This is a trial.', 'Tell me when you are ready.'];
const good = ['The new chat is live for health-coach on your phone.', 'The check passed: 7 of 7, and the scorecard shows no silent bots.', 'Waiting for Noam: sign-in code.'];

test('a final message that offers a trial, a test, or a click is refused', () => { for (const t of bad) assert.equal(decide({ text: t, active }).ok, false, t); });
test('plain statements of what is true pass', () => { for (const t of good) assert.equal(decide({ text: t, active }).ok, true, t); });
test('sessions not working a plan task are not checked', () => assert.equal(decide({ text: bad[0], active: null }).ok, true));
test('the last assistant text is read from a transcript', () => {
  const t = [{ type: 'assistant', message: { content: [{ type: 'text', text: 'old' }] } }, { type: 'user', message: { content: 'x' } }, { type: 'assistant', message: { content: [{ type: 'tool_use' }, { type: 'text', text: 'final words' }] } }].map(JSON.stringify).join('\n');
  assert.equal(lastAssistantText(t), 'final words');
});

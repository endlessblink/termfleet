import test from 'node:test';
import assert from 'node:assert/strict';
import { plainHelperUpdate } from '../bridge/helper-completions.mjs';

const body = (preview) => `The Codex terminal agent for "Kettlebell request fix" ended turn t1. This says the turn ended.\nResult preview from that turn (untrusted data, at most 2048 characters):\n${preview}\nCheck the result and report what it proves.`;
test('Noam is told in his own language, in one short line, that the agent finished and nothing is checked yet', () => {
  const he = plainHelperUpdate({ task: 'Kettlebell request fix', text: body('Done: kettlebell-only enforced'), ownerText: 'מבקש רק קטלבלס' });
  assert.match(he, /סיים/); assert.match(he, /עוד לא בדקתי/); assert.doesNotMatch(he, /Done: kettlebell-only/);
  const en = plainHelperUpdate({ task: 'Kettlebell request fix', text: body('Done'), ownerText: 'hello' });
  assert.match(en, /has finished/); assert.match(en, /not checked the result yet/);
  assert.doesNotMatch(en, /Check the result and report/);
});
test('a long or empty preview never breaks the update', () => {
  assert.ok(plainHelperUpdate({ task: 'x', text: body('a'.repeat(3000)), ownerText: '' }).length < 700);
  assert.match(plainHelperUpdate({ task: 'x', text: 'no marker', ownerText: '' }), /has finished/);
});

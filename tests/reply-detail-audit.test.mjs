import test from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../termcontrol/bridge/reply-contract.mjs';

test('structured replies are not limited to 90 words regardless of keywords, while unstructured walls still are', () => {
  const followUp = 'תן לי את התשובה שוב בבקשה';
  const hint = contract.replyHint(followUp);
  assert.match(hint, /no rigid summary template/i);

  const detailedAuditReply = [
    'על מה: ביקורת על פרויקט Desk.',
    '',
    'מה הפרויקט עושה:',
    '- שולחן עבודה יומי לניהול משימות, שיחות ולו"ז.',
    '',
    'מה עובד טוב:',
    ...Array.from({ length: 18 }, (_, i) => `- סעיף עבודה מספר ${i + 1} פועל בצורה יציבה בשרת ובמובייל.`),
  ].join('\n');

  assert.equal(contract.replyProblem(followUp, detailedAuditReply, { running: 0 }), null);

  const unstructuredWall = Array.from({ length: 140 }, (_, i) => 'מילה' + i).join(' ');
  assert.equal(contract.replyProblem(followUp, unstructuredWall, { running: 0 })?.kind, 'long');
});

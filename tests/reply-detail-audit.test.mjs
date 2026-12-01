import test from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../termcontrol/bridge/reply-contract.mjs';

test('review/audit requests are not squeezed into 90-word Done/Not-done status template', () => {
  const auditPrompt = 'תסרוק את הפרויקט ותלמד הכל עליו עם ביקורת על איפה שהוא עומד';
  const hint = contract.replyHint(auditPrompt);
  assert.match(hint, /do NOT squeeze/i);

  const detailedAuditReply = [
    'על מה: ביקורת על פרויקט Desk.',
    '',
    'מה הפרויקט עושה:',
    '- שולחן עבודה יומי לניהול משימות, שיחות ולו"ז.',
    '',
    'מה עובד טוב:',
    ...Array.from({ length: 18 }, (_, i) => `- סעיף עבודה מספר ${i + 1} פועל בצורה יציבה בשרת ובמובייל.`),
  ].join('\n');

  assert.equal(contract.replyProblem(auditPrompt, detailedAuditReply, { running: 0 }), null);

  // Regular short status requests keep the tight 90-word ceiling
  assert.equal(contract.replyProblem('תתקן את הכפתור', detailedAuditReply, { running: 0 })?.kind, 'long');
});

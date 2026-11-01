// Noam 2026-11-01 (R-21560): "this still doesnt look any better" - the saved bot update under the card still pasted the raw report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plainOldUpdate } from '../app/task-card.mjs';
const he = 'עדכון: הסוכן שעבד על "Desk Gmail drafts" סיים. מה שהוא דיווח (ציטוט, עוד לא נבדק): `manual_action_required`: commit `5859a2e9` passed 1,651 tests (https://mail.google.com/mail/u/0/#drafts) עדיין לא בדקתי את התוצאה; אעדכן אותך כשאבדוק.';
const en = 'Update: the agent working on "Desk Gmail drafts" has finished. What it reported (quoted, not yet checked): commit 5859a2e9 passed. I have not checked the result yet; I will tell you what I find.';
test('a saved update that quotes the raw report becomes one short plain sentence', () => {
  assert.equal(plainOldUpdate(he), 'הסוכן שעבד על "Desk Gmail drafts" סיים. עוד לא בדקתי את התוצאה, אעדכן אותך.');
  assert.equal(plainOldUpdate(en), 'The agent working on "Desk Gmail drafts" has finished. I have not checked the result yet; I will tell you what I find.');
});
test('any other text is left exactly as it is', () => {
  assert.equal(plainOldUpdate('Hello there'), 'Hello there');
  assert.equal(plainOldUpdate(''), '');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingQuestionFromRecords } from '../bridge/adapters/codex.mjs';

// S2.77 (Noam R-25598, 9 Nov): a helper ended its turn with "manual_action_required ... Next steps: run X locally,
// then reply granted". Its card said "Finished" and nothing reached Noam as something to answer. A final message
// that hands a step to Noam is an open question until his next message in that session.
const user = (text) => ({ payload: { type: 'message', role: 'user', content: [{ text }] } });
const done = (message, turn = 't1') => ({ payload: { type: 'task_complete', turn_id: turn, last_agent_message: message } });
const BLOCKED = '`manual_action_required` — Saved fixes pass. Next steps\n\nRun lean-ctx allow-path /data/.dev-tmp locally, then reply “granted.” The tool forbids agents from granting this access.';

test('a final message that hands a step to Noam is an open question with his step as the text', () => {
  const q = pendingQuestionFromRecords([user('start'), done(BLOCKED)]);
  assert.ok(q, 'an open question exists');
  assert.equal(q.kind, 'question');
  assert.match(q.title, /lean-ctx allow-path/);
  assert.equal(q.sourceId, 'final:t1');
});

test('it closes when Noam writes again in that session', () => {
  assert.equal(pendingQuestionFromRecords([user('start'), done(BLOCKED), user('granted')]), null);
});

test('an ordinary finish is not a question', () => {
  assert.equal(pendingQuestionFromRecords([user('start'), done('All done. 12 checks pass; the report is saved.')]), null);
});

test('a hook prompt after the finish is not Noam answering', () => {
  assert.ok(pendingQuestionFromRecords([user('start'), done(BLOCKED), user('<hook_prompt>keep going')]));
});

// Noam R-25777/R-25778 (9 Nov, screenshot): the Income-Zen helper's final message said a question was recorded for the BOT.
// It became a card with no question to Noam and no way to answer. A line addressed to the bot is not a card for Noam.
const FOR_THE_BOT = 'התחזית והלוח המקומי מוכנים, והחישובים אומתו.\nNext steps\nmanual_action_required: נרשמה ואומתה שאלה פתוחה לבוט לגבי הרשאת כתיבה ללוח המקורי, כנדרש בהנחיות; עד לבירור הוא נשאר ללא שינוי.';
test('a line about a question recorded for the bot is not a card for Noam', () => {
  assert.equal(pendingQuestionFromRecords([user('start'), done(FOR_THE_BOT)]), null);
});

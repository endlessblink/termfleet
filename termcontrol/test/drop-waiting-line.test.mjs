// S2.99 decision 5 (Noam 10 Nov, by button): a bot waiting on him ends with the question only, never a "Waiting for Noam" sentence.
// Seen again in the real Freelance-desk chat at 10:34 after the wording rules went live, so it is enforced in code, not left to the bot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('a closing "Waiting for Noam" line is dropped when the reply carries a question card; other text is untouched', async () => {
  const src = fs.readFileSync(new URL('../bridge/reply-contract.mjs', import.meta.url), 'utf8');
  assert.match(src, /export function dropWaitingLine\(/, 'the rule exists');
  const { dropWaitingLine } = await import('../bridge/reply-contract.mjs');
  assert.equal(dropWaitingLine('About: Desk losing context\n\nThe new helper cannot start yet.\n\nWaiting for Noam: permission to review those commands before starting the repair.'), 'About: Desk losing context\n\nThe new helper cannot start yet.');
  assert.equal(dropWaitingLine('הקרב מוכן.\nמחכה לך: תשובה על הפציעות.\n'), 'הקרב מוכן.');
  assert.equal(dropWaitingLine('Waiting for Noam: your go-ahead.'), 'Waiting for Noam: your go-ahead.', 'a reply that is only that line is kept');
  assert.equal(dropWaitingLine('The agent is waiting for Noam to answer.\nI will continue after that.'), 'The agent is waiting for Noam to answer.\nI will continue after that.');
  assert.match(fs.readFileSync(new URL('../bridge/bot-result-publication.mjs', import.meta.url), 'utf8'), /if \(asked\?\.question && asked\.text\) asked\.text = dropWaitingLine\(asked\.text\)/);
});

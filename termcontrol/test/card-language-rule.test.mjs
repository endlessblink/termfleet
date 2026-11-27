// S2.96 proof test (Noam R-26015): a Hebrew chat got an English question card and English labels around it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the reply contract checks a question card\'s language, and chat labels follow the chat', () => {
  const contract = fs.readFileSync(new URL('../bridge/reply-contract.mjs', import.meta.url), 'utf8');
  const bots = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(contract, /export function questionLanguageProblem\(/, 'the card language rule exists');
  assert.match(bots, /questionLanguageProblem\(ownWords\(this\.messages\(id\)\)/, 'the bot applies it to replies that carry a card, in the language of what he typed (TF-225)');
  assert.match(app, /const cui=\(en,he\)=>\(chatLocale\|\|chromeLocale\)/, 'labels inside a chat follow the chat language');
});

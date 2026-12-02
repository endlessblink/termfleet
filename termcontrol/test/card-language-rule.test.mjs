// S2.96 proof test (Noam R-26015): a Hebrew chat got an English question card and English labels around it.
// 28 Nov, his change (R-35637 "אפשר אולי לעשות toggle שמשנה את השפה לעברית או אנגלית אבל הערבוב הזה לא עובד", and his
// button yes on rows.html "סרגל ותפריט"): the app's labels follow ONE switch, not the chat. The bot's own card still answers in
// the language he typed; that part of S2.96 stands.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the reply contract checks a question card\'s language, and chat labels follow the one language switch', () => {
  const contract = fs.readFileSync(new URL('../bridge/reply-contract.mjs', import.meta.url), 'utf8');
  const bots = fs.readFileSync(new URL('../bridge/bot-result-publication.mjs', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(contract, /export function questionLanguageProblem\(/, 'the card language rule exists');
  assert.match(bots, /questionLanguageProblem\(ownWords\(this\.messages\(id\)\)/, 'the bot applies it to replies that carry a card, in the language of what he typed (TF-225)');
  assert.match(app, /const cui=ui;/, 'labels inside a chat follow the one switch');
  assert.match(app, /const chromeLocale=localStorage\.getItem\('termcontrol-language'\)==='en'\?'en':'he';/, 'one stored switch, Hebrew unless he picks English');
  assert.doesNotMatch(app, /chatLocaleOf|navigator\.language\.startsWith\('he'\)\?'he':'en'/, 'neither his last message nor the browser decides the language');
});

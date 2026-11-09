import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { waitingWithoutCard, claimsWaiting } from '../bridge/waiting-claim.mjs';

test('waiting for his answer with no open card is flagged', () => {
  assert.equal(waitingWithoutCard('I am waiting for your answer to the access question shown above.', { rows: [] }), true);
});
test('the same words with an open question card are fine', () => {
  const rows = [{ role: 'bot', question: { options: ['Yes', 'No'] } }];
  assert.equal(waitingWithoutCard('Waiting for your answer.', { rows }), false);
});
test('a resolved card does not count; a reply that carries its own question is fine', () => {
  const rows = [{ role: 'bot', question: {}, questionResolution: { state: 'answered' } }];
  assert.equal(waitingWithoutCard('Waiting for your answer.', { rows }), true);
  assert.equal(waitingWithoutCard('Waiting for your answer.', { hasQuestion: true, rows: [] }), false);
});
test('ordinary status text is not a waiting claim', () => {
  assert.equal(claimsWaiting('The helper is working on the scan.'), false);
});
test('the bot wires the check into its reply guard', () => {
  assert.match(fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8'), /waitingWithoutCard\(/);
});

test('a Hebrew or English claim of a permission "shown above" with no open card is caught (Noam R-25984)', async () => {
  const { waitingWithoutCard } = await import('../bridge/waiting-claim.mjs');
  assert.equal(waitingWithoutCard('ההעברה עדיין ממתינה להרשאת הגישה שהצגתי למעלה; שום קובץ לא הועבר.', { rows: [] }), true);
  assert.equal(waitingWithoutCard('The move is waiting for the access permission I showed above.', { rows: [] }), true);
  assert.equal(waitingWithoutCard('ההעברה עדיין ממתינה להרשאת הגישה שהצגתי למעלה.', { rows: [{ role: 'bot', question: { text: 'x', options: ['a'] } }] }), false);
});

// Real replies, 9 Nov 22:23-23:22 (Income-Zen and pc-helper): each said an approval or answer was waiting on a card that did not exist.
test('the suffixed Hebrew forms and "the request appears above / in the card" are waiting claims; a plain status is not', () => {
  for (const said of ['הפרומט נשמר בסקיל ונבדק. הוספתו לספרייה המשותפת עדיין ממתינה לאישורך בכרטיס שנוצר.', 'החוק לכל הסוכנים עדיין לא הותקן; בקשת הגישה מופיעה למעלה, ואין צורך לבדוק שוב את ההעברה.', 'ההרשאה להתקנת החוק עדיין ממתינה לתשובתך.'])
    assert.equal(waitingWithoutCard(said, { rows: [] }), true, said);
  for (const plain of ['אישורך התקבל, והסקיל נשמר.', 'התיקייה הועברה ובדקתי שכל הפריטים נשמרו.', 'הסוכן ממתין לסיום הבדיקה.']) assert.equal(claimsWaiting(plain), false, plain);
});

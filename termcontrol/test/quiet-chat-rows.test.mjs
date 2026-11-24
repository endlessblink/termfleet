// S2.99 (Noam 10 Nov, decided by button on his real pc-helper and Food-Fight screens; mockup docs/design/quiet-bot-chat-2026-11-10).
// Rows written for the bot and small lines he does not use are not drawn in his chat; real messages and real hand-offs stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { foldHousekeeping, isNotForNoam } from '../app/housekeeping.mjs';

test('rows written for the bot, "Message received" and "job and rules" are not drawn; his words, answers and real hand-offs are', () => {
  const rows = [
    { id: 1, role: 'operator', text: 'need better explanation non technical on what is being done' },
    { id: 2, role: 'note', text: 'ההודעה התקבלה.' },
    { id: 3, role: 'event', text: 'NOT delivered: Your 4 messages to terminal terminal-76bb7062-56dd remain stored because that terminal was closed (first one: "Noam’s words: ...").' },
    { id: 4, role: 'event', text: 'The Codex terminal agent for "Check unfinished requests" ended turn 01a1c21f. This says the turn ended, not that its work succeeded.' },
    { id: 5, role: 'event', text: 'The recorded snapshot for finished Codex turn 01a1 became closeable.' },
    { id: 6, role: 'handoff', text: 'NOT sent: the agent is busy and this is not a new request.' },
    { id: 7, role: 'handoff', text: 'Check unfinished requests', to: 'codex' },
    { id: 8, role: 'system', text: "Noam set Food-Fight's job and rules." },
    { id: 9, role: 'event', text: 'Check unfinished requests · still working · running 5 min' },
    { id: 10, role: 'bot', text: 'Updating the fight now; the new video is ready in about 10 minutes.' },
    { id: 11, role: 'note', text: 'Message received.' },
  ];
  assert.deepEqual(foldHousekeeping(rows).map((m) => m.id), [1, 7, 9, 10]);
  assert.equal(isNotForNoam({ role: 'bot', text: 'NOT delivered: this is the bot quoting it' }), false, 'a bot reply is never hidden');
  assert.equal(isNotForNoam({ role: 'operator', text: 'Message received.' }), false, 'his own words are never hidden');
  assert.equal(isNotForNoam({ role: 'event', system: 'helper-completion', text: 'Agent · turn ended; result unverified.' }), false, 'the helper\'s own short finish line stays');
});

test('the "Your answers" fold is gone from replies', () => {
  const app = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(app, /function replyDetailsHtml\(mid,list\)\{\n[^\n]*\n  if\(mid!==undefined\)return '';/);
});

test('the standing instructions carry his chat rules, and bookkeeping talk in Hebrew is caught', async () => {
  const { QUIET_CHAT_RULES, replyProblem } = await import('../bridge/reply-contract.mjs');
  assert.equal(QUIET_CHAT_RULES.length, 4);
  assert.match(QUIET_CHAT_RULES.join(' '), /what you are doing with his answer now[\s\S]*Never tell Noam about your own tracking[\s\S]*the questions above[\s\S]*start a new helper/);
  assert.match(fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8'), /\.\.\.QUIET_CHAT_RULES\.map/);
  assert.equal(replyProblem('אכזרי ועקוב מדם', 'הסיכום נמסר. כלי הבקשות לא מציג כאן בקשה שניתן לסגור, ולכן הסימון נשאר לא מאומת.')?.kind, 'plumbing');
  assert.equal(replyProblem('אכזרי ועקוב מדם', 'מעדכן עכשיו את הקרב. הסרטון החדש יהיה מוכן בעוד 10 דקות.') ?? null, null);
});

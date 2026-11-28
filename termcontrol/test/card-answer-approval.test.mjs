// R-35696 (Noam, 28 Nov: "תפסיק לבקש אישורים מילוליים כל הזמן!"; 27 Nov: a press is enough). His answer on a question card is
// recorded with its own request id (the card's question, the option he pressed, the session and the time). The design gate accepts
// that id as approval of the mockup the card names, so a typed sentence is never needed.
// 28 Nov fix (his real press in the manager's session was not recorded): in the desktop app his click reaches the tool through the
// permission card, which puts the answers into the tool's input. Whether an answer is his is decided by whether the MODEL itself
// wrote answers into its own call (read from the session record's tool_use for that call), never by answers being present.
// When the record cannot be read, nothing is recorded and one line says why: a refusal is never silent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hook } from '../../scripts/termfleet-asks.mjs';
import { loadLedger, captureCardAnswer } from '../bridge/requirements.mjs';
import { cardApproval } from '../../scripts/lib/design-gate.mjs';

const question = 'איזה כיוון לשורות בשיחה לבנות? (הדף פתוח בחלונית הדפדפן: docs/design/coach-rows-2026-11-28/rows.html)';
const options = [{ label: 'כיוון א, דוח בשורות (Recommended)', description: 'הכי קרוב להיום' }, { label: 'כיוון ב, כרטיס לתשובה', description: 'כבד יותר' }, { label: 'לא עכשיו', description: 'לא לבנות' }];
const asked = { questions: [{ question, header: 'כיוון לשורות', options, multiSelect: false }] };
// The session record line of the model's own call. `own` is what the model itself put into the call.
const modelCall = (own = asked) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_card_1', name: 'AskUserQuestion', input: own }] } });
// The desktop app's payload: the permission card put his answer into tool_input; the result carries it too.
const card = (answer, { inputAnswers = true, resultAnswers = true } = {}) => ({
  hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', session_id: 'sess-1', tool_use_id: 'toolu_card_1', cwd: '/r/termfleet',
  transcript_path: '/tmp/t.jsonl', tool_input: { ...asked, ...(inputAnswers ? { answers: { [question]: answer } } : {}) },
  tool_response: { ...asked, ...(resultAnswers ? { answers: { [question]: answer } } : {}) },
});
const fixture = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-answer-'));
  const mockupDir = path.join(dir, 'docs/design/coach-rows-2026-11-28');
  fs.mkdirSync(mockupDir, { recursive: true });
  const mockup = path.join(mockupDir, 'rows.html'); fs.writeFileSync(mockup, '<html></html>');
  return { dir, mockup, ledger: path.join(dir, 'ledger.jsonl'), env: { TERMFLEET_REQ_DIR: dir, TERMFLEET_PROJECT: 'termfleet' } };
};
const run = (f, payload, lines = [modelCall()]) => hook(payload, { readLines: () => lines, env: f.env });
const pressed = (f, answer, shape) => { run(f, card(answer, shape)); return [...loadLedger({ dir: f.dir }).items.values()].at(-1)?.id; };
const captures = (f) => [...loadLedger({ dir: f.dir }).items.values()].filter((it) => /^card-/.test(it.kind || ''));

test('his press in the desktop app (answers put into the call by the permission card) is recorded once, with its own id', () => {
  const f = fixture();
  pressed(f, 'כיוון א, דוח בשורות (Recommended)');
  pressed(f, 'כיוון א, דוח בשורות (Recommended)');   // the same result again is not a second answer
  const items = captures(f);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'card-press');
  const raw = fs.readFileSync(f.ledger, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.e === 'capture');
  assert.equal(raw.words, 'כיוון א, דוח בשורות (Recommended)');
  assert.equal(raw.question, question);
  assert.equal(raw.session, 'sess-1');
  assert.ok(Number.isFinite(raw.at));
  assert.equal(items[0].status, 'context', 'a card answer is his answer to a question, not new work to take');
});

test('the older shape (answers only in the result) is still recorded', () => {
  const f = fixture();
  pressed(f, 'כיוון ב, כרטיס לתשובה', { inputAnswers: false });
  assert.deepEqual(captures(f).map((it) => it.kind), ['card-press']);
});

test('answers the model wrote into its own call are never recorded as his, and one line says so', () => {
  const f = fixture();
  const own = { ...asked, answers: { [question]: 'כיוון א, דוח בשורות (Recommended)' } };
  const out = run(f, card('כיוון א, דוח בשורות (Recommended)'), [modelCall(own)]);
  assert.equal(captures(f).length, 0);
  assert.match(String(out?.systemMessage || ''), /not recorded/i);
  assert.match(String(out?.systemMessage || ''), /agent|model/i);
});

test('when the session record cannot be read, nothing is recorded and one line says why', () => {
  const f = fixture();
  const out = run(f, card('כיוון א, דוח בשורות (Recommended)'), []);
  assert.equal(captures(f).length, 0);
  assert.match(String(out?.systemMessage || ''), /not recorded/i);
  assert.match(String(out?.systemMessage || ''), /session record/i);
  assert.equal(captureCardAnswer({ tool_name: 'AskUserQuestion', tool_input: { questions: [] }, tool_response: 'not a result' }, { dir: f.dir, source: 's', project: 'p', modelInput: asked }).recorded.length, 0);
});

test('the design gate accepts his press as approval of the mockup the card names, and nothing else', () => {
  const f = fixture();
  const id = pressed(f, 'כיוון א, דוח בשורות (Recommended)');
  assert.deepEqual(cardApproval(id, f.mockup, { ledger: f.ledger }), { ok: true, words: 'כיוון א, דוח בשורות (Recommended)' });
  assert.equal(cardApproval(id, path.join(path.dirname(f.mockup), 'other.html'), { ledger: f.ledger }).ok, false, 'a card about another page approves nothing here');
  assert.equal(cardApproval('R-999', f.mockup, { ledger: f.ledger }).ok, false);
  const typed = fixture(); const typedId = pressed(typed, 'my own words, typed under Other');
  assert.equal(cardApproval(typedId, typed.mockup, { ledger: typed.ledger }).ok, false, 'typed words on a card are his, but not a press: the typed path stays as before');
  const no = fixture(); const noId = pressed(no, 'לא עכשיו');
  assert.equal(cardApproval(noId, no.mockup, { ledger: no.ledger }).ok, false, 'a refusing option approves nothing');
});

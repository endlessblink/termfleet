// R-35696 (Noam, 28 Nov: "תפסיק לבקש אישורים מילוליים כל הזמן!"; 27 Nov: a press is enough). His answer on a question card is
// recorded with its own request id (the card's question, the option he pressed, the session and the time), written only from the
// card's result that his click produced, never from words an agent supplied. The design gate accepts that id as approval of the
// mockup the card names, so a typed sentence is never needed.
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
const card = (answer, extraInput = {}) => ({
  hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', session_id: 'sess-1', tool_use_id: 'toolu_card_1', cwd: '/r/termfleet',
  transcript_path: '/tmp/t.jsonl', tool_input: { questions: [{ question, header: 'כיוון לשורות', options, multiSelect: false }], ...extraInput },
  tool_response: { questions: [{ question, header: 'כיוון לשורות', options, multiSelect: false }], answers: { [question]: answer } },
});
const fixture = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-answer-'));
  const mockupDir = path.join(dir, 'docs/design/coach-rows-2026-11-28');
  fs.mkdirSync(mockupDir, { recursive: true });
  const mockup = path.join(mockupDir, 'rows.html'); fs.writeFileSync(mockup, '<html></html>');
  return { dir, mockup, ledger: path.join(dir, 'ledger.jsonl'), env: { TERMFLEET_REQ_DIR: dir, TERMFLEET_PROJECT: 'termfleet' } };
};
const pressed = (f, answer) => { hook(card(answer), { readLines: () => [], env: f.env }); return [...loadLedger({ dir: f.dir }).items.values()].at(-1)?.id; };

test('his press on a card is recorded once with its own id: question, the option he pressed, session and time', () => {
  const f = fixture();
  pressed(f, 'כיוון א, דוח בשורות (Recommended)');
  pressed(f, 'כיוון א, דוח בשורות (Recommended)');   // the same result again is not a second answer
  const items = [...loadLedger({ dir: f.dir }).items.values()].filter((it) => it.kind === 'card-press');
  assert.equal(items.length, 1);
  const raw = fs.readFileSync(f.ledger, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.e === 'capture');
  assert.equal(raw.words, 'כיוון א, דוח בשורות (Recommended)');
  assert.equal(raw.question, question);
  assert.equal(raw.session, 'sess-1');
  assert.ok(Number.isFinite(raw.at));
  assert.equal(items[0].status, 'context', 'a card answer is his answer to a question, not new work to take');
});

test('words an agent put into the card itself are never recorded as his', () => {
  const f = fixture();
  hook(card('כיוון א, דוח בשורות (Recommended)', { answers: { [question]: 'כיוון א, דוח בשורות (Recommended)' } }), { readLines: () => [], env: f.env });
  assert.equal(captureCardAnswer({ tool_name: 'AskUserQuestion', tool_input: { questions: [] }, tool_response: 'not a result' }, { dir: f.dir, source: 's', project: 'p' }).length, 0);
  assert.equal([...loadLedger({ dir: f.dir }).items.values()].length, 0);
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

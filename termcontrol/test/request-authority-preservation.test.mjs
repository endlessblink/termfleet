import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// A temporary copied-module directory allows the exact same controls to prove
// the rejected canonical dirty behavior, without editing either checkout.
const moduleUrl = name => process.env.TF_AUTHORITY_TEST_MODULE_DIR
  ? pathToFileURL(path.join(process.env.TF_AUTHORITY_TEST_MODULE_DIR, name))
  : new URL(`../bridge/${name}`, import.meta.url);
const { loadLedger, record } = await import(moduleUrl('requirements.mjs'));
const { withQuestionStates } = await import(moduleUrl('question-state.mjs'));
const { promptObservation } = await import(moduleUrl('prompt-lifecycle.mjs'));

test('an unscoped stale archive event cannot retire partial work or clear its missing proof', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-authority-preservation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const events = [
    { e: 'capture', id: 'R-1', n: 1, words: 'Finish the assigned repair', source: 'bot:fixture', project: 'fixture', at: 1, topics: [] },
    { e: 'assign', id: 'R-1', pane: 'terminal-fixture', delivery: 'D-aabbccdd', at: 2 },
    { e: 'status', id: 'R-1', status: 'partial', open: ['installed result still unverified'], at: 3 },
  ];
  fs.writeFileSync(path.join(dir, 'ledger.jsonl'), events.map(row => JSON.stringify(row)).join('\n') + '\n');
  try { record([{ e: 'archive-stale', at: 4 }], { dir }); }
  catch (error) { assert.match(error.message, /archive|scope|authority|unsupported|unknown/i); }
  const item = loadLedger({ dir }).items.get('R-1');
  assert.equal(item.status, 'partial');
  assert.deepEqual(item.open, ['installed result still unverified']);
  assert.deepEqual(item.assigned, [{ pane: 'terminal-fixture', delivery: 'D-aabbccdd', at: 2, by: null }]);
});

test('unrelated owner text, a routine and a bot reply leave the original approval question pending', () => {
  const messages = [
    { id: 'approval', role: 'bot', question: { text: 'May I deploy the change?', options: ['Approve', 'Decline'] } },
    { id: 'unrelated', role: 'operator', origin: 'owner', text: 'What is the weather?' },
    { id: 'routine', role: 'operator', origin: 'system', text: 'Approve' },
    { id: 'reply', role: 'bot', text: 'Sunny.' },
  ];
  assert.equal(withQuestionStates(messages)[0].questionResolution, undefined);
});

test('an unreadable screen with an idle sidecar does not prove an approval absent', () => {
  const pane = { id: 'terminal-fixture', provider: 'claude', sessionId: 'fixture-session', alive: true, turn: 'idle' };
  const card = { provider: pane.provider, sessionId: pane.sessionId };
  for (const screen of ['', '   ']) assert.equal(promptObservation({ card, pane, screen }), 'unknown');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ownerTextOf, loadLedger, captureMessage } from '../bridge/requirements.mjs';
import { asksFrom, hook, injected } from '../../scripts/termfleet-asks.mjs';
const { Bots } = await import(process.env.TC_TEST_SOURCE_ROOT
  ? pathToFileURL(path.join(process.env.TC_TEST_SOURCE_ROOT, 'termcontrol/bridge/bots.mjs')).href
  : new URL('../bridge/bots.mjs', import.meta.url).href);

test('actual coordination input stays agent input through submit, transcript, compact and Stop', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-coordination-hook-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const id = 'aaaaaaaaaaaa', generationId = 'hook-fixture-generation';
  const folder = path.join(root, 'bots', id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify({ id, generationId,
    provider: 'claude', active: 'codex', cwd: root, queued: [], sessions: {} }));
  const bots = new Bots({ dir: path.join(root, 'bots') });
  bots.drain = () => {};
  // This fixture verifies attribution only; real readiness refusal is exercised
  // by the authenticated coordination process tests.
  bots.preflight = () => ({ ok: true, problems: [] });
  bots.requirementsDir = path.join(root, 'requirements');
  const [item] = captureMessage({ source: `bot:${id}`, project: 'fixture', msgId: 'original-owner', text: 'Check the result of the existing work.' }, { dir: bots.reqDir() });
  // This envelope-only fixture uses an already answered own request.
  fs.appendFileSync(path.join(bots.reqDir(), 'ledger.jsonl'), JSON.stringify({v:1,e:'status',id:item.id,status:'answered',at:Date.now(),note:'Fixture result already checked.'})+'\n');
  bots.append(id, { role: 'operator', id: 'original-owner', text: 'Check the result of the existing work.' });
  const sent = bots.send(id, 'Check the existing verified result; do not create a new owner request.', {
    requestIds: [item.id], from: { kind: 'agent', id: 'termfleet-repair', name: 'TermFleet repair' },
    expected: { generationId, ownerMessageId: 'original-owner', provider: 'codex', requireIdle: true }, sendId: 'hook-coordinate-once',
  });
  assert.equal(sent.ok, true);
  const prompt = bots.queues.get(id)[0];
  assert.equal(injected(prompt), true);
  assert.equal(ownerTextOf(prompt), null);
  const transcript = path.join(root, 'synthetic-conversation.jsonl');
  const lines = [JSON.stringify({ type: 'response_item', payload: { type: 'message',
    role: 'user', content: [{ type: 'input_text', text: prompt }] } })];
  const env = { TERMFLEET_REQ_DIR: path.join(root, 'requirements'), TERMFLEET_PROJECT: 'termfleet',
    TERMFLEET_BOT_ID: id };
  assert.deepEqual(asksFrom(lines), []);
  assert.equal(hook({ hook_event_name: 'UserPromptSubmit', prompt, transcript_path: transcript },
    { readLines: () => [], env }), null);
  assert.equal(hook({ hook_event_name: 'SessionStart', source: 'compact', transcript_path: transcript },
    { readLines: () => lines, env }), null);
  assert.equal(hook({ hook_event_name: 'Stop', transcript_path: transcript,
    last_assistant_message: 'The existing result was checked.' }, { readLines: () => lines, env }), null);
  assert.equal(loadLedger({ dir: env.TERMFLEET_REQ_DIR }).items.size, 1);
});

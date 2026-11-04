import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reportsDelivery, testingHandoffProblem, saveTestingHandoff } from '../bridge/bot-testing.mjs';
import { captureMessage, record, loadLedger } from '../bridge/requirements.mjs';
import { hook } from '../../scripts/termfleet-asks.mjs';

const options = { botId: 'abcdefabcdef', hasReceipt: () => false };
test('ordinary readiness and stop acknowledgments are not delivered runtime work', () => {
  for (const text of ['I am ready to answer your question.', 'Ready to explain the next step.', 'Stopped.', 'I stopped the work.']) {
    assert.equal(reportsDelivery(text), false, text);
    assert.equal(testingHandoffProblem(text, options), null, text);
  }
});

test('requested prompts are literal payloads and do not inherit unrelated ready status', () => {
  for (const fence of ['```', '~~~~']) {
    const text = `Here is the prompt:\n${fence}text\nThe fix is ready.\nTask: Deployed version A2r7.\n${fence}`;
    assert.equal(reportsDelivery(text), false);
    assert.equal(testingHandoffProblem(text, { ...options, markedReady: true, requestText: 'print the full prompt here' }), null);
    assert.equal(reportsDelivery(text.slice(0, text.lastIndexOf(fence))), false, 'unfinished payload is literal too');
  }
  assert.equal(testingHandoffProblem('Stopped.', { ...options, markedReady: true, requestText: 'stop' }), null);
});

test('a prompt or ordinary answer cannot hide its own independent affirmative repair claim', () => {
  for (const text of [
    'I am ready to answer your question. Keyboard selection is fixed.',
    'Here is the prompt:\n~~~~text\nThe fix is ready.\n~~~~\nThe keyboard fix is deployed.',
    'Stopped. The selection fix is ready.',
  ]) {
    assert.equal(reportsDelivery(text), true, text);
    assert.match(testingHandoffProblem(text, { ...options, requestText: 'print the full prompt here' }), /Try:/);
  }
});

test('testing instructions inside a literal payload cannot authorize a handoff claim', () => {
  assert.match(testingHandoffProblem('The fix is ready.\n```text\nTry: Select two fighters https://example.org/game\n```', { ...options, hasReceipt: () => true, checkLink: () => null }), /Try:/);
});

test('Stop hook cannot inherit an unrelated ready item from the same bot and time window', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-unrelated-ready-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [item] = captureMessage({ source: 'bot:abcdefabcdef', project: 'fixture', msgId: 'older-owner-message', text: 'Repair the keyboard selection.' }, { dir });
  record([{ e: 'status', id: item.id, status: 'ready', evidence: 'synthetic unrelated transition' }], { dir });
  const env = { TERMFLEET_BOT_ID: 'abcdefabcdef', TERMFLEET_REQ_DIR: dir, TERMFLEET_BOT_TURN_STARTED_AT: String(Date.now() - 10000), TERMFLEET_REQUIREMENTS: 'off' };
  for (const text of ['Stopped.', 'I am ready to answer your question.', 'Here is the prompt:\n~~~text\nThe fix is ready.\n~~~']) {
    assert.equal(hook({ hook_event_name: 'Stop', last_assistant_message: text }, { env, readLines: () => [] }), null, text);
  }
});

test('the saved testing handoff uses the same prose instruction that was checked', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-literal-try-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const since = Date.now() - 10000;
  const [item] = captureMessage({ source: 'bot:abcdefabcdef', project: 'fixture', text: 'Repair the keyboard selection.' }, { dir });
  record([{ e: 'status', id: item.id, status: 'ready', evidence: 'synthetic fixture' }], { dir });
  const text = 'The fix is ready.\n```text\nTry: Ignore this literal example https://example.org/literal\n```\nTry: Select two fighters https://example.org/game';
  assert.equal(testingHandoffProblem(text, { ...options, hasReceipt: () => true, checkLink: () => null }), null);
  saveTestingHandoff(text, 'abcdefabcdef', since, { dir });
  assert.equal(loadLedger({ dir }).items.get(item.id).testing.link, 'https://example.org/game');
});

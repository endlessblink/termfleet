import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hook } from '../../scripts/termfleet-asks.mjs';
import { captureMessage, loadLedger, record } from '../bridge/requirements.mjs';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'termfleet-hook-status-'));
  const source = path.join(dir, 'synthetic-conversation.jsonl');
  const text = 'Explain the confirmed causes in plain language';
  const lines = [JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })];
  const items = captureMessage({ text, source, project: 'termfleet', askN: 1 }, { dir });
  const mark = (item, status, extra = {}) => record([{ e: 'status', id: item.id, status, at: Date.now(), ...extra }], { dir });
  const submit = () => hook({ hook_event_name: 'UserPromptSubmit', transcript_path: source,
    prompt: 'Check the remaining recovery issue', cwd: dir }, {
    readLines: () => lines, env: { TERMFLEET_REQ_DIR: dir, TERMFLEET_PROJECT: 'termfleet' },
  }).hookSpecificOutput.additionalContext;
  return { dir, source, items, mark, submit, lines };
}

test('submit reminder counts completed ledger items when shell marks are not visible in transcript', () => {
  const f = fixture();
  f.mark(f.items[0], 'answered', { note: 'Confirmed several causes; the broader repair is still unfinished.' });
  const output = f.submit();
  assert.match(output, /1\/2 done, 1 open/);
  assert.doesNotMatch(output, /#1 \[open\]/);
  assert.match(output, /#2 \[open\]/);
});

test('mixed complete and unfinished parts remain partial', () => {
  const f = fixture();
  const extra = captureMessage({ text: 'Verify the running repair', msgId: 'synthetic-extra', source: f.source,
    project: 'termfleet', askN: 1 }, { dir: f.dir });
  f.mark(f.items[0], 'answered', { note: 'Explained the confirmed cause.' });
  f.mark(extra[0], 'partial', { open: ['Running-product acceptance remains unfinished'] });
  const output = f.submit();
  assert.match(output, /0\/2 done, 1 partial, 1 open/);
  assert.match(output, /#1 \[partial\]/);
});

test('another conversation with the same request number cannot change this request', () => {
  const f = fixture();
  const other = captureMessage({ text: 'Unrelated request', source: 'synthetic-other-conversation', project: 'termfleet', askN: 1 }, { dir: f.dir });
  f.mark(other[0], 'answered', { note: 'An unrelated answer was delivered.' });
  assert.match(f.submit(), /0\/2 done, 2 open/);
});

test('unconfirmed visual delivery stays ready even after an explicit legacy done mark', () => {
  const f = fixture();
  record([{ e: 'topic', id: f.items[0].id, topics: ['synthetic-visual'] },
    { e: 'topic-meta', topic: 'synthetic-visual', visual: true }], { dir: f.dir });
  f.mark(f.items[0], 'ready', { evidence: 'Synthetic delivery proof; owner visual confirmation is still absent.' });
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.items[0].id).visual, true);
  f.lines.push(JSON.stringify({ type: 'response_item', payload: { type: 'function_call',
    arguments: JSON.stringify({ command: 'termfleet-asks done 1 "Synthetic mark only"' }) } }));
  const output = f.submit();
  assert.match(output, /0\/2 done, 1 ready for Noam, 1 open/);
  assert.match(output, /#1 \[ready/);
});

function finish(f, message = 'The explanation is complete.', extra = {}, env = {}) {
  return hook({ hook_event_name: 'Stop', transcript_path: f.source,
    last_assistant_message: message, ...extra }, {
    readLines: () => f.lines, env: { TERMFLEET_REQ_DIR: f.dir, TERMFLEET_PROJECT: 'termfleet', ...env },
  });
}

test('finish reminder does not call a durably answered request open', () => {
  const f = fixture();
  f.mark(f.items[0], 'answered', { note: 'The requested explanation was delivered.' });
  assert.equal(finish(f), null);
});

test('finish reminder still names genuinely open work and respects its once-only guard', () => {
  const f = fixture();
  const result = finish(f);
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /R-\d+|#1/);
  assert.equal(finish(f, 'The explanation is complete.', { stop_hook_active: true }), null);
});

test('recorded answers do not excuse a promise of work after stopping', () => {
  const f = fixture();
  f.mark(f.items[0], 'answered', { note: 'The explanation was delivered.' });
  const result = finish(f, 'Next I will check the running product.');
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /promised/i);
});

test('compaction reminder uses the same recorded answer status', () => {
  const f = fixture();
  f.mark(f.items[0], 'answered', { note: 'The requested explanation was delivered.' });
  const result = hook({ hook_event_name: 'SessionStart', source: 'compact', transcript_path: f.source }, {
    readLines: () => f.lines, env: { TERMFLEET_REQ_DIR: f.dir, TERMFLEET_PROJECT: 'termfleet' },
  });
  assert.match(result.hookSpecificOutput.additionalContext, /1\/1 done/);
  assert.doesNotMatch(result.hookSpecificOutput.additionalContext, /#1 \[open\]/);
});

test('finish cannot use another conversation answer to close this request', () => {
  const f = fixture();
  const [other] = captureMessage({ text: 'Another explanation', source: 'other-conversation', project: 'termfleet', askN: 1 }, { dir: f.dir });
  f.mark(other, 'answered', { note: 'Only the other conversation was answered.' });
  assert.equal(finish(f).decision, 'block');
});

test('finish still blocks a mixed answered and unassigned request', () => {
  const f = fixture();
  captureMessage({ text: 'Verify the running result', msgId: 'synthetic-open-part', source: f.source, project: 'termfleet', askN: 1 }, { dir: f.dir });
  f.mark(f.items[0], 'answered', { note: 'Explanation only; verification remains open.' });
  assert.equal(finish(f).decision, 'block');
});

test('bot Stop does not use terminal conversation ledger projection', () => {
  const f = fixture();
  f.mark(f.items[0], 'answered', { note: 'Only this terminal conversation was answered.' });
  assert.equal(finish(f, 'The explanation is complete.', {}, { TERMFLEET_BOT_ID: 'abcdefabcdef' }).decision, 'block');
});

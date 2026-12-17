// Q.51 E (17 Dec 2026): one quiet Hebrew line under his phone message: נשלח -> נשלח · Claude קרא, or after ~30 s unread,
// a plain sentence with "לשלוח שוב".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pendingStatus, readLine, lastReadIndex, sentLine, UNREAD_AFTER_MS } from '../app/message-status.mjs';

const t0 = 1_700_000_000_000;

test('sending, then sent, in Hebrew', () => {
  assert.deepEqual(pendingStatus({ text: 'hi', at: t0 }, { now: t0 }), { text: 'שולח…', resend: false });
  assert.deepEqual(pendingStatus({ text: 'hi', at: t0, delivered: true }, { now: t0 + 5000, provider: 'claude' }), { text: 'נשלח', resend: false });
});

test('not read within ~30 s says so plainly and offers to send again', () => {
  const st = pendingStatus({ text: 'hi', at: t0, delivered: true }, { now: t0 + UNREAD_AFTER_MS + 1, provider: 'codex' });
  assert.equal(st.text, 'Codex עוד לא קרא את ההודעה');
  assert.equal(st.resend, true);
  assert.equal(UNREAD_AFTER_MS, 30_000);
});

test('a pane without a record (a plain shell) never claims "not read"', () => {
  assert.equal(sentLine({ text: 'ls', at: t0 - 120_000, delivered: true }), 'נשלח');
});

test('read line names the agent', () => {
  assert.equal(readLine('claude'), 'נשלח · Claude קרא');
  assert.equal(readLine('codex'), 'נשלח · Codex קרא');
});

test('the read line goes under his latest message only while the agent has not answered it', () => {
  assert.equal(lastReadIndex([{ kind: 'assistant' }, { kind: 'user' }, { kind: 'tool' }]), 1);
  assert.equal(lastReadIndex([{ kind: 'user' }, { kind: 'assistant' }]), -1);
  assert.equal(lastReadIndex([{ kind: 'user' }, { kind: 'user', localApproval: true }]), 0);
});

test('the chat uses the line, and "לשלוח שוב" goes through the composer send', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /pendingMessageHtml\(entry,d\.pane\.provider\)/);
  assert.match(html, /readLine\(d\.pane\.provider/);
  assert.match(html, /class="resend-message"/);
  assert.match(html, /bar\.resend=text=>/);
  assert.ok(!/sent — waiting for the agent to read it/.test(html), 'old English line is gone');
});

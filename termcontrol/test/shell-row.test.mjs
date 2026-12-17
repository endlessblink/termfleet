import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shellRowState, SHELL_RESULT_KEEP_MS } from '../app/shell-row.mjs';

const now = 1_800_000_000_000;
const shell = (shellCommand, extra = {}) => ({ provider: 'shell', turn: 'idle', shellCommand, ...extra });

test('a running command reads "עובד" with the command', () => {
  const row = shellRowState(shell({ command: 'npm test', startedAt: now - 5000, endedAt: null }, { turn: 'working' }), { now });
  assert.equal(row.kind, 'working');
  assert.equal(row.words, 'עובד');
  assert.equal(row.command, 'npm test');
});

test('a finished command reads "הסתיים" for half an hour, then "פנוי"', () => {
  const pane = shell({ command: 'ls', lastExit: 0, endedAt: now - 60_000 });
  assert.equal(shellRowState(pane, { now }).words, 'הסתיים');
  const later = shellRowState(pane, { now: now - 60_000 + SHELL_RESULT_KEEP_MS + 1 });
  assert.equal(later.kind, 'idle');
  assert.equal(later.words, 'פנוי');
  assert.equal(later.command, 'ls');
});

test('a failed command reads "נכשל · קוד N"', () => {
  const row = shellRowState(shell({ command: 'make', lastExit: 2, endedAt: now - 1000 }), { now });
  assert.equal(row.kind, 'failed');
  assert.equal(row.words, 'נכשל · קוד 2');
});

test('a terminal asking for something reads "מחכה לך"', () => {
  const row = shellRowState(shell({ command: 'sudo apt update', endedAt: null }), { now, state: 'needs-you' });
  assert.equal(row.words, 'מחכה לך');
});

test('agent chats are left alone', () => {
  assert.equal(shellRowState({ provider: 'claude', turn: 'working' }, { now }), null);
});

test('the terminals list uses the shell row for plain terminals', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /shellRowState\(p,/);
  assert.match(html, /STATE_MARK\.failed=FAILED_MARK/);
});

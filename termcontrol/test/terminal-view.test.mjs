// Q.51 F (17 Dec 2026): a plain shell on the phone is a terminal screen with a key row and a "$" line, not chat bubbles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isPlainShell, shellStateWords, terminalViewHtml, termKeysHtml, TERM_KEYS } from '../app/terminal-view.mjs';

test('only a plain shell gets the terminal view', () => {
  assert.equal(isPlainShell({ provider: 'shell' }), true);
  assert.equal(isPlainShell({ provider: 'claude' }), false);
});

test('header says free or running in Hebrew', () => {
  assert.equal(shellStateWords({ provider: 'shell', turn: 'idle' }), 'טרמינל · פנוי');
  assert.equal(shellStateWords({ provider: 'shell', turn: 'working' }), 'טרמינל · מריץ');
});

test('the screen is drawn as itself, left to right, escaped, never as a chat message', () => {
  const html = terminalViewHtml('$ ls <dir>   \nfile.txt\n\n');
  assert.match(html, /class="term-view" dir="ltr"/);
  assert.match(html, /<pre class="term-screen">\$ ls &lt;dir&gt;\nfile\.txt<\/pre>/);
  assert.ok(!/class="msg/.test(html));
});

test('the key row is Tab Esc Ctrl C ↑ ↓ and uses the composer key sender', () => {
  assert.deepEqual(TERM_KEYS.map(([, l]) => l), ['Tab', 'Esc', 'Ctrl C', '↑', '↓']);
  const keys = termKeysHtml();
  for (const key of ['tab', 'esc', 'interrupt', 'up', 'down']) assert.match(keys, new RegExp(`data-key="${key}"`));
});

test('the chat draws a shell through the terminal view', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /if \(shellView && mode!=='screen'\)/);
  assert.match(html, /\$\{termKeysHtml\(\)\}/);
  assert.match(html, /class="term-prompt"/);
  assert.match(html, /href="\/app\/terminal-view\.css"/);
});

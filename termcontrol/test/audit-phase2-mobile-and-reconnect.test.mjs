import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const indexHtml = () => fs.readFileSync(path.join(root, 'termcontrol/app/index.html'), 'utf8');

test('AUDIT.4: index.html cancels tapDown on pointercancel/pointermove/scroll and surfaces sent:false notice', () => {
  const html = indexHtml();
  assert.match(html, /pointercancel/);
  assert.match(html, /pointermove/);
  assert.match(html, /result\.sent\s*===\s*false/);
});

test('AUDIT.5: index.html uses logical inline margins for chat bubbles and localizes folder errors', () => {
  const html = indexHtml();
  // Must use logical margin-inline-start / margin-inline-end instead of unmirrored physical margin-left/right on .msg.user / .msg:not(.user)
  assert.match(html, /body\.chat main \.msg\.user\{[^}]*margin-inline-start:12%;margin-inline-end:0/);
  assert.match(html, /body\.chat main \.msg:not\(\.user\)\{margin-inline-start:0;margin-inline-end:4%\}/);
  assert.match(html, /localizeFolderError/);
});

test('AUDIT.10: agentReconnectCommand uses getProviderCommand("agy") instead of hardcoding agy', () => {
  const src = fs.readFileSync(path.join(root, 'src/lib/agentReconnect.ts'), 'utf8');
  assert.match(src, /getProviderCommand\(["']agy["']\)/);
  assert.doesNotMatch(src, /agy --resume \$\{target\.sessionId\}/);
});

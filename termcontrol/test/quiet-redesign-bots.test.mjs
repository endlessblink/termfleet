import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.resolve(import.meta.dirname, '../app/index.html'), 'utf8');

test('S2.47 Quiet Redesign 5/8: Bots screen has narrower 288px panel, left-aligned names, hidden noisy grey preview line, and icon-only terminal health', () => {
  assert.match(html, /grid-template-columns:288px minmax\(0,1fr\)/, 'narrower 288px bots panel');
  assert.match(html, /\.bots-home \.bot-row \.room-name\{[^}]*text-align:left/, 'bot names left-aligned');
  assert.match(html, /\.bots-home \.bot-row \.rs-detail\{display:none\}/, 'grey preview line hidden');
  assert.match(html, /\.terminal-health-status\{position:absolute!important;width:1px;height:1px/, 'terminal health status text hidden visually (icon-only)');
  assert.match(html, /\.bots-home \.bot-row\{[^}]*border:0;border-radius:0;background:transparent/, 'quiet borderless bot rows');
});

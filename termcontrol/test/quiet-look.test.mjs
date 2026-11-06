import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Quiet look (Noam 2026-11-06, R-24771): the grey preview line under each bot "creates noise";
// rows are one line, bot replies read as plain text, and the app shares the warm near-black floor.
const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const sidebar = fs.readFileSync(new URL('../../src/components/BotsSidebarSection.tsx', import.meta.url), 'utf8');
const theme = fs.readFileSync(new URL('../../src/styles/theme.css', import.meta.url), 'utf8');

test('bot rows in the chat show one line: the preview words are hidden, the status mark stays', () => {
  assert.match(html, /\.bot-row \.rs-words,\.bot-row \.rs-detail\{display:none\}/);
  assert.match(html, /\.bot-row \.room-copy\{display:flex;align-items:center;gap:10px\}/);
  assert.doesNotMatch(html, /\.bot-row \.rs-mark\{display:none/);
});

test('bot replies are plain text, not boxed cards', () => {
  assert.match(html, /\.msg\.assistant>\.bubble\{background:transparent;padding:2px 2px\}/);
});

test("the app's side list shows each bot on one line, its job only as a tooltip", () => {
  assert.doesNotMatch(sidebar, /\{bot\.job && <span/);
  assert.match(sidebar, /title=\{bot\.job \|\| bot\.name\}/);
});

test('the app uses the quiet floor and the orange cursor accent', () => {
  assert.match(theme, /--surface-base:\s+#131312;/);
  assert.match(theme, /--accent-fill: #d97757;/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Quiet look (Noam 2026-11-06, R-24771): the grey preview line under each bot "creates noise";
// rows are one line, bot replies read as plain text, and the app shares the warm near-black floor.
const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const sidebar = fs.readFileSync(new URL('../../src/components/BotsSidebarSection.tsx', import.meta.url), 'utf8');
const theme = fs.readFileSync(new URL('../../src/styles/theme.css', import.meta.url), 'utf8');

// Owner 2026-11-07: "I prefer this design for the agents too - just not having this cut off, and having all the unneeded
// descriptions": a bot row is the shape, the full name, the time, and one short status word — the description is a tooltip.
test('bot rows show the name uncut and one status word; the description is only a tooltip', () => {
  assert.match(html, /\.bots-home \.bot-row\{display:grid;grid-template-columns:40px minmax\(0,1fr\) 36px;/);
  assert.match(html, /\.bots-home \.bot-row \.room-name\{[^}]*white-space:normal;[^}]*-webkit-line-clamp:2/, 'long names wrap instead of being cut');
  assert.match(html, /\.bots-home \.bot-row \.rs-words\{display:inline/, 'one status word stays');
  assert.match(html, /\.bots-home \.bot-row \.rs-detail\{display:none\}/, 'the grey description line is gone');
  assert.match(html, /data-key="bot:\$\{esc\(b\.id\)\}"\$\{detail\?` title="\$\{detail\}"`:''\}/, 'the description is still reachable as the row tooltip');
});

test('bot replies are plain text in a transcript, not boxed cards', () => {
  assert.match(html, /#main \.bot-feed \.msg\.assistant>\.bubble\{grid-row:1;grid-column:2;min-width:0;margin:0;padding:0;border:0;border-radius:0;background:transparent;/);
  assert.match(html, /#main \.bot-feed \.msg::before\{content:attr\(aria-label\)/, 'who said it is a quiet label, not a bubble side');
});

test("the app's side list shows each bot on one line, its job only as a tooltip", () => {
  assert.doesNotMatch(sidebar, /\{bot\.job && <span/);
  assert.match(sidebar, /title=\{bot\.job \|\| bot\.name\}/);
});

test('the app uses the quiet floor and the orange cursor accent', () => {
  assert.match(theme, /--surface-base:\s+#131312;/);
  assert.match(theme, /--accent-fill: #d97757;/);
});

// Noam 2026-11-07 (R-25065): "the design here in the terminals section is not updated" — a terminal agent's chat drew the old filled bubbles
// because its messages were not inside the quiet transcript container the bot chats use.
test('a terminal agent chat is drawn inside the same quiet transcript as a bot chat', () => {
  assert.match(html, /main\.innerHTML = `<div class="bot-feed">\$\{html\}<\/div>`;/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../app/terminal-chat.css',import.meta.url),'utf8');
// Approved chat design v4 (Noam, 12 Dec 2026): the input lines up with the conversation, 32px below the last message.
test('terminal chat input lines up with the conversation and leaves room above it',()=>{
 assert.match(css,/body\.chat:not\(\.bot-view\) main\{max-width:860px;padding:24px 20px 32px/);
 assert.match(css,/body\.chat:not\(\.bot-view\) \.composer\{max-width:820px;width:calc\(100% - 40px\)/);
 assert.match(css,/body\.chat:not\(\.bot-view\) \.composer button\.send\{border-radius:50%!important\}/);
});
test('fallback output stays visible and the raw screen preserves the original without a decorative label',()=>{
 assert.doesNotMatch(app,/on screen now/i);
 assert.match(app,/messageHtml\('assistant',screen\.replace\(\/\[ \\t\]\+\$\/gm,''\),d\.pane\.provider\)/);
 assert.match(app,/<div class="screen">\$\{esc\(screen\)\}<\/div>/);
});

test('terminal rows give previews readable lines and put the time outside the title',()=>{
 assert.match(css,/\.row2 \.task\{\s*display:block;flex:1 0 100%;max-width:100%;white-space:normal/);
 const row=app.slice(app.indexOf('function card(p)'),app.indexOf('// Closing a terminal:'));
 assert.match(row,/\$\{memory\}<\/span>\$\{at\?`<span class="when"><bdi dir="auto">/);
});

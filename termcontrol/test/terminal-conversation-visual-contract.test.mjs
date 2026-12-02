import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../app/terminal-chat.css',import.meta.url),'utf8');
test('terminal chat can use more width than its still-compact composer',()=>{
 assert.match(css,/body\.chat:not\(\.bot-view\) main\{max-width:860px/);
 assert.match(css,/body\.chat:not\(\.bot-view\) \.composer\{max-width:640px/);
 assert.match(css,/body\.chat:not\(\.bot-view\) \.composer button\.send\{border-radius:50%!important\}/);
});
test('fallback output stays visible and the raw screen preserves the original without a decorative label',()=>{
 assert.doesNotMatch(app,/on screen now/i);
 assert.match(app,/messageHtml\('assistant',screen\.replace\(\/\[ \\t\]\+\$\/gm,''\),d\.pane\.provider\)/);
 assert.match(app,/<div class="screen">\$\{esc\(screen\)\}<\/div>/);
});

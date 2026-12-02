import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../app/'+name,import.meta.url),'utf8');
test('the mobile controls sheet resets view focus, tracks its opener and closes on a layout change',()=>{
 const m=read('mobile-session-controls.mjs');
 assert.match(m,/setAttribute\('aria-controls',dialog.id\)/);
 assert.match(m,/if\(dialog.open\)heading.focus\(/);
 assert.match(m,/viewport.addEventListener\('change',onViewport\)/);
 assert.match(m,/viewport.removeEventListener\('change',onViewport\)/);
 assert.match(m,/dismiss\(\(\)=>match.isConnected\?match:openControl\(\),true\)/);
 assert.match(read('terminal-chat.css'),/forced-colors:active/);
 assert.match(read('terminal-chat.css'),/mobile-session-danger\{color:#a9472a\}/);
});

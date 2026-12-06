import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=name=>fs.readFileSync(new URL('../app/'+name,import.meta.url),'utf8');
test('mobile compact header keeps an accessible control and one current status',()=>{
 const app=src('index.html'),ctl=src('mobile-session-controls.mjs'),css=src('terminal-chat.css');
 assert.match(app,/mobile-session-state" role="status"/);
 assert.match(app,/Read only from phone/);
 assert.match(ctl,/button.setAttribute\('aria-label',label\)/);
 assert.match(ctl,/button.innerHTML='<svg/);
 assert.match(css,/mobile-session-reconnecting\) :is\(#chat-status,#routines-line\)\{display:none\}/);
});
test('full status and request disclosure are moved, then restored; not copied or removed',()=>{
 assert.match(src('index.html'),/detailNodes:\[chatStatus,routinesLine\]/);
 const ctl=src('mobile-session-controls.mjs');
 assert.match(ctl,/node.before\(marker\);holder.append\(node\)/);
 assert.match(ctl,/marker.replaceWith\(node\)/);
 assert.match(ctl,/return \(\)=>\{restoreDetails\(\);dispose\(\);button.remove/);
});

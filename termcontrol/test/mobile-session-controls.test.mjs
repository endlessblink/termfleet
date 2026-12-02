import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../app/',import.meta.url);
test('mobile chat mounts controls through existing pane-bound handlers',()=>{
 const app=fs.readFileSync(new URL('index.html',root),'utf8');
 assert.match(app,/import \{ mountMobileSessionControls \}/);
 assert.match(app,/current:\(\)=>mine===view&&focusedPane===id\?mobilePane:null/);
 assert.match(app,/if\(!field\|\|field.readOnly\|\|field.value.trim\(\)\|\|composer.dataset.sending/);
 const css=fs.readFileSync(new URL('terminal-chat.css',root),'utf8');
 assert.match(css,/\.mobile-session-controls\{display:none\}/);
});
test('command drafting never bypasses unsupported or busy session boundaries',async()=>{
 assert.ok(fs.existsSync(new URL('mobile-session-controls.mjs',root)),'the terminal chat must expose session controls');
 const {commandDraft,loadedChatMatches}=await import(new URL('mobile-session-controls.mjs',root));
 const p={provider:'codex',alive:true,inputReach:{ok:true},turn:'idle'};
 assert.equal(commandDraft(p,'! git status'),'!git status');
 assert.equal(commandDraft(p,'!'),null);
 assert.equal(commandDraft(p,'git status\nwhoami'),null);
 assert.equal(commandDraft({...p,inputReach:{ok:false}},'git status'),null);
 assert.equal(commandDraft({...p,turn:'waiting'},'git status'),null);
 assert.equal(commandDraft({...p,alive:false},'git status'),null);
 assert.equal(commandDraft({...p,provider:'shell'},'git status'),'git status');
 assert.deepEqual(loadedChatMatches([{textContent:'עברית Git STATUS'},{textContent:'else'}],' git status ').map(x=>x.textContent),['עברית Git STATUS']);
});

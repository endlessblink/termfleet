import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('message is presented before fetching the server response',()=>{
 const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
 assert.match(html,/onSent\?\.\(\{\.\.\.attempt,phase:'sending'\}\);\s+let r;\s+try \{\s+const resp = await fetch\('\/api\/send'/);
});
test('acceptance is never inferred from uncertainty or a late reply on another attempt',async()=>{
 const url=new URL('../app/terminal-outbox.mjs',import.meta.url);
 assert.ok(fs.existsSync(url));
 const {updateTerminalOutbox}=await import(url), pane={}, other={};
 updateTerminalOutbox(pane,{id:'old',text:'same',phase:'sending'});
 assert.equal(pane.terminalOutbox.phase,'sending');
 updateTerminalOutbox(pane,{id:'old',text:'same',phase:'uncertain'});
 assert.equal(pane.terminalOutbox.phase,'uncertain');
 updateTerminalOutbox(pane,{id:'new',text:'same',phase:'sending'});
 updateTerminalOutbox(pane,{id:'old',text:'same',phase:'accepted'});
 assert.deepEqual([pane.terminalOutbox.id,pane.terminalOutbox.phase],['new','sending']);
 assert.equal(other.terminalOutbox,undefined);
 updateTerminalOutbox(pane,{id:'new',phase:'drop'});
 assert.equal(pane.terminalOutbox,undefined);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
test('the shared shell remains read-only and offers explicit new managed work, not adoption',()=>{
 assert.match(html,/managedEntry\.hidden=!sharedShell/);
 assert.match(html,/const noReply=blocked \|\| sharedShell/);
 assert.match(html,/data-managed-terminal-entry hidden/);
 assert.match(html,/This opens a new session/);
});
test('only a confirmed exact new terminal is selected through the normal explicit launcher',()=>{
 assert.match(html,/const openFromShared=plus\.hasAttribute\('data-managed-terminal-entry'\)/);
 assert.match(html,/if\(document\.querySelector\('\.newagent-back'\)\)return/);
 assert.match(html,/finishLaunch\(result\.childPaneId\)/);
 assert.match(html,/history\.pushState\(\{pane:childId\},'', '#'\s*\+childId\)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('search finds terminal content and activates the exact chat through the existing fleet UI', async () => {
  const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
  const start=html.indexOf('function wireFleetSearch(');
  const end=html.indexOf('\n// A group of bots: a name and its members',start);
  const input={dataset:{},value:'טקסט ייחודי',isConnected:true,addEventListener(){}};
  const opened=[];
  const terminal={dataset:{terminalHit:'pane-fixture'}};
  const hits={innerHTML:'',replaceChildren(){this.innerHTML='';},querySelectorAll(selector){
    return selector==='[data-terminal-hit]' && this.innerHTML.includes('data-terminal-hit="pane-fixture"') ? [terminal] : [];
  }};
  const frames=[];
  const c=vm.createContext({
    AbortSignal,AbortController,encodeURIComponent,clearTimeout(){},
    setTimeout(fn,ms){if(ms===300)frames.push(fn);return 1;},
    async fetch(url){const hasTerminal=String(url).includes('terminal=1');return {ok:true,status:200,json:async()=>hasTerminal?{
      hits:[],terminalHits:[{paneId:'pane-fixture',snippet:'טקסט ייחודי <safe>'}]}:{hits:[]}};},
    applyFleetFilter(){},esc:s=>String(s).replaceAll('<','&lt;'), ui:(en,he)=>he,
    history:{pushState(){}},chat:id=>opened.push(id),fleetQuery:'',searchTimer:null,fleetSearchOpen:false
  });
  vm.runInContext(html.slice(start,end),c);
  c.wireFleetSearch({querySelector:s=>s==='.fleet-search'?input:s==='.search-hits'?hits:null});
  input.oninput();
  await frames[0]();
  assert.match(hits.innerHTML,/טקסט ייחודי &lt;safe>/);
  assert.equal(typeof terminal.onclick,'function');
  terminal.onclick();
  assert.deepEqual(opened,['pane-fixture']);
});

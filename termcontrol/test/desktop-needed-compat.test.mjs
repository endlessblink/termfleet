import {localAppModule} from './fixtures/local-app-modules.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
const status={status:404,json:{error:'Open the updated TermFleet app to enable the global project picker.',capabilityVersion:1}};
test('desktop-needed notice leaves legacy project and stale dialog behavior intact',async()=>{
 const browser=await chromium.launch();
 try {
  for(const variant of ['legacy','generic','closed']){
   const page=await browser.newPage({viewport:{width:390,height:844},locale:'en-US',isMobile:true});
   const p={id:'desk',sessionId:'synthetic',project:'termfleet',mapGroupId:'desk-id',cwd:'/test-project',provider:'codex',turn:'idle',alive:true};
   const g={id:'map:desk-id',mapGroupId:'desk-id',project:'termfleet',panes:[p]};
   const calls=[]; let catalogSeen=0;
   const late=Promise.withResolvers();
   await page.route('**/*',async route=>{
    const m=localAppModule(route);if(m)return m;
    const u=new URL(route.request().url());
    if(u.origin!=='https://test.example.invalid')return route.abort();
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
    if(u.pathname==='/api/panes')return route.fulfill({json:{panes:[p],groups:[g],daemon:true}});
    if(u.pathname==='/api/projects') {
     catalogSeen++;
     if(variant==='closed')await late.promise;
     return route.fulfill(variant==='generic'?{status:405,json:{}}:status);
    }
    if(u.pathname==='/api/spawn'){calls.push(route.request().postDataJSON());return route.fulfill({status:409,json:{error:'Synthetic stop'}});}
    return route.fulfill({json:{}});
   });
   try{
    await page.goto('https://test.example.invalid/');
    if(variant==='legacy')await page.locator('.mobile-inbox-projects > summary').click();
    await page.locator(variant==='legacy'?'.addagent[data-project-id="desk-id"]':'.global-new-agent').click();
    const d=page.locator('.newagent');
    if(variant==='legacy'){
     await d.locator('option[value=desk-id]').waitFor({state:'attached'});
     assert.equal(await d.locator('select').inputValue(),'desk-id');
     await d.locator('textarea').fill('Synthetic approval');
     assert.equal(await d.locator('.go').isDisabled(),false);
     await d.locator('.go').click();
     await d.locator('.err').filter({hasText:'Synthetic stop'}).waitFor();
     assert.equal(calls.length,1);
     assert.equal(calls[0].project,'termfleet');assert.equal(calls[0].projectId,undefined);
    } else if(variant==='generic'){
     await d.locator('.err').filter({hasText:/Global project creation needs|דורשת עדכון/}).waitFor();
     assert.equal(calls.length,0);
    } else {
     const received=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/projects');
     await d.locator('.cancel').first().click();
     late.resolve();
     await received;
     assert.equal(catalogSeen,1);
     assert.equal(await d.count(),0);
     assert.equal(calls.length,0);
    }
   }finally{late.resolve();await page.close();}
  }
 }finally{await browser.close();}
});

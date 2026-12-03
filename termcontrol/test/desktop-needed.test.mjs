import {localAppModule,checkAppModules} from './fixtures/local-app-modules.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
test('closed desktop notice is explanatory and no new launch is sent',async()=>{
 const browser=await chromium.launch();
 try {
  const p={id:'desk',sessionId:'synthetic',project:'termfleet',provider:'codex',turn:'idle',alive:true};
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'he-IL',isMobile:true});
  let starts=0;
  await page.route('**/*',route=>{
   const m=localAppModule(route);if(m)return m;
   const u=new URL(route.request().url());
   if(u.origin!=='https://test.example.invalid')return route.abort();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/panes')return route.fulfill({json:{panes:[p],daemon:true}});
   if(u.pathname==='/api/projects')return route.fulfill({status:404,json:{error:'Open the updated TermFleet app to enable the global project picker.',capabilityVersion:1}});
   if(u.pathname==='/api/spawn')starts++;
   return route.fulfill({json:{}});
  });
  const modules=checkAppModules(page);
  await page.goto('https://test.example.invalid/');
  await page.locator('.global-new-agent').click();
  const dialog=page.locator('.newagent');
  await dialog.locator('.err').filter({hasText:/\S/}).waitFor({timeout:3000});
  assert.match(await dialog.locator('.err').innerText(),/Open TermFleet on your computer|פתח את TermFleet במחשב/,'the closed desktop notice must say to open TermFleet before retrying');
  assert.ok(await dialog.locator('.go').isDisabled());
  assert.equal(starts,0);
  modules();
 } finally {await browser.close();}
});

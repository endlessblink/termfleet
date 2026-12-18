import {localAppModule,checkAppModules} from './fixtures/local-app-modules.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {chromium} from 'playwright';
const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
test('global new agent chooses a dormant exact project and provider, preserves drafts and refuses old native support',async()=>{
 const browser=await chromium.launch({headless:true});try{for(const [ready,malformed] of [[true,false],[false,false],[true,true]]){
  const page=await browser.newPage({viewport:{width:320,height:844},locale:'he-IL'});const calls=[];let fail=true;
  const p={id:'desk-pane',sessionId:'desk-session',project:'freelance-desk',mapGroupId:'desk-id',cwd:'/desk',provider:'claude',turn:'idle',updatedAt:Date.now()};
  await page.route('**/*',async route=>{const module=localAppModule(route);if(module)return module;const u=new URL(route.request().url());if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});if(u.pathname==='/api/bots')return route.fulfill({json:malformed?{}:{bots:[]}});if(u.pathname==='/api/panes')return route.fulfill({json:{panes:[p],groups:[{id:'map:desk-id',mapGroupId:'desk-id',project:'freelance-desk',panes:[p]}]}});if(u.pathname==='/api/projects')return route.fulfill({json:{ready,projects:[{id:'desk-id',name:'Freelance Desk',cwd:'/desk'},{id:'paper-id',name:'Paper Bot',cwd:'/paper'}],providers:[{id:'claude',name:'Claude'},{id:'codex',name:'Codex'},{id:'opencode',name:'OpenCode'}]}});if(u.pathname==='/api/spawn'){calls.push(route.request().postDataJSON());return route.fulfill({status:fail?409:200,json:fail?{error:'That project changed. Refresh and check.'}:{ok:true,childPaneId:'synthetic-paper-pane'}});}if(u.pathname==='/api/feed')return route.fulfill({json:{pane:p,events:[{kind:'assistant',text:'Synthetic chat'}],reachedStart:true}});return route.fulfill({json:{}});});
  const checkModules=checkAppModules(page);await page.goto('https://tc.test/');
  if(malformed)await page.locator('.global-new-agent').waitFor({state:'visible',timeout:1000});
  assert.equal(await page.locator('.global-new-agent').count(),1);await page.locator('.global-new-agent').click();await page.locator('.newagent select option[value="paper-id"]').waitFor({state:'attached'});
  await page.locator('.newagent select').selectOption('paper-id');await page.locator('.newagent input[value=codex]').check();await page.locator('.newagent textarea').fill('Approved synthetic task');
  if(ready && process.env.TC_TEST_ARTIFACT_DIR)await page.screenshot({path:process.env.TC_TEST_ARTIFACT_DIR+'/project-picker.png'});
  assert.equal(await page.locator('.newagent .go').isDisabled(),!ready);assert.ok(await page.locator('.newagent').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  if(ready){await page.locator('.newagent .go').click();await page.locator('.newagent .err').filter({hasText:'project changed'}).waitFor();assert.equal(await page.locator('.newagent textarea').inputValue(),'Approved synthetic task');assert.equal(await page.locator('.newagent select').inputValue(),'paper-id');const {attemptId,...request}=calls[0];assert.match(attemptId,/^[0-9a-f-]{36}$/i);assert.deepEqual(request,{projectId:'paper-id',provider:'codex',task:'Approved synthetic task'});fail=false;await page.locator('.newagent .go').click();await page.locator('.newagent').waitFor({state:'detached'});assert.equal(calls.length,2);}
  else{assert.equal(calls.length,0);await page.keyboard.press('Escape');await page.locator('.newagent').waitFor({state:'detached'});}
  checkModules();await page.close();
 }}finally{await browser.close();}
});

test('phone recovers lost launch reply without sending another start',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:760},isMobile:true,hasTouch:true});
  const p={id:'desk',sessionId:'session',project:'termfleet',provider:'codex',turn:'idle',alive:true};
  const calls=[];let attempt;
  await page.route('**/*',route=>{
   const module=localAppModule(route);if(module)return module;
   const u=new URL(route.request().url()),req=route.request();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/panes')return route.fulfill({json:{panes:[p],daemon:true}});
   if(u.pathname==='/api/projects')return route.fulfill({json:{ready:true,projects:[{id:'saved',name:'TermFleet',cwd:'/termfleet'}],providers:[{id:'codex',name:'Codex'}]}});
   if(u.pathname==='/api/spawn'){
    calls.push(req.method());
    if(req.method()==='POST'){attempt=req.postDataJSON().attemptId;return route.abort();}
    assert.equal(u.searchParams.get('attemptId'),attempt);
    return route.fulfill({json:{ok:true,childPaneId:'terminal-original'}});
   }
   return route.fulfill({json:{}});
  });
  await page.goto('https://termcontrol.test/');
  await page.locator('.global-new-agent').click();
  await page.locator('.newagent select').selectOption('saved');
  await page.locator('.newagent textarea').fill('Do not duplicate this task.');
  await page.locator('.newagent .go').click();
  const recheck=page.locator('.newagent .launch-recheck');
  await recheck.waitFor({timeout:5000});
  assert.equal(await page.locator('.newagent textarea').inputValue(),'Do not duplicate this task.');
  assert.equal(await page.locator('.newagent .go').isDisabled(),true);
  await recheck.click();
  await page.locator('.newagent').waitFor({state:'detached'});
  assert.deepEqual(calls,['POST','GET']);
 }finally{await browser.close();}
});

test('phone reconciles indeterminate server failure without sending another start',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:760},isMobile:true,hasTouch:true});
  const p={id:'desk',sessionId:'session',project:'termfleet',provider:'codex',turn:'idle',alive:true};
  const calls=[];let attempt;
  await page.route('**/*',route=>{
   const module=localAppModule(route);if(module)return module;
   const u=new URL(route.request().url()),req=route.request();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/panes')return route.fulfill({json:{panes:[p],daemon:true}});
   if(u.pathname==='/api/projects')return route.fulfill({json:{ready:true,projects:[{id:'saved',name:'TermFleet',cwd:'/termfleet'}],providers:[{id:'codex',name:'Codex'}]}});
   if(u.pathname==='/api/spawn'){
    calls.push(req.method());
    if(req.method()==='POST'){attempt=req.postDataJSON().attemptId;return route.fulfill({status:503,json:{error:'Temporary connection failure'}});}
    assert.equal(u.searchParams.get('attemptId'),attempt);
    return route.fulfill({json:{ok:true,childPaneId:'terminal-original'}});
   }
   return route.fulfill({json:{}});
  });
  await page.goto('https://termcontrol.test/');
  await page.locator('.global-new-agent').click();
  await page.locator('.newagent select').selectOption('saved');
  await page.locator('.newagent textarea').fill('Do not duplicate this task.');
  await page.locator('.newagent .go').click();
  const recheck=page.locator('.newagent .launch-recheck');
  await page.waitForFunction(() => !document.querySelector('.newagent .cancel')?.disabled);
  assert.equal(await recheck.isVisible(),true,'unclear 503 must offer lookup rather than a duplicate start');
  assert.equal(await page.locator('.newagent textarea').inputValue(),'Do not duplicate this task.');
  assert.equal(await page.locator('.newagent .go').isDisabled(),true);
  await recheck.click();
  await page.locator('.newagent').waitFor({state:'detached'});
  assert.deepEqual(calls,['POST','GET']);
 }finally{await browser.close();}
});

test('phone rejects invalid recovered pane before accepting the original without sending another start',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:760},isMobile:true,hasTouch:true});
  const p={id:'desk',sessionId:'session',project:'termfleet',provider:'codex',turn:'idle',alive:true};
  const calls=[];let attempt, checks=0;
  await page.route('**/*',route=>{
   const module=localAppModule(route);if(module)return module;
   const u=new URL(route.request().url()),req=route.request();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/panes')return route.fulfill({json:{panes:[p],daemon:true}});
   if(u.pathname==='/api/projects')return route.fulfill({json:{ready:true,projects:[{id:'saved',name:'TermFleet',cwd:'/termfleet'}],providers:[{id:'codex',name:'Codex'}]}});
   if(u.pathname==='/api/spawn'){
    calls.push(req.method());
    if(req.method()==='POST'){attempt=req.postDataJSON().attemptId;return route.abort();}
    assert.equal(u.searchParams.get('attemptId'),attempt);
    return route.fulfill({json:{ok:true,childPaneId:++checks===1?'not a valid id':'terminal-original'}});
   }
   return route.fulfill({json:{}});
  });
  await page.goto('https://termcontrol.test/');
  await page.locator('.global-new-agent').click();
  await page.locator('.newagent select').selectOption('saved');
  await page.locator('.newagent textarea').fill('Do not duplicate this task.');
  await page.locator('.newagent .go').click();
  const recheck=page.locator('.newagent .launch-recheck');
  await recheck.waitFor({timeout:5000});
  assert.equal(await page.locator('.newagent textarea').inputValue(),'Do not duplicate this task.');
  assert.equal(await page.locator('.newagent .go').isDisabled(),true);
  await Promise.all([page.waitForResponse(resp=>new URL(resp.url()).pathname==='/api/spawn' && resp.request().method()==='GET'),recheck.click()]);
  await page.waitForFunction(() => !document.querySelector('.newagent .launch-recheck')?.disabled);
  assert.equal(await recheck.isVisible(),true,'unusable lookup result must not close the recovery dialog');
  assert.equal(await page.locator('.newagent .go').isDisabled(),true);
  assert.equal(await page.locator('.newagent textarea').inputValue(),'Do not duplicate this task.');
  await recheck.click();
  await page.locator('.newagent').waitFor({state:'detached'});
  assert.deepEqual(calls,['POST','GET','GET']);
 }finally{await browser.close();}
});

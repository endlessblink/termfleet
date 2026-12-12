import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { localAppModule } from './fixtures/local-app-modules.mjs';

const app = new URL('../app/', import.meta.url);
const html = fs.readFileSync(new URL('index.html', app), 'utf8');
const screenshotDir = process.env.TF_CHAT_LAYOUT_SHOTS;
if(screenshotDir){assert(path.isAbsolute(screenshotDir),'Screenshot directory must be absolute');fs.mkdirSync(screenshotDir,{recursive:true});}
const pane = (id, title, extra = {}) => ({id, sessionId:id, title, project:title, provider:'codex', turn:'idle', alive:true, updatedAt:Date.now(), ...extra});
const panes = [pane('short','Checking terminal recovery'), pane('long','Keeping every conversation draft while switching between different projects'), pane('hebrew','מסדרים את סביבת העבודה'), pane('waiting','Checking saved conversations',{attention:true})];
const usage = {providers:[{id:'codex',label:'Codex',known:true,windows:[{kind:'fiveHour',remainingPercent:72,resetsAt:Date.now()+3600000}],observedAt:Date.now()},{id:'claude',label:'Claude',known:true,windows:[{kind:'fiveHour',remainingPercent:44,resetsAt:Date.now()+7200000}],observedAt:Date.now()}]};

test('terminal rows fit content and keep natural wrapping on desktop and phone', async () => {
 const browser = await chromium.launch({headless:true});
 try {
  for (const lang of ['en','he']) for (const width of [1440,390,320]) {
   const page = await browser.newPage({viewport:{width,height:900}});
   const errors=[]; page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(lang=>localStorage.setItem('termcontrol-language',lang),lang);
   await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const module = localAppModule(route); if(module)return module;
    if(url.pathname === '/')return route.fulfill({contentType:'text/html',body:html});
    if(url.pathname.startsWith('/app/') && url.pathname.endsWith('.css')) {
     const file = new URL(url.pathname.slice(5),app);
     return route.fulfill({contentType:'text/css',body:file.href.startsWith(app.href)&&fs.existsSync(file)?fs.readFileSync(file,'utf8'):''});
    }
    if(url.pathname === '/api/panes')return route.fulfill({json:{daemon:true,panes,usage,view:'manual'}});
    if(url.pathname === '/api/feed')return route.fulfill({json:{pane:panes.find(p=>p.id===url.searchParams.get('pane')),events:[],reachedStart:true}});
    return route.fulfill({json:{}});
   });
   await page.goto('https://termcontrol.test/');
   if(width>=1000){
    await page.locator('main .pane[data-id=short]').click();await page.locator('.composer textarea').waitFor();
    const layout=await page.evaluate(()=>{const m=document.querySelector('#main'),c=document.querySelector('.composer'),s=c.querySelector('button.send');return {main:m.getBoundingClientRect().width,composer:c.getBoundingClientRect().width,rail:!!document.querySelector('#fleet-side'),send:getComputedStyle(s).backgroundColor};});
    assert.ok(layout.main<=760 && layout.composer<=760,JSON.stringify(layout));   // v4 chat width approved by Noam 12 Dec 2026
    assert.ok(layout.rail,'native fleet sidebar remains present');
    assert.equal(layout.send,'rgba(0, 0, 0, 0)');
   }
   const scope = width>=1000 ? '#fleet-side' : 'main';
   const short=page.locator(`${scope} .pane[data-id=short]`);
   await short.waitFor();
   const usageSummary=page.locator(`${scope} .usage-line>summary`);
   const toolbarGeometry=await page.locator(`${scope} .fleet-content`).evaluate(e=>({usage:e.querySelector('.usage-line>summary').getBoundingClientRect().toJSON(),tools:e.querySelector('.fleet-tools').getBoundingClientRect().toJSON(),bar:e.querySelector('.fleetbar').getBoundingClientRect().toJSON(),first:e.querySelector('.pane').getBoundingClientRect().toJSON()}));
   if(width>=1000){
   assert(toolbarGeometry.tools.top>=toolbarGeometry.usage.bottom,`Usage line intersects tools at ${width}/${lang}: ${JSON.stringify(toolbarGeometry)}`);
   assert(toolbarGeometry.bar.top>=toolbarGeometry.usage.bottom,'Usage line stays above toolbar');
   assert(toolbarGeometry.first.top>=toolbarGeometry.bar.bottom,'First terminal stays below toolbar');
   await usageSummary.click();
   }else{
    assert(toolbarGeometry.first.top>=toolbarGeometry.tools.bottom,'First terminal stays below shared toolbar');
    await page.locator('main .fleet-more:visible').click();
    await page.getByRole('menuitem',{name:lang==='he'?'שימוש בתוכנית':'Plan usage'}).click();
   }
   assert(await page.locator(`${scope} .usage-line`).evaluate(e=>e.open),'Usage numbers can open');
   assert(await page.locator(`${scope} .usagebar`).isVisible(),'Usage details are visible');
   assert.match(await page.locator(`${scope} .usagebar`).innerText(),/72%/);
   if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,`terminal-chat-usage-open-${lang}-${width}.png`)});
   await page.locator('header h1').click();
   assert.equal(await page.locator(`${scope} .usage-line`).evaluate(e=>e.open),false,'Outside click closes usage numbers');
   const size = await short.evaluate(e=>{
    const title=e.querySelector('.project').getBoundingClientRect(),when=e.querySelector('.pane-copy>.when').getBoundingClientRect();
    return {row:e.getBoundingClientRect().height,title:title.height,when:when.height,titleBottom:title.bottom,whenTop:when.top};
   });
   if(width>=1000){
   assert(size.when>0&&size.whenTop>=size.titleBottom,'Timestamp is visible below the terminal name');
   assert(size.row<=size.title+size.when+30,`Short title retains empty space at ${width}/${lang}: ${JSON.stringify(size)}`);
   assert(size.row>=44,'Rows retain a usable touch target');
   assert.equal(await short.locator('.row2').isVisible(),false,'Idle metadata stays quiet');
   const long=page.locator(`${scope} .pane[data-id=long] .project`);
   const lines=await long.evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return [...r.getClientRects()].map(r=>({left:r.left,right:r.right,top:r.top}))});
   assert(lines.length>1,'Long title exercises wrapping');
   assert(lines.every(r=>Math.abs(r.left-lines[0].left)<2),'Wrapped English lines align left');
   for (const id of ['short','hebrew']) {
    const gap=await page.locator(`${scope} .pane[data-id=${id}]`).evaluate(e=>e.querySelector('.avatar-slot').getBoundingClientRect().left-e.querySelector('.project').getBoundingClientRect().right);
    assert(gap>=10&&gap<=14,`Title stays right-anchored beside native icon: ${gap}`);
   }
   }else{
    assert(size.when>0 && Math.abs(size.whenTop-size.titleBottom)<40,'Timestamp remains next to compact row');
    assert(size.row>=44 && size.row<=(width<768?96:72)); // phone rows are 88 high since Noam approved the big characters (12 Dec 2026)
    const title=page.locator('main .pane[data-id=long] .project');
    assert.equal(await title.evaluate(el=>getComputedStyle(el).textOverflow),'ellipsis');
    assert.equal(await short.locator('.row2').isVisible(),false,'idle metadata stays quiet');
   }
   const waiting=page.locator(`${scope} .pane[data-id=waiting] .row-state`);
   assert(await waiting.isVisible(),'Attention status remains visible');
   const gap=await waiting.evaluate(e=>{const a=e.querySelector('.rs-mark').getBoundingClientRect(),b=e.querySelector('.rs-words').getBoundingClientRect();return Math.max(a.left-b.right,b.left-a.right)});
   assert(gap>=9,'Status icon has space from its label');
   assert.equal(await short.locator('.avatar-slot svg').getAttribute('viewBox'),'0 0 40 40');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
   assert.deepEqual(errors,[]);
   if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,`terminal-chat-${lang}-${width}.png`)});
   await page.close();
  }
 } finally { await browser.close(); }
});

test('phone disables unsupported Codex input but keeps a draft if reach changes',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:800},hasTouch:true});
  const target=pane('input-case','Input case');
  let reach={ok:false,code:'shared-shell'},sends=0;
  await page.route('**/*',route=>{
   const local=localAppModule(route);if(local)return local;
   const url=new URL(route.request().url());
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(url.pathname==='/api/panes')return route.fulfill({json:{panes:[target],daemon:true,view:'manual'}});
   if(url.pathname==='/api/feed')return route.fulfill({json:{pane:{...target,inputReach:reach},events:[],reachedStart:true}});
   if(url.pathname==='/api/send')sends++;
   return route.fulfill({json:{}});
  });
  await page.goto('https://termcontrol.test/');
  await page.locator('.pane[data-id="input-case"]').click({timeout:5000});
  const box=page.locator('.composer textarea'),send=page.locator('.composer .send');
  await page.waitForFunction(()=>document.querySelector('.composer textarea')?.readOnly===true);
  assert(await send.isDisabled());
  reach={ok:true};await page.waitForFunction(()=>document.querySelector('.composer textarea')?.readOnly===false,{},{timeout:12500});
  await box.fill('Keep my draft');
  reach={ok:false,code:'shared-shell'};await page.waitForFunction(()=>document.querySelector('.composer textarea')?.readOnly===true,{},{timeout:12500});
  assert.equal(await box.inputValue(),'Keep my draft');
  assert(await send.isDisabled());await box.press('Control+Enter');assert.equal(sends,0);
 }finally{await browser.close();}
});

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
    if(url.pathname === '/api/panes')return route.fulfill({json:{daemon:true,panes,view:'manual'}});
    if(url.pathname === '/api/feed')return route.fulfill({json:{pane:panes.find(p=>p.id===url.searchParams.get('pane')),events:[],reachedStart:true}});
    return route.fulfill({json:{}});
   });
   await page.goto('https://termcontrol.test/');
   if(width>=1000){await page.locator('main .pane[data-id=short]').click();await page.locator('.composer textarea').waitFor();}
   const scope = width>=1000 ? '#fleet-side' : 'main';
   const short=page.locator(`${scope} .pane[data-id=short]`);
   await short.waitFor();
   const size = await short.evaluate(e=>({row:e.getBoundingClientRect().height,title:e.querySelector('.project').getBoundingClientRect().height}));
   assert(size.row<=size.title+30,`Short title retains empty space at ${width}/${lang}: ${JSON.stringify(size)}`);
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

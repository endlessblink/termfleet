import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {viewHref} from '../../../termcontrol/bridge/question-view.mjs';
const root=new URL('./',import.meta.url), file=new URL('actual-ui.html',root);
const browser=await chromium.launch({headless:true});
const errors=[],network=[],proof=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},serviceWorkers:'block'});
 page.on('pageerror',e=>{errors.push(e.message);console.error('Browser error:',e.message)});
 page.on('request',r=>{if(!r.isNavigationRequest()&&!r.url().startsWith('data:'))network.push(r.url())});
 await page.goto(process.argv.includes('--public')?`https://control.in-theflow.com${viewHref(fileURLToPath(file))}`:file.href);
 await page.locator('.composer textarea').waitFor({timeout:15000});
 await page.locator('.pane[data-id="terminal-preview-design"]').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 for(const [width,height] of [[1440,1000],[1024,768],[390,844]]){
  await page.setViewportSize({width,height});
  await page.screenshot({path:fileURLToPath(new URL(`actual-${width}-chat.png`,root))});
  const geometry=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,composer:document.querySelector('.composer').getBoundingClientRect().toJSON(),icons:document.querySelectorAll('.avatar svg,.head-avatar svg').length}));
  assert(geometry.scrollWidth<=width,`Horizontal overflow at ${width}`);
  assert(geometry.composer.bottom<=height,`Composer offscreen at ${width}`);
  assert(geometry.icons>=1,'Native terminal identity icon is missing');
  proof.push({width,height,geometry});
 }
 await page.setViewportSize({width:1440,height:1000});
 const originalIcon=await page.locator('.head-avatar svg').evaluate(el=>el.outerHTML);
 await page.locator('.composer textarea').fill('Keep this draft');
 await page.locator('.pane[data-id="terminal-preview-notes"]').click();
 await page.waitForFunction(()=>location.hash==='#terminal-preview-notes'&&document.querySelector('.composer')?.dataset.recipient==='terminal-preview-notes');
 await page.locator('.composer textarea').waitFor();
 await page.locator('.pane[data-id="terminal-preview-design"]').click();
 await page.waitForFunction(()=>location.hash==='#terminal-preview-design'&&document.querySelector('.composer')?.dataset.recipient==='terminal-preview-design');
 assert.equal(await page.locator('.composer textarea').inputValue(),'Keep this draft');
 assert.equal(await page.locator('.head-avatar svg').evaluate(el=>el.outerHTML),originalIcon,'Exact icon retained across navigation');
 assert.equal(await page.locator('.head-avatar svg').getAttribute('viewBox'),'0 0 64 64');
 assert.deepEqual(errors,[]);
 assert.deepEqual(network,[],'Standalone app must not request any external resources');
 await fs.writeFile(new URL('actual-ui-proof.json',root),JSON.stringify({scope:'Actual application UI running on synthetic offline data; not production acceptance',passed:true,errors,network,proof},null,2));
 console.log('PASS actual UI: native identity icons, per-conversation draft, desktop/mobile layout, no external resources or browser errors.');
}finally{await browser.close()}

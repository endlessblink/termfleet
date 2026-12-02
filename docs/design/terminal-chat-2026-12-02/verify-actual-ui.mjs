import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {viewHref} from '../../../termcontrol/bridge/question-view.mjs';
const variant=process.argv.find(a=>a.startsWith('--variant='))?.split('=')[1];
if(variant&&!['soft','compact','airy'].includes(variant))throw Error('Unknown design variant');
const prefix=variant||'actual';
const root=new URL('./',import.meta.url), file=new URL(variant?`option-${variant}.html`:'actual-ui.html',root);
const browser=await chromium.launch({headless:true});
const errors=[],network=[],proof=[];
async function checkCalmList(page,scope){
 const toolbar=await page.locator(`${scope} .fleetbar`).boundingBox();
 const usage=await page.locator(`${scope} .usage-line`).boundingBox();
 assert(usage&&toolbar&&usage.y+usage.height<=toolbar.y,'Usage divider must stay above toolbar controls');
 const idle=page.locator(`${scope} .pane[data-id="terminal-preview-design"]`);
 const working=page.locator(`${scope} .pane[data-id="terminal-preview-recovery"]`);
 assert.equal(await idle.locator('.row2').isVisible(),false,'Quiet terminal must not repeat idle/provider labels');
 assert.equal(await idle.locator('.when').isVisible(),false,'List timestamps compete with names');
 assert.equal(await working.locator('.row2').isVisible(),true,'Working status must remain visible');
 assert.equal(await page.locator(`${scope} .pane[data-id="terminal-preview-extra-0"] .row2`).isVisible(),true,'Waiting status must remain visible');
 assert.equal(await working.locator('.provider').isVisible(),false,'Provider is already available in the native accessible label and chat header');
 assert((await idle.getAttribute('aria-label')).includes('codex'),'Provider remains accessible');
 assert.equal(await idle.locator('.avatar-slot svg').getAttribute('viewBox'),'0 0 40 40');
 assert.equal(await idle.locator('.avatar-slot svg').evaluate(e=>e.getBoundingClientRect().width),({soft:26,compact:22,airy:28})[variant]||30);
 if(variant){
  const attention=page.locator(`${scope} .pane[data-id="terminal-preview-extra-0"] .row-state`);
  const spacing=await attention.evaluate(e=>{const a=e.querySelector('.rs-mark').getBoundingClientRect(),b=e.querySelector('.rs-words').getBoundingClientRect();return Math.max(a.left-b.right,b.left-a.right)});
  assert(spacing>=9,`Alert symbol crowds its label: ${spacing}px`);
  assert.equal(await idle.locator('.project').evaluate(e=>getComputedStyle(e).fontWeight),'400','List name should use regular weight');
 }
 if(variant){
  for(const id of ['terminal-preview-design','terminal-preview-recovery','terminal-preview-extra-0']){
   const row=page.locator(`${scope} .pane[data-id="${id}"]`);
   assert.equal(await row.locator('.project').evaluate(e=>getComputedStyle(e).textAlign),'start','Wrapped text follows its native language direction');
   assert.equal(await row.evaluate(e=>getComputedStyle(e).direction),'rtl','Native identity icon stays on the right in either locale');
   const textGap=await row.locator('.project').evaluate(e=>{const range=document.createRange();range.selectNodeContents(e);return e.getBoundingClientRect().right-Math.max(...[...range.getClientRects()].map(r=>r.right))});
   assert(Math.abs(textGap)<=2,`Visible title glyphs do not reach their right edge: ${textGap}px`);
   if(id!=='terminal-preview-design'){
    const delta=await row.evaluate(e=>Math.abs(e.querySelector('.project').getBoundingClientRect().right-e.querySelector('.rs-mark').getBoundingClientRect().right));
    assert(delta<=1,`Status must share the name right edge: ${delta}px`);
   }
  }
  const sizing=await idle.evaluate(e=>({height:e.getBoundingClientRect().height,title:e.querySelector('.project').getBoundingClientRect().height}));
  assert(sizing.height<=sizing.title+30,`Idle row retains empty space: ${JSON.stringify(sizing)}`);
  const title=idle.locator('.project');
  const original=await title.textContent();
  await title.evaluate(e=>e.textContent='A longer English conversation title that needs another line');
  const lines=await title.evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return [...r.getClientRects()].map(x=>({left:x.left,top:x.top}))});
  assert(lines.length>1,'Long English test title must wrap');
  assert(lines.every(r=>Math.abs(r.left-lines[0].left)<2),'English continuation lines must align left');
  await title.evaluate((e,text)=>e.textContent=text,original);
 }
}
try{
 // The standalone page denies network in CSP and removes worker registration.
 // Playwright's worker-blocking init script itself throws in opaque /view sandboxes.
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.on('pageerror',e=>{errors.push(e.message);console.error('Browser error:',e.message)});
 const blocked=new Set();
 page.on('requestfailed',r=>{if(r.failure()?.errorText==='csp')blocked.add(r)});
 page.on('request',r=>{if(!r.isNavigationRequest()&&!r.url().startsWith('data:'))network.push(r)});
 const base=process.argv.includes('--public')?`https://control.in-theflow.com${viewHref(fileURLToPath(file))}`:file.href;
 for(const lang of ['en','he']){
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(`${base}?lang=${lang}`);
 await page.locator('.composer textarea').waitFor({timeout:15000});
 await page.locator('.pane[data-id="terminal-preview-design"]').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 assert.equal(await page.locator('html').getAttribute('dir'),lang==='he'?'rtl':'ltr');
 await checkCalmList(page,'#fleet-side');
 for(const [width,height] of [[1440,1000],[1024,768],[768,1024],[390,844],[320,740]]){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>{document.querySelector('main').scrollTop=0});
  await page.screenshot({path:fileURLToPath(new URL(`${prefix}-${lang}-${width}-chat.png`,root))});
  const geometry=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,composer:document.querySelector('.composer').getBoundingClientRect().toJSON(),footer:document.querySelector('#preview-safety').getBoundingClientRect().toJSON(),icons:document.querySelectorAll('.avatar svg,.head-avatar svg').length,tools:document.querySelector('#fleet-side .fleetbar').getBoundingClientRect().toJSON(),firstPane:document.querySelector('#fleet-side .pane').getBoundingClientRect().toJSON()}));
  assert(geometry.scrollWidth<=width,`Horizontal overflow at ${width}`);
  assert(geometry.composer.bottom<=geometry.footer.top,`Footer overlaps composer at ${width}`);
  if(width>=1000)assert(geometry.firstPane.top>=geometry.tools.bottom,`Tools interrupt terminal list at ${width}`);
  assert(geometry.icons>=1,'Native terminal identity icon is missing');
  if(width===1440)assert(await page.locator('main .msg.assistant .bubble').first().evaluate(el=>el.getBoundingClientRect().width)>520,'Desktop reply column became phone-sized');
  proof.push({lang,width,height,geometry});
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
 assert.equal(await page.locator('.head-avatar svg').getAttribute('viewBox'),'0 0 40 40');
 await page.setViewportSize({width:390,height:844});
 await page.goto(`${base}?lang=${lang}`);
 await page.locator('.composer textarea').waitFor();
 await page.locator('.composer textarea').fill('Keep this draft');
 await page.locator('#nav .back').click();
 await page.locator('main .pane[data-id="terminal-preview-design"]').waitFor();
 await checkCalmList(page,'main');
 await page.screenshot({path:fileURLToPath(new URL(`${prefix}-${lang}-390-list.png`,root))});
 await page.locator('main .pane[data-id="terminal-preview-design"]').click();
 await page.waitForFunction(()=>document.querySelector('.composer')?.dataset.recipient==='terminal-preview-design');
 assert.equal(await page.locator('.composer textarea').inputValue(),'Keep this draft');
 }
 assert.deepEqual(errors,[]);
 assert.deepEqual(network.filter(r=>!blocked.has(r)).map(r=>r.url()),[],'No external request may escape the page CSP');
 assert(network.every(r=>new URL(r.url()).hostname==='static.cloudflareinsights.com'),'Unexpected external request attempt');
 await fs.writeFile(new URL(`${prefix}-ui${process.argv.includes('--public')?'-public':''}-proof.json`,root),JSON.stringify({scope:'Actual application UI running on synthetic offline data; not production acceptance',passed:true,errors,network:[],cspBlocked:network.map(r=>r.url()),proof},null,2));
 console.log('PASS actual UI: native identity icons, per-conversation draft, desktop/mobile layout, no external resources or browser errors.');
}finally{await browser.close()}

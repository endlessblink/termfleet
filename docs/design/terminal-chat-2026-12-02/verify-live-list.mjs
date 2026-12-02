import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const browser=await chromium.launch({headless:true});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
try{
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 // Read-only inspection: never send, acknowledge, or open a conversation.
 await context.route('**/*',route=>['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
 assert.equal((await context.request.get('http://127.0.0.1:7810/embed',{maxRedirects:0})).status(),302);
 const page=await context.newPage();
 const proof={at:new Date().toISOString(),scope:'Authenticated live list at phone and desktop viewport sizes; not a physical phone or send test',assets:[],layouts:[]};
 for(const name of ['terminal-rows.css','terminal-chat.css']){
  const result=await context.request.get(`http://127.0.0.1:7810/app/${name}`);
  assert.equal(result.status(),200);
  const bytes=await result.body(),expected=await fs.readFile(new URL(`../../../termcontrol/app/${name}`,import.meta.url));
  assert.equal(hash(bytes),hash(expected),'Loaded CSS must match the verified candidate');
  proof.assets.push({name,sha256:hash(bytes)});
 }
 for(const width of [390,320,1440]){
  await page.setViewportSize({width,height:900});
  await page.goto('http://127.0.0.1:7810/');
  await page.locator('main .fleet-tabs [data-tab=terminals]').click();
  await page.locator('main .fleet-content[data-tab=terminals] .pane').first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const geometry=await page.locator('main .fleet-content[data-tab=terminals]').evaluate(e=>({
   overflow:document.documentElement.scrollWidth>innerWidth,
   usage:e.querySelector('.usage-line')?.getBoundingClientRect().toJSON(),
   tools:e.querySelector('.fleet-tools')?.getBoundingClientRect().toJSON(),
   rows:[...e.querySelectorAll('.pane')].map(row=>({height:row.getBoundingClientRect().height,direction:getComputedStyle(row).direction,titleWeight:getComputedStyle(row.querySelector('.project')).fontWeight,iconWidth:row.querySelector('.avatar-slot').getBoundingClientRect().width})),
  }));
  assert.equal(geometry.overflow,false);
  if(geometry.usage)assert(geometry.tools.top>=geometry.usage.bottom,'Native usage divider must not cross toolbar controls');
  assert(geometry.rows.every(r=>r.height>=44&&r.direction==='rtl'&&r.titleWeight==='400'&&r.iconWidth===26));
  await page.screenshot({path:new URL(`live-list-${width}.png`,import.meta.url).pathname});
  proof.layouts.push({width,...geometry});
 }
 await fs.writeFile(new URL('live-list-proof.json',import.meta.url),JSON.stringify(proof,null,2));
 console.log(`PASS loaded CSS byte match and read-only live terminal list at ${proof.layouts.map(x=>x.width).join(', ')}; no conversations opened or messages sent.`);
}finally{await browser.close()}

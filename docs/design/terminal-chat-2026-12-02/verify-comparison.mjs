import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {viewHref} from '../../../termcontrol/bridge/question-view.mjs';
const root=new URL('./',import.meta.url),file=new URL('three-options.html',root);
const url=`https://control.in-theflow.com${viewHref(fileURLToPath(file))}`;
const response=await fetch(url);assert.equal(response.status,200);assert.equal(await response.text(),await fs.readFile(file,'utf8'));
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  await page.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth>0),{},{timeout:15000});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  for(const id of ['soft','compact','airy']){
   const section=page.locator(`#${id}`);
   assert.equal(await section.locator('.pair').count(),2);
   assert.equal(await section.locator('img').count(),6);
   await page.locator(`nav a[href="#${id}"]`).click();
   assert(new URL(page.url()).hash===`#${id}`);
  }
 }
 await page.setViewportSize({width:1440,height:1000});
 for(const id of ['soft','compact','airy'])await page.locator(`#${id} .pair`).first().screenshot({path:fileURLToPath(new URL(`comparison-${id}.png`,root))});
 await fs.writeFile(new URL('comparison-proof.json',root),JSON.stringify({url,passed:true,http:200,exactBytes:true,images:18,viewportWidths:[1440,390],options:['soft','compact','airy']},null,2));
 console.log(`PASS: exact public page, all 18 screenshots loaded, three desktop/mobile pairs in both languages, working choice links, no horizontal overflow.\n${url}`);
}finally{await browser.close()}

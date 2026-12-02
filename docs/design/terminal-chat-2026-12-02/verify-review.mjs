import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {viewHref} from '../../../termcontrol/bridge/question-view.mjs';
import {fileURLToPath} from 'node:url';
const url=`https://control.in-theflow.com${viewHref(fileURLToPath(new URL('actual-ui-review.html',import.meta.url)))}`;
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
 assert.equal(await page.locator('.pair').count(),2);
 for(const pair of await page.locator('.pair').all())assert.equal(await pair.locator('img').count(),2);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  await page.waitForFunction(()=>[...document.images].every(image=>image.complete&&image.naturalWidth>0),{},{timeout:10000});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Review page overflows');
  assert(await page.locator('img').evaluateAll(images=>images.every(image=>image.naturalWidth>0)),'Missing screenshot');
 }
 console.log('PASS public review: two desktop/phone pairs, all six images loaded, no overflow at 1440 or 390.');
}finally{await browser.close()}

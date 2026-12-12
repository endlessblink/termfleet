// Noam 12 Dec 2026, the new agent sheet in Hebrew: "במוד עברית, כל הטקסטים צריכים להיות מימין לשמאל". An empty field
// with dir="auto" has no letters to judge by, so the browser laid it out left to right and the Hebrew hint
// ("על מה הסוכן יעבוד?", "חיפוש") sat on the left. In Hebrew mode every empty field starts on the right.
import {localAppModule} from './fixtures/local-app-modules.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {chromium} from 'playwright';
const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
const leftFields=()=>[...document.querySelectorAll('input,textarea')].filter(el=>el.offsetParent&&el.placeholder&&!el.value&&el.getAttribute('dir')!=='ltr'&&getComputedStyle(el).direction!=='rtl').map(el=>el.placeholder);
test('in Hebrew every empty field and its hint start on the right',async()=>{
 const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage({viewport:{width:412,height:844},locale:'he-IL'});
  await page.route('**/*',async route=>{const module=localAppModule(route);if(module)return module;const u=new URL(route.request().url());if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});if(u.pathname==='/api/panes')return route.fulfill({json:{panes:[]}});if(u.pathname==='/api/projects')return route.fulfill({json:{ready:true,projects:[{id:'desk-id',name:'Freelance Desk',cwd:'/desk'}],providers:[{id:'claude',name:'Claude'},{id:'codex',name:'Codex'}]}});return route.fulfill({json:{}});});
  await page.goto('https://tc.test/');
  await page.locator('.global-new-agent').click();await page.locator('.newagent textarea').waitFor();
  assert.deepEqual(await page.evaluate(leftFields),[],'new agent sheet');
  await page.locator('.newagent .project-open').click();await page.locator('.project-sheet input').waitFor();
  assert.deepEqual(await page.evaluate(leftFields),[],'project list');
 }finally{await browser.close();}
});

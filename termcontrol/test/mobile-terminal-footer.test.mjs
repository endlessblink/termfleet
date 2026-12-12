import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {localAppModule} from './fixtures/local-app-modules.mjs';

const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
const key='termcontrol-archive-open';
const now=Date.now();
const open={id:'t-current',project:'Current Project',cwd:'/fixture/current',mapGroupId:'p-now',turn:'idle',lastActiveAt:now,lastUsedAt:now};
const old={id:'t-archived',project:'Archived Project',cwd:'/fixture/archived',mapGroupId:'p-older',turn:'idle',lastActiveAt:now-9*86400000};
const catalog={ready:true,projects:[{id:'p-now',name:'Current Project',cwd:'/fixture/current'},{id:'p-older',name:'Archived Project',cwd:'/fixture/archived'},{id:'p-saved',name:'Saved Project',cwd:'/fixture/saved'}],providers:[{id:'codex',name:'Codex'}]};
async function openList(browser,width,{archived=false,lang='he'}={}){
  const page=await browser.newPage({viewport:{width,height:845},serviceWorkers:'block'});
  const panes=archived?[open,old]:[open],writes=[];
  await page.addInitScript(({key})=>{
    localStorage.setItem('termcontrol-fleet-tab','terminals');
    sessionStorage.setItem(key,'open');
  },{key});
  await page.route('**/*',async route=>{
    const {hostname,pathname}=new URL(route.request().url());
    if(hostname!=='footer.synthetic')return route.abort();
    const module=localAppModule(route);if(module)return module;
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:html});
    if(route.request().method()!=='GET')writes.push(pathname);
    if(pathname==='/api/projects')return route.fulfill({json:catalog});
    const data={ok:true,bots:[],panes,groups:panes.map(p=>({project:p.project,mapGroupId:p.mapGroupId,panes:[p]})),items:[],folders:[],skills:[],routines:[],daemon:true};
    return route.fulfill({json:data});
  });
  await page.goto('http://footer.synthetic/?lang='+lang);
  await page.locator('main .fleet-content .pane').first().waitFor({timeout:7000});
  return {page,writes};
}
test('mobile project choosing uses only the main create action; empty archive is one line',async t=>{
  const browser=await chromium.launch();t.after(()=>browser.close());
  const {page,writes}=await openList(browser,320);
  assert.equal(await page.locator('main .mobile-inbox-projects').count(),0,'duplicate projects are present');
  const create=page.getByRole('button',{name:'טרמינל חדש',exact:true});
  assert.equal(await create.count(),1);
  assert.equal(await page.locator('main .addagent:visible').count(),1);
  const items=page.locator('main .archive-compact');
  assert.equal(await items.getAttribute('open'),null,'desktop-expanded archive must not expand mobile');
  assert.equal(await items.locator('.count').count(),0);
  assert.ok((await items.boundingBox()).height<60);
  if(process.env.TF_FOOTER_CAPTURE)await page.screenshot({path:process.env.TF_FOOTER_CAPTURE});
  assert.equal(await items.locator('.archive-note').isVisible(),false);
  await items.getByRole('button',{name:'אפשרויות ארכיון'}).click();
  await page.locator('.list-sheet').first().waitFor();
  assert.equal(await items.getAttribute('open'),null,'opening the menu must not expand the archive');
  await page.keyboard.press('Escape');
  await items.locator('summary').click();
  assert.equal(await items.locator('.archive-note').innerText(),'הארכיון ריק');
  await items.locator('summary').click();
  await create.click();
  // The project chooser is a searchable list now (Noam 11 Dec 2026: "תפריט בחירת הפרוחקטים גרוע").
  const project=page.locator('.newagent .project-open:enabled');
  await project.click();
  const sheet=page.getByRole('dialog',{name:'בחירת פרויקט'});
  assert.deepEqual((await sheet.locator('.project-list button').allTextContents()).sort(),catalog.projects.map(p=>p.name).sort());
  await sheet.getByRole('searchbox').fill('saved');
  assert.deepEqual(await sheet.locator('.project-list button').allTextContents(),['Saved Project']);
  await sheet.getByRole('button',{name:'Saved Project'}).click();
  assert.equal((await project.innerText()).trim(),'Saved Project');
  assert.equal(await page.locator('.newagent select').inputValue(),'p-saved','the form itself holds the choice');
  await project.click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.newagent').count(),1,'Escape in the list goes back to the form');
  await page.getByRole('button',{name:'ביטול',exact:true}).click();
  assert.ok(!writes.includes('/api/spawn')&&!writes.includes('/api/list-folders'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
});
test('archived chats are still reachable on mobile and the desktop project section is unchanged',async t=>{
  const browser=await chromium.launch();t.after(()=>browser.close());
  const {page}=await openList(browser,390,{archived:true});
  const archive=page.locator('main .archive-compact');
  assert.equal(await archive.count(),1,'compact archive row is missing');
  await archive.locator('summary').click();
  await archive.locator('[data-id="t-archived"]').waitFor();
  assert.equal(await archive.locator('summary .count').innerText(),'1');
  const wide=(await openList(browser,1150,{archived:true,lang:'en'})).page;
  assert.equal(await wide.locator('main .archive-compact').count(),0);
  await wide.locator('main [data-archive] [data-id="t-archived"]').waitFor();
  assert.equal(await wide.locator('main .projgroup[data-group] [data-project-id="p-now"]').count(),1);
});

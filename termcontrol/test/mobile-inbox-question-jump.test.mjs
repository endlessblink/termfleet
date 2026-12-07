import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {localAppModule} from './fixtures/local-app-modules.mjs';
import {collectWaiting} from '../bridge/waiting.mjs';
const html=fs.readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
test('phone tabs show exact pending questions before recent conversations; navigation never answers',{timeout:30000},async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(3500);
  const q={id:'q-b',text:'Check the last draft?',options:['Yes','No']};
  const earlier={id:'q-earlier',text:'Keep the earlier draft?',options:['Review','Leave it']};
  const b={id:'aaaaaaaaaaaa',name:'Bot needing an answer',provider:'codex',state:'needs-you',helpers:[],pendingQuestions:[earlier,q]};
  const bots=[b,{id:'bbbbbbbbbbbb',name:'Recent bot',state:'idle',lastAt:600}];
  const start=Date.now();
  const p={id:'t-one',project:'Terminal asking',provider:'codex',turn:'waiting',lastActiveAt:start,attention:{kind:'question',title:'Pick the terminal version',questionId:'q-t'}};
  const panes=[p,{id:'t-old',project:'Older terminal',provider:'codex',turn:'idle',lastActiveAt:start-88},{id:'t-new',project:'New terminal',provider:'codex',turn:'idle',lastActiveAt:start+88}];
  let feedQuestionId='q-t',errors=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('termcontrol-fleet-tab','terminals'));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname!=='inbox.synthetic')return route.abort();
    const m=localAppModule(route);if(m)return m;
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
    if(route.request().method()!=='GET')writes.push(url.pathname);
    let data={ok:true,bots,panes,groups:[{project:'Mock',panes}],items:[],folders:[],skills:[],routines:[],daemon:true};
    if(url.pathname==='/api/bots')data={bots,groups:[]};
    if(url.pathname==='/api/waiting')data={items:collectWaiting({bots,panes})};
    if(url.pathname==='/api/bot'){
      await new Promise(r=>setTimeout(r,60));
      data={bot:b,messages:[{id:earlier.id,at:start-1000,role:'bot',text:'',question:earlier}, ...Array.from({length:65},(_,i)=>({id:'filler-'+i,role:'bot',text:'Existing conversation '+i,at:start-100+i})),{id:q.id,at:start+100,role:'bot',text:'',question:q}],requirements:[],asks:[],tryNow:[],details:{}};
    }
    if(url.pathname==='/api/feed')data={pane:p,ask:{id:feedQuestionId,kind:'question',title:'Pick the terminal version',options:[{key:'test',label:'Test version'},{key:'old',label:'Old version'}]},events:[{kind:'assistant',text:'Before the question',at:start}],reachedStart:true};
    return route.fulfill({json:data});
  });
  await page.goto('http://inbox.synthetic/?lang=en');
  const waiting=page.locator('main .mobile-inbox-waiting');
  await page.locator('main .fleet-content .pane').first().waitFor({timeout:5000});
  assert.equal(await waiting.count(),1,'outstanding questions need their own section in this tab');
  const labelPositions=await page.locator('main .fleet-tabs [role=tab]').evaluateAll(tabs=>tabs.map(tab=>{
    const label=tab.querySelector('.tab-label'), icon=tab.querySelector('.tab-icon');
    const a=label.getBoundingClientRect(), b=icon.getBoundingClientRect();
    return {visible:a.width>12, overlap:Math.min(a.right,b.right)-Math.max(a.left,b.left)};
  }));
  assert.equal(labelPositions.length,2);
  assert.ok(labelPositions.every(x=>x.visible && x.overlap<=1),JSON.stringify(labelPositions));

  assert.equal(await waiting.locator('.mobile-inbox-question').count(),1);
  assert.equal(await waiting.locator('button').getAttribute('data-question-id'),'q-t');
  const terminalOrder=()=>page.locator('main .mobile-inbox-recent .pane').evaluateAll(nodes=>nodes.map(el=>el.dataset.id));
  assert.deepEqual(await terminalOrder(),['t-new','t-old']);
  await waiting.locator('button').click();
  await page.waitForFunction(()=>document.activeElement?.dataset.askId==='q-t');
  await page.locator('header .back').click();await waiting.waitFor();
  assert.equal(await waiting.locator('button').getAttribute('data-question-id'),'q-t','reading does not resolve a question');
  feedQuestionId='changed';
  await waiting.locator('button').click();
  await page.locator('.chat-navigation-notice').waitFor();
  assert.notEqual(await page.evaluate(()=>document.activeElement?.dataset.askId),'changed','replaced question is not mistaken for the selected one');
  await page.locator('header .back').click();await waiting.waitFor();
  await page.locator('main [data-tab=bots]').click();
  await waiting.locator('[data-question-id="q-b"]').waitFor();
  assert.equal(await waiting.locator('button').count(),2);
  // S2.161 C / journey C01 (manager, 7 Dec): a bot that waits for him stays listed by name too; it is no longer moved out of the recent list.
  assert.deepEqual((await page.locator('main .mobile-inbox-recent [data-bot]').evaluateAll(nodes=>nodes.map(el=>el.dataset.bot))).sort(),['aaaaaaaaaaaa','bbbbbbbbbbbb']);
  await waiting.locator('[data-question-id="q-b"]').click();
  await page.waitForFunction(()=>document.activeElement?.dataset.qid==='q-b');
  await page.locator('header .back').click();await waiting.locator('[data-question-id="q-b"]').waitFor();
  await waiting.locator('[data-question-id="q-earlier"]').click();
  await page.waitForFunction(()=>document.activeElement?.dataset.qid==='q-earlier');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(writes.filter(x=>!['/api/presence','/api/visit','/api/usage'].includes(x)),[]);
  assert.deepEqual(errors,[]);
});

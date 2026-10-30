import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {collectWaiting} from '../bridge/waiting.mjs';

const app=fileURLToPath(new URL('../app/',import.meta.url));
test('phone Waiting stays compact, remembers repeated toggles, and opens the exact last question without sending',{timeout:30000},async t=>{
 const server=http.createServer((req,res)=>{const file=path.resolve(app,new URL(req.url,'http://fixture').pathname==='/'?'index.html':req.url.replace(/^\/app\//,''));if(!file.startsWith(app)||!fs.existsSync(file)){res.writeHead(404);return res.end();}res.setHeader('content-type',file.endsWith('.html')?'text/html':'text/javascript');res.end(fs.readFileSync(file));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),base=`http://127.0.0.1:${server.address().port}`,writes=[];
 const questions=Array.from({length:13},(_,i)=>({id:'question-'+i,text:'Original explicit question '+i+'?',options:['Preserve current work','Wait for review']}));
 const bot={id:'aaaaaaaaaaaa',name:'Question fixture',provider:'codex',state:'needs-you',helpers:[],pendingQuestions:questions};
 const messages=questions.map((question,i)=>({id:question.id,at:i,role:'bot',text:'',question}));
 await page.route('**/*',route=>{const request=route.request(),url=new URL(request.url());if(url.origin!==base)return route.abort();if(!url.pathname.startsWith('/api/'))return route.continue();if(request.method()!=='GET'){writes.push(url.pathname);return route.fulfill({json:{ok:true}});}let data={ok:true,bots:[bot],panes:[],groups:[],items:[],folders:[],skills:[],routines:[]};if(url.pathname==='/api/waiting')data={items:collectWaiting({bots:[bot]})};if(url.pathname==='/api/bot')data={bot,messages,requirements:[],asks:[],tryNow:[],details:{}};return route.fulfill({json:data});});
 await page.addInitScript(()=>localStorage.setItem('termcontrol-fleet-tab','bots'));
 await page.goto(base+'/');const panel=page.locator('.waiting-panel'),summary=panel.locator('summary');await panel.waitFor();
 assert.equal(await panel.evaluate(el=>el.open),false,'unseen Waiting starts as a compact disclosure');
 assert.equal(await panel.locator('.waiting-count').innerText(),'13');
 for(const open of [true,false,true,false]){await summary.click();await page.waitForFunction(open=>document.querySelector('.waiting-panel')?.open===open,open);}
 await page.reload();await panel.waitFor();assert.equal(await panel.evaluate(el=>el.open),false,'last close survives reload after repeated toggles');
 await summary.click();await page.reload();await panel.waitFor();assert.equal(await panel.evaluate(el=>el.open),true,'last open survives reload');
 const bounds=await panel.locator('.waiting-list').evaluate(el=>({height:el.getBoundingClientRect().height,scroll:el.scrollHeight,overflow:getComputedStyle(el).overflowY}));
 assert.ok(bounds.height<=260,JSON.stringify(bounds));assert.ok(bounds.scroll>bounds.height);assert.match(bounds.overflow,/auto|scroll/);
 await panel.locator('[data-question-id="question-12"]').click();
 const card=page.locator('[data-qid="question-12"]');await card.waitFor();await page.waitForFunction(()=>document.activeElement?.dataset.qid==='question-12');
 assert.equal(await card.locator('[data-option-id]').count(),2);
 assert.equal(await card.locator('[data-option-id]:disabled').count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(writes.filter(x=>x!=='/api/presence'),[],'navigation never answers or dismisses a real question');
});

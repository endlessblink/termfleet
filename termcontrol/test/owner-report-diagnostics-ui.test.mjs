import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import { openBotMenu, openSnapshot, CHAT_HEAD } from './helpers/chat-head.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {diagnosticRecords} from './fixtures/owner-report-diagnostic-fixture.mjs';

test('authenticated owed diagnostics reach the existing private dialog in both languages without writes',{timeout:60000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-report-diagnostics-http-')),cfg=path.join(root,'config'),cwd=path.join(root,'workspace');fs.mkdirSync(cfg);fs.mkdirSync(cwd);fs.writeFileSync(path.join(cfg,'automatic-actions.paused'),'Private diagnostics fixture remains paused.');
 const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));const origin=`http://127.0.0.1:${port}`;
 let child,output='',browser;
 t.after(async()=>{await browser?.close();if(child&&child.exitCode===null){const ended=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await ended;}fs.rmSync(root,{recursive:true,force:true});});
 child=spawn(process.execPath,[new URL('../bridge/server.mjs',import.meta.url).pathname],{stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:cfg,TC_BOTS_HOME:path.join(root,'bot-home'),TC_HOST:'127.0.0.1',TC_PORT:String(port),TC_BOT_CHECK_HOME:root,TC_CODEX_HOME:root,XDG_CONFIG_HOME:path.join(root,'xdg'),XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),XDG_CACHE_HOME:path.join(root,'cache'),TERMFLEET_REQ_DIR:path.join(root,'requests'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});
 child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);for(let n=0;n<200&&!output.includes('TermControl bridge on');n++){if(child.exitCode!==null)throw Error(output.slice(-1000));await new Promise(r=>setTimeout(r,20));}assert.match(output,/TermControl bridge on/);
 const password='private-diagnostics-fixture-password',setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.invalid',password,confirm:password})});assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie').split(';')[0];
 const made=await fetch(origin+'/api/bots',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({name:'Private report diagnostics',provider:'codex',fallback:'none',cwd})});assert.equal(made.status,200);const {bot}=await made.json();
 const file=path.join(cfg,'bots',bot.id,'bot.json'),chat=path.join(cfg,'bots',bot.id,'chat.jsonl'),saved=JSON.parse(fs.readFileSync(file));saved.ownerAssignments=diagnosticRecords(saved);saved.ownerAssignments.historical={claim:{state:'produced-unverified'}};saved.ownerAssignments.corrupt={report:{state:'owed'},reportIntent:{private:'PRIVATE_CORRUPT_MARKER'}};fs.writeFileSync(file,JSON.stringify(saved));
 const before=fs.readFileSync(file),history=fs.readFileSync(chat);
 assert.equal((await fetch(origin+'/api/bot?id='+bot.id,{redirect:'manual'})).status,401);
 for(const route of ['/api/bots','/api/bot?id='+bot.id]){
  const response=await fetch(origin+route,{headers:{cookie}});assert.equal(response.status,200);const body=await response.json(),projected=body.bot||body.bots.find(b=>b.id===bot.id);
  assert.equal(projected.helperDelivery.reports.length,9);assert.equal(projected.state,'idle');assert.deepEqual(projected.pendingQuestions,[]);assert.doesNotMatch(JSON.stringify(body),/PRIVATE_|reportIntent|resultCapture|resultPreview/);
 }
 browser=await chromium.launch({headless:true});const errors=[],writes=[];
 for(const width of [390,1400])for(const language of ['en','he']){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),split=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin}]);
  await context.addInitScript(value=>localStorage.setItem('termcontrol-language',value),language);
  await context.route('**/*',route=>{const q=route.request(),u=new URL(q.url());if(q.method()!=='GET'||u.origin!==origin){writes.push(u.pathname);return route.abort();}u.searchParams.delete('read');return route.continue({url:u.href});});
  const page=await context.newPage();page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+'/#bot:'+bot.id);await page.locator('.bot-feed').waitFor();
  assert.equal(await page.locator('.bot-attention').isVisible(),false);assert.equal(await page.locator('.bot-unanswered').isVisible(),false);
  await openBotMenu(page);await page.locator('.bot-menu-sheet [data-act=activity]').click();/* diagnostics lives behind "activity and diagnostics" (approved 7-row menu) */await page.locator('[data-act=diagnostics]').click();const dialog=page.locator('dialog'),words=await dialog.innerText();
  assert.match(words,language==='en'?/answer is still owed/:/עדיין חסרה תשובה בדוקה/);
  for(const pattern of language==='en'?[/No supported checker/,/not reserved before/,/outcome is unconfirmed/,/bot was paused/,/provider or conversation changed/,/complete result/,/exact original assignment/,/Current delivery permission/,/saved report record could not be verified/]:[/בודק נתמך/,/לא נשמרה לפני העבודה/,/התוצאה לא אושרה/,/הבוט הושהה/,/הספק או השיחה השתנו/,/התוצאה המלאה/,/בדיוק למשימה המקורית/,/הרשאת המסירה הנוכחית/,/לא ניתן לאמת רשומת תשובה/])assert.match(words,pattern);
  assert.doesNotMatch(words,/PRIVATE_/);assert.ok((await dialog.locator('button').boundingBox()).height>=44);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await context.close();
 }
 assert.deepEqual(fs.readFileSync(file),before,'API and dialog reads do not mutate saved report state');
 // Existing string diagnostics remain literal text after adding localized pairs.
 const hostile='<img src=x onerror="globalThis.reportDiagnosticExecuted=true">';saved.helperEnrollments={fixture:{unresolved:hostile}};fs.writeFileSync(file,JSON.stringify(saved));
 const context=await browser.newContext({serviceWorkers:'block'}),split=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin}]);await context.route('**/*',route=>{const q=route.request(),u=new URL(q.url());if(q.method()!=='GET'||u.origin!==origin)return route.abort();u.searchParams.delete('read');return route.continue({url:u.href});});const page=await context.newPage();await page.goto(origin+'/#bot:'+bot.id);await page.locator('.bot-feed').waitFor();await openBotMenu(page);await page.locator('.bot-menu-sheet [data-act=activity]').click();/* diagnostics lives behind "activity and diagnostics" (approved 7-row menu) */await page.locator('[data-act=diagnostics]').click();assert.ok((await page.locator('dialog').innerText()).includes(hostile));assert.equal(await page.locator('dialog img').count(),0);assert.equal(await page.evaluate(()=>globalThis.reportDiagnosticExecuted),undefined);await context.close();
 // The app's existing click telemetry and presence are blocked at the route;
 // neither is execution or report delivery, and no POST reaches the server.
 assert.ok(writes.every(route=>route==='/api/usage'||route.includes('presence')));assert.deepEqual(errors,[]);assert.deepEqual(fs.readFileSync(chat),history);assert.deepEqual(fs.readFileSync(file),Buffer.from(JSON.stringify(saved)));assert.ok(!saved.inflight);assert.equal(saved.queued?.length||0,0);assert.deepEqual(fs.readFileSync(path.join(cfg,'automatic-actions.paused'),'utf8'),'Private diagnostics fixture remains paused.');
 assert.notDeepEqual(before,fs.readFileSync(file),'only the explicit escaping fixture changed saved bytes');
});

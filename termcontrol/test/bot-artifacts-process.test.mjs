import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';

test('authenticated saved result opens as an exact readable download from the real private phone app; outside paths and stale replies fail closed',{timeout:30000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-artifact-http-')),cfg=path.join(root,'config'),cwd=path.join(root,'workspace');fs.mkdirSync(cfg);fs.mkdirSync(cwd);fs.writeFileSync(path.join(cfg,'automatic-actions.paused'),'Private fixture remains paused.');
 const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));const origin=`http://127.0.0.1:${port}`;
 let child,output='',browser;
 t.after(async()=>{await browser?.close();if(child&&child.exitCode===null){const ended=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await ended;}fs.rmSync(root,{recursive:true,force:true});});
 child=spawn(process.execPath,[process.env.TF_ARTIFACT_SERVER_BASELINE || new URL('../bridge/server.mjs',import.meta.url).pathname],{stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:cfg,...(process.env.TC_CHAT_VIEW_HTML?{TC_APP_DIR:path.dirname(process.env.TC_CHAT_VIEW_HTML)}:{}),TC_BOTS_HOME:path.join(root,'bot-home'),TC_HOST:'127.0.0.1',TC_PORT:String(port),TC_BOT_CHECK_HOME:root,TC_CODEX_HOME:root,XDG_CONFIG_HOME:path.join(root,'xdg'),XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),XDG_CACHE_HOME:path.join(root,'cache'),TERMFLEET_REQ_DIR:path.join(root,'requests'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});
 child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);for(let i=0;i<200&&!output.includes('TermControl bridge on');i++){if(child.exitCode!==null)throw Error(output.slice(-1000));await new Promise(r=>setTimeout(r,20));}assert.match(output,/TermControl bridge on/);
 const post=(route,body,cookie='')=>fetch(origin+route,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.test',password:'private-artifact-fixture-password',confirm:'private-artifact-fixture-password'})});assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie').split(';')[0];
 const made=await post('/api/bots',{name:'Private result link fixture',provider:'codex',fallback:'none',cwd},cookie);assert.equal(made.status,200);const{bot}=await made.json();
 const bytes='{"verified":true,"value":28}\n';fs.writeFileSync(path.join(cwd,'result.json'),bytes);fs.writeFileSync(path.join(root,'outside.json'),'private sidecar');
 const file=path.join(cfg,'bots',bot.id,'chat.jsonl'),row={id:'savedreply123',role:'bot',at:Date.now(),text:`Verified result: [Open result](result.json). [Outside](${root}/outside.json).`};fs.appendFileSync(file,JSON.stringify(row)+'\n');const history=fs.readFileSync(file);
 const response=await fetch(origin+'/api/bot?id='+bot.id,{headers:{cookie}});assert.equal(response.status,200);const view=await response.json(),projected=view.messages.find(m=>m.id===row.id);assert.ok(projected.renderText,'real API must project the result link');assert.equal(projected.text,row.text);
 const href=projected.renderText.match(/\]\((\/api\/bot-artifact\?[^)]+)\)/)[1];assert.equal((await fetch(origin+href,{redirect:'manual'})).status,401);
 const download=await fetch(origin+href,{headers:{cookie}});assert.equal(download.status,200);assert.match(download.headers.get('content-disposition'),/^attachment;/);assert.equal(download.headers.get('cache-control'),'no-store');assert.equal(await download.text(),bytes);
 const forged=new URL(href,origin);forged.searchParams.set('link','1');assert.equal((await fetch(forged,{headers:{cookie}})).status,404);
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true,serviceWorkers:'block'});const split=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin}]);
 await context.route('**/*',route=>{const q=route.request(),u=new URL(q.url());if(q.method()!=='GET'||u.origin!==origin)return route.abort();u.searchParams.delete('read');return route.continue({url:u.href});});
 const page=await context.newPage();await page.goto(origin);await page.locator(`.bot-row[data-bot="${bot.id}"]`).click();const link=page.locator(`[data-mid="${row.id}"] a.msg-link`).filter({hasText:'Open result'});await link.waitFor();assert.equal(await link.getAttribute('download'),'');
 const pending=page.waitForEvent('download');await link.click();const actual=await pending;assert.equal(actual.suggestedFilename(),'result.json');assert.equal(fs.readFileSync(await actual.path(),'utf8'),bytes);assert.equal(await page.locator(`[data-mid="${row.id}"] a.msg-link`).count(),1);assert.deepEqual(fs.readFileSync(file),history,'download and app refresh must not append a reply or approval');
 // Exercise the actual embedded-PC handler too: downloads must bypass its external-browser POST.
 await context.route(origin+'/private-artifact-frame',route=>route.fulfill({contentType:'text/html',body:`<iframe src="${origin}/" style="width:100%;height:900px"></iframe>`}));
 await page.setViewportSize({width:1400,height:1000});await page.goto(origin+'/private-artifact-frame');
 const frame=page.frames().find(f=>f.parentFrame());await frame.locator(`.bot-row[data-bot="${bot.id}"]`).click();
 const embedded=frame.locator(`[data-mid="${row.id}"] a.msg-link`).filter({hasText:'Open result'});await embedded.waitFor();
 const pcPending=page.waitForEvent('download');await embedded.click();const pcDownload=await pcPending;assert.equal(fs.readFileSync(await pcDownload.path(),'utf8'),bytes);
 await embedded.click({button:'right'});const menu=frame.locator('.link-menu a');assert.equal(await menu.getAttribute('download'),'','existing Open link menu must preserve download behavior');
 const menuPending=page.waitForEvent('download');await menu.click();const menuDownload=await menuPending;assert.equal(fs.readFileSync(await menuDownload.path(),'utf8'),bytes);


 fs.writeFileSync(file,history.toString().replace(row.text,row.text+' changed'));assert.equal((await fetch(origin+href,{headers:{cookie}})).status,404);
 assert.equal(fs.readFileSync(path.join(cfg,'automatic-actions.paused'),'utf8'),'Private fixture remains paused.');
});

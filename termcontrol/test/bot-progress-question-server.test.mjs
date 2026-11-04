import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { takeSteer } from '../bridge/side-reply.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('isolated authenticated bridge registers progress-only question, renders options, and settles answer across reload', { timeout: 45000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-progress-server-'));
  const config = path.join(dir, 'config'), home = path.join(dir, 'home');
  let id, folder;
  fs.mkdirSync(config, { recursive: true });
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  const release = path.join(dir, 'release'), bin = path.join(dir, 'fake-codex.mjs');
  const sideWaiting = path.join(dir, 'side-waiting'), sideRelease = path.join(dir, 'side-release');
  fs.writeFileSync(bin, `#!/usr/bin/env node
import fs from 'node:fs';
const out = event => process.stdout.write(JSON.stringify(event) + '\\n');
if (process.cwd().endsWith('/side')) {
  fs.writeFileSync(${JSON.stringify(sideWaiting)}, 'waiting');
  const timer=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(sideRelease)}))return;clearInterval(timer);
    out({type:'item.completed',item:{type:'agent_message',text:'REPLY: You meant finecut.\\nPASS_ON: no'}});
    out({type:'turn.completed'});},10);
} else {
out({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'});
out({type:'item.completed',item:{id:'progress',type:'agent_message',text:'Question 1: When you say add this today without giving a time, what should Desk do? - Save it under today without a time, then confirm the save (recommended) - Ask me for a time before saving - Keep it as a proposal until I approve the whole day’s plan'}});
out({type:'item.started',item:{id:'work',type:'command_execution',command:'synthetic delayed check'}});
const timer=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(release)}))return;clearInterval(timer);
out({type:'item.completed',item:{id:'final',type:'agent_message',text:'Waiting for your answer to Question 1.'}});
out({type:'turn.completed'});},10);
}
`, { mode: 0o755 });
  const requests = [], socket = path.join(dir, 'daemon.sock');
  const daemon = net.createServer(conn => {
    let raw = ''; conn.on('data', chunk => { raw += chunk; });
    conn.on('end', () => {
      const request = JSON.parse(raw); requests.push(request.type);
      conn.end(JSON.stringify({ type: request.type, sessions: [], reachable: true }));
    });
  });
  await new Promise(resolve => daemon.listen(socket, resolve));
  t.after(() => daemon.close());
  const reservation = net.createServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], {
    cwd: new URL('../..', import.meta.url), stdio: ['ignore', 'ignore', 'ignore'],
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME:path.join(dir,'xdg-config'),XDG_CACHE_HOME:path.join(dir,'cache'),TC_BOTS_HOME:home, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config,
      TC_BOT_CHECK_HOME: home, TC_CODEX_HOME: home, TC_CODEX_BIN: bin,
      XDG_DATA_HOME: path.join(dir, 'data'), TERMFLEET_DAEMON_SOCKET: socket,
      TERMFLEET_GENTLE_BRAINS: '0', TC_PAUSE_AUTOMATIC_ACTIONS: '1', TC_NO_AGENT_HEALTH: '1',
      TC_NO_CANARY: '1', TC_NO_TERMINAL_HEALTH: '1', TC_NO_WATCHDOG: '1',
      TC_NO_AUTO_CLEANUP: '1', TC_NO_AUTO_SLEEP: '1', TC_NO_DOCK_ICON: '1' },
  });
  t.after(async () => {
    fs.writeFileSync(release, 'release');
    fs.writeFileSync(sideRelease, 'release');
    if (child.exitCode === null) {
      const exited = once(child, 'exit'); child.kill('SIGTERM');
      const force = setTimeout(() => child.kill('SIGKILL'), 1500);
      await exited; clearTimeout(force);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:' + port;
  let ready = false;
  for (let n = 0; n < 100; n++) {
    try { if ((await fetch(origin + '/login')).ok) { ready = true; break; } } catch {}
    if (child.exitCode !== null) break;
    await delay(50);
  }
  assert.ok(ready, 'disposable bridge started');
  const secret = 'disposable-fixture-only';
  const auth = await fetch(origin + '/setup', { method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
    body: new URLSearchParams({ email: 'fixture@example.test', password: secret, confirm: secret }) });
  assert.equal(auth.status, 302);
  const cookie = auth.headers.get('set-cookie')?.split(';')[0]; assert.ok(cookie);
  const creation=await fetch(origin+'/api/bots',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({name:'Synthetic progress',provider:'codex',cwd:dir})});
  assert.equal(creation.status,200);const created=await creation.json();
  assert.match(created.bot.generationId,/^[0-9a-f-]{36}$/,'authenticated creation must establish a fresh canonical generation');
  id=created.bot.id;folder=path.join(config,'bots',id);
  const get = async () => (await fetch(origin + '/api/bot?id=' + id, { headers: { cookie } })).json();
  const sent = await fetch(origin + '/api/bot/send', { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ id, text: 'Inspect the delayed fixture.' }) });
  assert.equal(sent.status, 200, JSON.stringify(await sent.json()));
  let during;
  for (let n = 0; n < 100; n++) { during = await get(); if (during.messages.some(row => row.progress)) break; await delay(30); }
  assert.ok(during.messages.some(row=>row.progress), JSON.stringify(during.messages));
  assert.deepEqual(during.messages.filter(row => row.progress).map(row => row.text), ['Question 1: When you say add this today without giving a time, what should Desk do?\n\n- Save it under today without a time, then confirm the save (recommended) - Ask me for a time before saving - Keep it as a proposal until I approve the whole day’s plan']);
  assert.equal(during.messages.some(row => row.role === 'bot'), false);
  const browser = await chromium.launch({ headless: true }); t.after(() => browser.close());
  const pages = [];
  for (const width of [390, 1400]) {
    const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
    const split = cookie.indexOf('=');
    await context.addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: origin }]);
    const page = await context.newPage(); await page.goto(origin + '/#bot:' + id);
    await page.locator('.bot-activity', { hasText: 'Question 1: When you say add this today without giving a time, what should Desk do? - Save it under today without a time, then confirm the save (recommended) - Ask me for a time before saving - Keep it as a proposal until I approve the whole day’s plan' }).waitFor();
    assert.equal(await page.getByText('Waiting for your answer to Question 1.', { exact: true }).count(), 0);
    pages.push(page);
  }
  fs.writeFileSync(release, 'release');
  const questionText='Question 1: When you say add this today without giving a time, what should Desk do?';
  for (const page of pages) {
    const card=page.locator('.bot-question');await card.waitFor();
    assert.equal(await card.count(),1);assert.match(await card.innerText(),/Save it under today/);
    assert.equal(await card.locator('[data-answer]').count(),3);
    assert.equal(await page.locator('.bot-unanswered [data-question-jump]').count(),1);
    await page.reload();await page.locator('.bot-question').waitFor();
    assert.equal(await page.locator('.bot-unanswered [data-question-jump]').count(),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:`/tmp/termfleet-progress-question-isolated-${page.viewportSize().width}.png`});
  }
  const data=await get(),card=data.messages.find(m=>m.question);
  assert.equal(card.question.text,questionText);assert.equal(card.question.options.length,3);
  fs.writeFileSync(bin,`#!/usr/bin/env node
process.stdout.write(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Recorded fixture choice.'}})+'\\n');
process.stdout.write(JSON.stringify({type:'turn.completed'})+'\\n');
`,{mode:0o755});
  const choiceRequest=pages[0].waitForRequest(request=>request.url().endsWith('/api/bot/send')&&request.method()==='POST');
  await pages[0].locator(`[data-qid="${card.id}"] [data-answer]`).first().click();
  const choicePayload=(await choiceRequest).postDataJSON();
  assert.deepEqual(choicePayload.questionAnswer,{kind:'choice',optionId:card.id+':0'});
  for(let n=0;n<100;n++){const d=await get();if(d.bot.state!=='working')break;await delay(30);}
  const after=await get(),settled=after.messages.find(m=>m.id===card.id);
  assert.equal(settled.questionResolution.state,'answered');
  const operator=after.messages.find(m=>m.id===settled.questionResolution.id);assert.deepEqual(operator.questionAnswer,choicePayload.questionAnswer);
  const retry=await fetch(origin+'/api/bot/send',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({...choicePayload,sendId:'different-send-id'})});assert.equal(retry.status,400);
  const replay=await fetch(origin+'/api/bot/send',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(choicePayload)});assert.equal((await replay.json()).repeated,true);
  assert.ok(after.messages.some(m=>m.role==='operator'&&m.answerTo===card.id&&m.text===card.question.options[0]));
  for(const page of pages){await page.reload();await page.locator('.bot-feed').waitFor();assert.equal(await page.locator('.bot-unanswered [data-question-jump]').count(),0);}
  const ownId='222222222222',ownWords='רק אחרי הבדיקות';
  fs.appendFileSync(path.join(folder,'chat.jsonl'),JSON.stringify({id:ownId,role:'bot',at:Date.now(),text:'',question:{text:'What should the next fixture do?',options:['Continue','Wait']}})+'\n');
  const mobile=pages[0];await mobile.reload();await mobile.locator(`[data-qid="${ownId}"] .bot-q-own:not([data-resolve-question])`).click();
  const ownBox=mobile.locator(`[data-qid="${ownId}"] textarea`);await ownBox.fill(ownWords);await delay(2200);assert.equal(await ownBox.inputValue(),ownWords);
  const ownRequest=mobile.waitForRequest(request=>request.url().endsWith('/api/bot/send')&&request.method()==='POST');
  await mobile.locator(`[data-qid="${ownId}"] [type=submit]`).click();const ownPayload=(await ownRequest).postDataJSON();assert.deepEqual(ownPayload.questionAnswer,{kind:'text',text:ownWords});
  for(let n=0;n<100;n++){const d=await get();if(d.bot.state!=='working')break;await delay(30);}
  const ownSaved=(await get()).messages.find(m=>m.role==='operator'&&m.answerTo===ownId);assert.equal(ownSaved.text,ownWords);assert.deepEqual(ownSaved.questionAnswer,{kind:'text'});
  for(const page of pages){await page.reload();await page.locator(`[data-qid="${ownId}"].answered`).waitFor();assert.equal(await page.locator('.bot-unanswered [data-question-jump]').count(),0);}
  assert.ok(requests.every(type=>['listSessions','status','getSnapshot','readSession'].includes(type)));
  fs.writeFileSync('/tmp/termfleet-progress-question-isolated.json',JSON.stringify({at:new Date().toISOString(),scope:'Disposable authenticated bridge, fake provider and daemon; no real bot data',widths:[390,1400],cardId:card.id,options:card.question.options,question:questionText,settled:settled.questionResolution,typedChoice:choicePayload.questionAnswer,typedOwnText:ownSaved.questionAnswer,duplicateRejected:true,replayIdempotent:true,daemonReadsOnly:true},null,2));
});

import '../termcontrol/test/english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { validateReplyScope, runtimeSourceDigest, validateBrowserIdentity, inspectDeployedRelease, collectDeployedReply, withPrivateHeadlessBroker, DEPLOYED_REPLY_PRODUCER } from '../scripts/lib/deployed-reply-evidence.mjs';
import { defaultDeployedReplyProducers, verifyDeployedReply, DEPLOYED_REPLY_TIMEOUT_MS } from '../scripts/lib/deployed-reply-producer.mjs';

const hash = 'a'.repeat(64);
const spec = { botId: 'abc123', generationId: 'generation-1', ownerMessageId: 'owner-1', ownerTextSha256: hash,
  requestWordsSha256: hash, replyId: 'reply-1', replyTextSha256: hash };

test('delivery requires exact canonical request, owner message, reply and generation', () => {
  const text = '```text\nEntire original prompt\n```';
  const binding = { ...spec, ownerTextSha256: runtimeSourceDigest([text]), requestWordsSha256: runtimeSourceDigest([text]), replyTextSha256: runtimeSourceDigest([text]) };
  const view = { bot: { id: 'abc123', generationId: 'generation-1' }, messages: [{ id: 'owner-1', role: 'operator', text }, { id: 'reply-1', role: 'bot', text }] };
  const items = [{ id: 'R-1', source: 'bot:abc123', msgId: 'owner-1', words: text }];
  assert.equal(validateReplyScope({ requestId: 'R-1', spec: binding, view, items }).reply.text, text);
  for (const patch of [{ source: 'bot:other' }, { msgId: 'different' }, { words: 'truncated' }]) {
    assert.throws(() => validateReplyScope({ requestId: 'R-1', spec: binding, view, items: [{ ...items[0], ...patch }] }));
  }
  assert.throws(() => validateReplyScope({ requestId: 'R-1', spec: binding, view: { ...view, bot: { ...view.bot, generationId: 'new-generation' } }, items }));
  assert.throws(() => validateReplyScope({ requestId: 'R-1', spec: binding, view: { ...view, messages: [view.messages[0], { id: 'next-owner', role: 'operator', text: 'Another task' }, view.messages[1]] }, items }));
  assert.throws(() => validateReplyScope({ requestId: 'R-1', spec: binding, view: { ...view, messages: [...view.messages, view.messages[1]] }, items }));
});

test('a broker assertion cannot make a regular browser or persistent context private headless', () => {
  assert.throws(() => validateBrowserIdentity({ version: { product: 'Chrome/1', userAgent: 'Chrome/1' }, args: ['--headless'], privateContexts: ['private'], contextId: 'private' }));
  assert.throws(() => validateBrowserIdentity({ version: { product: 'HeadlessChrome/1' }, args: [], privateContexts: ['private'], contextId: 'private' }));
  assert.throws(() => validateBrowserIdentity({ version: { product: 'HeadlessChrome/1' }, args: ['--headless'], privateContexts: ['private'], contextId: 'default' }));
  assert.equal(validateBrowserIdentity({ version: { product: 'HeadlessChrome/1' }, args: ['--headless=new'], privateContexts: ['private'], contextId: 'private' }), true);
});

test('the default producer does not accept invented JSON or a passed flag without a fresh authenticated collector', () => {
  assert.equal(defaultDeployedReplyProducers['termcontrol-deployed-reply-integrity-v1']({ receipt: { passed: true }, context: {} }), false);
});

test('a timed-out fresh verifier refuses before the provider hook deadline', () => {
  let timeout;
  const receipt = { producer: DEPLOYED_REPLY_PRODUCER, passed: true };
  const context = { repo: process.cwd(), behavior: { contract: DEPLOYED_REPLY_PRODUCER } };
  assert.equal(verifyDeployedReply({ receipt, context }, { run: (_bin, _args, options) => { timeout = options.timeout; return { error: { code: 'ETIMEDOUT' }, status: null, signal: 'SIGTERM' }; } }), false);
  assert.equal(timeout, DEPLOYED_REPLY_TIMEOUT_MS);
  assert.ok(timeout <= 10000, 'returns a denial before the 15-second hook deadline');
  assert.equal(verifyDeployedReply({ receipt, context }), false, 'fabricated receipt still needs an authenticated broker');
  assert.equal(verifyDeployedReply({ receipt, context, deadline: Date.now() - 1 }, { run: () => { throw Error('must not spawn'); } }), false);
});

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function fixture(t, { actualApp = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deployed-reply-'));
  const repo = path.join(root, 'repo'), release = path.join(root, 'release');
  fs.mkdirSync(repo); fs.mkdirSync(release);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = args => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  git(['init', '-q']); git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.test']);
  const serverSource = "const runtime = {source_sha256: createHash('sha256').update(['server.mjs', '../app/reply-content.mjs'].map(name => fs.readFileSync(path.join(here, name), 'utf8')).join('\\n')).digest('hex')};";
  const page = `<!doctype html><body><main id="chat"></main><script type="module">
    import {replyParts} from '/app/reply-content.mjs';
    const view=await(await fetch('/api/bot?id=abc123&read=1')).json();
    for(const row of view.messages){const el=document.createElement('article');el.dataset.mid=row.id;
      el.className='msg';const bubble=document.createElement('div');bubble.className='bubble';bubble.dataset.copyText=row.text;
      for(const part of replyParts(row.text)){const child=document.createElement(part.code?'pre':'span');child.textContent=part.code?part.content:part.text;bubble.append(child);}
      el.append(bubble);const menu=document.createElement('details');menu.className='message-menu';menu.innerHTML='<summary>More</summary><button class="copy-message">Copy</button>';
      menu.querySelector('button').onclick=()=>navigator.clipboard.writeText(bubble.dataset.copyText);el.append(menu);document.querySelector('#chat').append(el);}
    </script>`;
  const sources = { 'termcontrol/bridge/server.mjs': serverSource, 'termcontrol/app/index.html': page,
    'termcontrol/app/reply-content.mjs': fs.readFileSync(new URL('../termcontrol/app/reply-content.mjs', import.meta.url)) };
  if (actualApp) {
    sources['termcontrol/app/index.html']=fs.readFileSync(new URL('../termcontrol/app/index.html',import.meta.url));
    for(const file of fs.readdirSync(new URL('../termcontrol/app/',import.meta.url)).filter(name=>name.endsWith('.mjs')))
      sources['termcontrol/app/'+file]=fs.readFileSync(new URL('../termcontrol/app/'+file,import.meta.url));
  }
  for (const [name, text] of Object.entries(sources)) { fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true }); fs.writeFileSync(path.join(repo, name), text); }
  git(['add', '.']); git(['commit', '-qm', 'fixture']); const revision = git(['rev-parse', 'HEAD']);
  for (const [name, text] of Object.entries(sources)) { const file = path.join(release, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { mode: 0o444 }); }
  fs.writeFileSync(path.join(release, 'release-info.json'), JSON.stringify({ commit: revision }), { mode: 0o444 });
  return { root, repo, release, revision, sources, artifact: inspectDeployedRelease({ repo, revision, releaseDir: release }) };
}

test('the artifact checker compares all committed source bytes and refuses changed or writable releases', t => {
  const f = fixture(t), file = path.join(f.release, 'termcontrol/app/index.html');
  fs.chmodSync(file, 0o644);
  assert.throws(() => inspectDeployedRelease({ repo: f.repo, revision: f.revision, releaseDir: f.release }), /mutable/);
  fs.writeFileSync(file, 'different immutable bytes'); fs.chmodSync(file, 0o444);
  assert.throws(() => inspectDeployedRelease({ repo: f.repo, revision: f.revision, releaseDir: f.release }), /differs/);
});

const deniedOperations=[['POST','/api/bot/send'],['PUT','/api/usage'],['POST','/api/usage?other=write'],['POST','/api/usage/'],['POST','http://127.0.0.1:1/api/usage'],['PUT','/api/presence'],['POST','/api/presence?other=write'],['POST','/api/presence/'],['POST','http://127.0.0.1:1/api/presence']];
const browserCases=[...[false,'LF','CRLF'].map(actualApp=>({actualApp})),...['LF','CRLF'].flatMap(actualApp=>deniedOperations.map(denial=>({actualApp,denial}))),{actualApp:false,denial:['POST','/api/bot/send'],closeCancelsClick:true},...['error','timeout','route-timeout','route-error'].map(cleanupFailure=>({actualApp:false,cleanupFailure}))];
for(const {actualApp,denial,closeCancelsClick,cleanupFailure} of browserCases)test(cleanupFailure ? `private observation refuses ${cleanupFailure} cleanup without removing route containment` : denial ? `actual app ${actualApp} immediately refuses ${denial.join(' ')}${closeCancelsClick?' with a close-cancelled click':''}` : actualApp ? `actual app ${actualApp} telemetry stays local while the private collector verifies copy and full literals in six views` : 'actual private headless browser exercises authenticated existing reply copy and full literals in six views', { timeout: 45000 }, async t => {
  const started=Date.now(),mark=phase=>t.diagnostic(`${Date.now()-started}ms ${phase}`);
  const f = fixture(t,{actualApp}), original = 'Original prompt\r\n~~~~text\r\n<pasted_content>literal</pasted_content>\r\n```\r\n~~~~\r\n';
  const text=actualApp==='LF'?original.replace(/\r\n/g,'\n'):original;
  const view = { bot: { id: 'abc123', generationId: 'generation-1',name:'Delivered fixture',provider:'codex',active:'codex',state:'idle',helpers:[] }, messages: [{ id: 'owner-1', role: 'operator', text: 'Please preserve the complete prompt.' }, { id: 'reply-1', role: 'bot', text }],requirements:[],asks:[],details:{},tryNow:[] };
  const items = [{ id: 'R-1', source: 'bot:abc123', msgId: 'owner-1', words: view.messages[0].text }];
  const requests = [], runtime = { pid: 123, loaded_at: 'fixture-start', source_sha256: f.artifact.runtimeSourceSha256 };
  let serveWrongAsset = false;
  const server = http.createServer((req, res) => {
    requests.push(req.method + ' ' + req.url);
    if (req.headers.cookie !== 'private-fixture=authorized') { res.writeHead(401); return res.end('Sign in'); }
    const url = new URL(req.url, 'http://localhost');
    const bodies = { '/api/action-evidence': JSON.stringify({ runtime }), '/api/bot': JSON.stringify(view), '/api/requirements': JSON.stringify({ items }),
      '/': f.sources['termcontrol/app/index.html'], '/api/bots':JSON.stringify({bots:[view.bot],groups:[]}) };
    for(const [name,source] of Object.entries(f.sources))if(name.startsWith('termcontrol/app/')&&name.endsWith('.mjs'))bodies[name.slice('termcontrol'.length)]=source;
    if(url.pathname.startsWith('/api/')&&!bodies[url.pathname])bodies[url.pathname]=JSON.stringify({ok:true,bots:[],groups:[],panes:[],rooms:[],agents:[],folders:[],skills:[],items:[],routines:[],asks:[]});
    if (!bodies[url.pathname]) { res.writeHead(404); return res.end(); }
    res.setHeader('content-type', url.pathname.endsWith('.mjs') ? 'text/javascript' : url.pathname === '/' ? 'text/html' : 'application/json'); res.end(serveWrongAsset && url.pathname === '/' ? '<html>Old release</html>' : bodies[url.pathname]);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const ref = (name, data) => { const file = path.join(f.root, name); const bytes = JSON.stringify(data); fs.writeFileSync(file, bytes); return { path: file, sha256: digest(bytes) }; };
  const behavior = { ...spec, contract: DEPLOYED_REPLY_PRODUCER, ownerTextSha256: digest(view.messages[0].text), requestWordsSha256: digest(items[0].words), replyTextSha256: digest(text) };
  const repair = { requestId: 'R-1', sessionId: 'private-fixture-session', repo: f.repo, revision: f.revision, artifact: ref('artifact.json', f.artifact),
    environment: { ...ref('environment.json', { kind: 'termcontrol-deployed-environment', id: 'private-fixture', origin, service: 'termcontrol.service' }), id: 'private-fixture' },
    behavior: { contract: DEPLOYED_REPLY_PRODUCER, evidence: ref('behavior.json', behavior) } };
  const reservation = net.createServer(); await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const debugPort = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
  const browser = await chromium.launch({ headless: true, args: ['--enable-automation', '--remote-debugging-port=' + debugPort] }); t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' }); const initial = await context.newPage();
  const cdp = await browser.newBrowserCDPSession(), pageCdp = await context.newCDPSession(initial);
  const identity = { version: await cdp.send('Browser.getVersion'), args: (await cdp.send('Browser.getBrowserCommandLine')).arguments,
    privateContexts: (await cdp.send('Target.getBrowserContexts')).browserContextIds, contextId: (await pageCdp.send('Target.getTargetInfo')).targetInfo.browserContextId };
  mark('starting unauthenticated refusal');
  await assert.rejects(collectDeployedReply({ context, repair, identity, readServicePid: () => 123 }), /authenticated/);
  mark('finished unauthenticated refusal');
  await context.addCookies([{ name: 'private-fixture', value: 'authorized', url: origin }]);
  if(cleanupFailure){
    const fresh=await browser.newContext({serviceWorkers:'block'});
    await fresh.addCookies([{name:'private-fixture',value:'authorized',url:origin}]);
    const newPage=fresh.newPage.bind(fresh),unroute=fresh.unroute.bind(fresh),route=fresh.route.bind(fresh);
    let observedPage,close,unroutes=0,deadline,handler;
    fresh.route=async(pattern,observe)=>{handler=observe;return route(pattern,observe);};
    fresh.unroute=async(...args)=>{unroutes++;return unroute(...args);};
    fresh.newPage=async()=>{observedPage=await newPage();close=observedPage.close.bind(observedPage);
      observedPage.close=async()=>{
        if(cleanupFailure==='error')throw Error('private close failure');
        if(cleanupFailure==='timeout')return new Promise(()=>{});
        // Model an already-routed keepalive whose browser acknowledgement stalls
        // even after close. It must retain containment and invalidate evidence.
        handler({request:()=>({frame:()=>({page:()=>observedPage}),url:()=>origin+'/api/usage',method:()=> 'POST'}),
          fulfill:()=>cleanupFailure==='route-error'?Promise.reject(Error('private route failure')):new Promise(()=>{})}).catch(()=>{});
        return close();
      };
      return observedPage;};
    try{
      await assert.rejects(Promise.race([collectDeployedReply({context:fresh,repair,identity,readServicePid:()=>123}),
        new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('missing bounded cleanup refusal')),3000);})]),
      cleanupFailure==='error'?/cleanup failed.*private close failure/:cleanupFailure==='route-error'?/cleanup failed.*route failure/:/cleanup.*timed out/);
      assert.equal(unroutes,0,'keep interception installed until the observation target is confirmed closed');
      assert.equal(observedPage.isClosed(),cleanupFailure.startsWith('route-'),'failed closure or drainage cannot produce a successful receipt');
    }finally{clearTimeout(deadline);if(close)await close();await fresh.close();}
    return;
  }
  if(!denial){
  mark('starting direct six-view observation');
  const receipt = await collectDeployedReply({ context, repair, identity, readServicePid: () => 123 });
  mark('finished direct six-view observation');
  assert.equal(receipt.observations.length, 6);
  assert.deepEqual(receipt.observations.map(row => [row.width, row.connection]), [1440,390].flatMap(width => ['initial','reload','reconnect'].map(connection => [width, connection])));
  assert.ok(receipt.observations.every(row => row.copySha256 === digest(text)));
  const presenceRequests=receipt.observationTelemetry.routes.find(row=>row.path==='/api/presence').requests;
  assert.ok(actualApp?presenceRequests>0:presenceRequests===0,'real visible-page presence is observed and suppressed');
  assert.deepEqual(receipt.observationTelemetry,{disposition:'suppressed-locally',delivered:false,provesPresenceOrNotificationBehavior:false,
    routes:[{method:'POST',path:'/api/usage',requests:actualApp?12:0},{method:'POST',path:'/api/presence',requests:presenceRequests}]});
  assert.ok(requests.every(request => request.startsWith('GET ')), 'no provider calls or writes');
  assert.ok(requests.every(request => !request.includes('read=1')), 'unread state preserved');
  const pagesBefore = context.pages().length;
  mark('starting broker six-view observation');
  const attached = await withPrivateHeadlessBroker({ repo: process.cwd(), endpoint: 'http://127.0.0.1:' + debugPort, contextId: identity.contextId },
    async ({ context: privateContext, identity: attachedIdentity }) => {
      const result = await collectDeployedReply({ context: privateContext, repair, identity: attachedIdentity, readServicePid: () => 123 });
      return result;
    });
  assert.equal(attached.observations.length, 6, 'CDP preserves the exact authenticated private context');
  mark('finished broker six-view observation');
  assert.equal(await initial.evaluate(() => 1), 1, 'disconnect leaves the broker and its original pages alive');
  assert.equal(context.pages().length, pagesBefore, 'only the observation target is removed');
  }
  if(denial)for(const [method,target] of [[denial[0],denial[1].startsWith('http:')?denial[1]:origin+denial[1]]]){
    mark('starting refusal control '+method+' '+target);
    const deniedContext=await browser.newContext({serviceWorkers:'block'});
    if(closeCancelsClick){
      const newPage=deniedContext.newPage.bind(deniedContext);
      deniedContext.newPage=async()=>{
        const page=await newPage(),locator=page.locator.bind(page);
        // The real click dispatches the forbidden request, but its outstanding
        // browser work settles only when this observation target is closed.
        const wrap=target=>new Proxy(target,{get(target,key){
          if(key==='locator')return (...args)=>wrap(target.locator(...args));
          if(key==='click')return (...args)=>new Promise((_,reject)=>{
            page.once('close',()=>reject(Error('click cancelled by page close')));
            target.click(...args).catch(reject);
          });
          const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
        }});
        page.locator=(...args)=>wrap(locator(...args));return page;
      };
    }
    const deniedRequests=[];
    deniedContext.on('request',request=>{const url=new URL(request.url());deniedRequests.push({origin:url.origin,method:request.method(),path:url.pathname,query:url.search,navigation:request.isNavigationRequest()});if(request.method()===method&&request.url()===target)mark('forbidden request dispatched');});
    deniedContext.on('page',page=>{page.on('domcontentloaded',()=>mark('refused page DOM '+new URL(page.url()).pathname));page.on('close',()=>mark('collector closed refused page'));});
    await deniedContext.addCookies([{name:'private-fixture',value:'authorized',url:origin}]);
    await deniedContext.addInitScript(({method,target})=>document.addEventListener('click',()=>fetch(target,{method,body:'synthetic mutation attempt'}).catch(()=>{}),{capture:true,once:true}),{method,target});
    try{
      let cleanupDeadline;
      try{
        const collection=collectDeployedReply({context:deniedContext,repair,identity,readServicePid:()=>123});
        const observed=closeCancelsClick?Promise.race([collection,new Promise((_,reject)=>{cleanupDeadline=setTimeout(()=>reject(Error('cleanup blocked before page.close')),1000);})]):collection;
        await assert.rejects(observed,/non-read-only or cross-origin/,'only exact same-origin observation POSTs may be suppressed: '+method+' '+target);
      }finally{clearTimeout(cleanupDeadline);}
      assert.equal(deniedRequests.filter(row=>row.navigation&&row.path==='/').length,1,'first forbidden click stops before any reload or next viewport');
      assert.equal(deniedRequests.filter(row=>row.path==='/api/requirements'&&row.query.startsWith('?closed=1&dashboard=1&source=')).length,1,'refusal stops before final collector scope read (independent of dashboard reads)');
      assert.ok(deniedRequests.filter(row=>row.origin===origin&&row.method==='POST'&&row.path==='/api/usage'&&!row.query).length<=1,'refusal stops before the next copy action');
      assert.equal(deniedContext.pages().length,0,'the collector closes its refused observation page');
      mark('finished refusal control '+method+' '+target);
    }
    finally{mark('closing refused context');await deniedContext.close();mark('closed refused context');}
  }
  assert.ok(requests.every(request=>request.startsWith('GET ')),'real clicks, usage telemetry and forbidden controls never send writes to the service: '+JSON.stringify(requests.filter(request=>!request.startsWith('GET '))));
  assert.ok(requests.every(request=>!request.includes('read=1')),'negative controls also preserve unread state');
  if(!denial){
  serveWrongAsset = true;
  mark('starting changed-assets refusal');
  await assert.rejects(collectDeployedReply({ context, repair, identity, readServicePid: () => 123 }), /browser assets/);
  mark('finished changed-assets refusal');
  serveWrongAsset = false;
  runtime.source_sha256 = 'f'.repeat(64);
  mark('starting changed-runtime refusal');
  await assert.rejects(collectDeployedReply({ context, repair, identity, readServicePid: () => 123 }), /running service/);
  mark('finished changed-runtime refusal');
  }
});

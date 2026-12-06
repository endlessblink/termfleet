import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
const app=fileURLToPath(new URL('../app',import.meta.url));
const width=process.env.CHECK_WIDTH ? Number(process.env.CHECK_WIDTH) : 1380;
const origin='http://127.0.0.1:61922',bot={id:'fixture',name:'דוגמת שולחן עבודה',provider:'codex',state:'working',avatar:'',job:'בדיקה'};
const history=[{id:'m1',role:'bot',text:'כאן מופיעה שיחת דוגמה.',at:Date.now()-1000},{id:'m2',role:'operator',text:'להמשיך בדיקה מקומית.',at:Date.now()}];
async function fixture(b,desktop){
  const root=app,p=await b.newPage({viewport:{width:desktop?width:390,height:840},isMobile:!desktop,hasTouch:!desktop});
  const errors=[],writes=[];p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{localStorage.setItem('termcontrol-language','he');localStorage.setItem('termcontrol-fleet-tab','bots')});
  await p.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    const k=u.pathname;
    if(k==='/outer')return r.fulfill({contentType:'text/html',body:`<meta charset="utf-8"><style>body{margin:0;background:#141413;color:#f0eee6;font:14px system-ui}nav{display:flex;justify-content:space-between;align-items:center;height:40px;padding:0 15px;background:#191917;border-bottom:1px solid #2e2d29}nav button{border:1px solid #594337;background:#2a211d;color:#e8baaa;border-radius:7px;font-size:16px;width:32px;height:29px}</style><nav>TermFleet<button aria-label="New bot or agent">+</button></nav><iframe title="Agents" style="border:0;width:100%;height:calc(100vh - 43px);display:block" src="/#bot:fixture" onload="this.contentWindow.postMessage({termfleetDesktop:'single-create-entry'},location.origin)"></iframe>`});
    if(r.request().method()!=='GET'){writes.push(k);return r.fulfill({json:{ok:true}});}
    if(k==='/api/bots')return r.fulfill({json:{bots:[bot,{id:'other',name:'בוט נוסף',provider:'claude',state:'idle'}],groups:[],providers:[],models:{}}});
    if(k==='/api/bot')return r.fulfill({json:{bot,messages:history,tasks:[]}});
    if(k==='/api/panes'||k==='/api/work-terminals')return r.fulfill({json:{panes:[],groups:[],daemon:false}});
    if(k==='/api/waiting'||k==='/api/requirements')return r.fulfill({json:{items:[]}});
    if(k==='/api/session-events')return r.fulfill({contentType:'text/event-stream',body:': isolated\n\n'});
    if(k.startsWith('/api/'))return r.fulfill({json:{}});
    const file=k==='/'?'index.html':k.startsWith('/app/')?path.basename(k):null;
    if(file && !file.startsWith('.') && file!=='sw.js' && fs.existsSync(path.join(root,file))){
      const type=/\.(?:js|mjs)$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':undefined;
      return r.fulfill({path:path.join(root,file),...(type?{contentType:type}:{})});
    }
    return r.fulfill({status:404,body:''});
  });
  await p.goto(origin+(desktop?'/outer':'/#bot:fixture'));
  const surface=desktop?p.frameLocator('iframe'):p;
  await surface.getByText('כאן מופיעה שיחת דוגמה.',{exact:true}).first().waitFor({timeout:12000});
  const anchor=surface.locator('.bot-head-actions .head-more');
  if(desktop){
    await surface.locator('body[data-desktop-create]').waitFor({timeout:5000});
    assert.equal(await p.getByRole('button',{name:'New bot or agent'}).count(),1);
    assert.equal(await surface.locator('.bot-head-actions button:visible').count(),1,'the existing native handshake permits one shown overflow action');
    assert.ok(await anchor.isVisible());assert.equal(await surface.locator('.desktop-bot-state:visible').innerText(),'עובד עכשיו');
    assert.equal(await surface.locator('.bot-brain').isVisible(),false);
    assert.equal(await surface.locator('#fleet-side .fleet-tabs [role=tab]:visible').count(),3);
    assert.equal(await surface.locator('#fleet-side .fleet-tabs [role=tab][aria-label]:visible').count(),3);
    assert.equal(await surface.locator('#fleet-side .fleet-tools .fleet-more').isVisible(),false);
    const draft=surface.locator('.bot-composer textarea');await draft.fill('טיוטת בדיקה מבודדת');
    await anchor.focus();await p.keyboard.press('Enter');
    const menu=surface.locator('#bot-head-overflow');
    assert.equal(await menu.getByRole('menuitem').count(),3);
    assert.equal(await menu.locator('[role=menuitem]:focus').count(),1);
    await p.keyboard.press('ArrowDown');
    assert.match(await menu.locator('[role=menuitem]:focus').innerText(),/תמונת מצב/);
    await p.keyboard.press('Escape');assert.equal(await menu.count(),0);
    assert.equal(await anchor.evaluate(e=>e===e.ownerDocument.activeElement),true);
    assert.equal(await draft.inputValue(),'טיוטת בדיקה מבודדת');
    await surface.locator('header').click({position:{x:220,y:12}});

    await anchor.click();await menu.getByRole('menuitem',{name:/חיפוש/}).click();
    assert.ok(await surface.locator('#fleet-side .fleet-tools.searching').isVisible());
  }else{
    assert.equal(await surface.locator('.desktop-bot-state:visible').count(),0);
    if(!desktop)assert.equal(await surface.locator('.bot-head-actions .head-new').isVisible(),true);
  }
  assert.equal(writes.some(x=>/\/send|\/stop|\/delete/.test(x)),false);
  assert.deepEqual(errors,[]);
  await p.close();
}
test('desktop embed uses one secondary menu and preserves phone, keyboard and drafts', {timeout:45000}, async()=>{const b=await chromium.launch({headless:true,args:['--no-sandbox']});
try{await fixture(b,true);await fixture(b,false);}
finally{await b.close();}});

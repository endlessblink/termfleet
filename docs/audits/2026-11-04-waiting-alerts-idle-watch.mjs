// Bounded read-only observation. No browser, provider, consent or owner answer.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {loadLedger} from '/media/endlessblink/data/my-projects/ai-development/devops/termfleet/termcontrol/bridge/requirements.mjs';
const root='/media/endlessblink/data/my-projects/ai-development/devops/termfleet';
const paneId='terminal-6d8834be-b76c-4785-a61f-aeaeb3b0b17a-26a43a9e-9d99-4dd1-93cc-3ae6c91f8af7';
const output=root+'/docs/audits/2026-11-04-waiting-alerts-idle.json';
const {request}=createRequire(root+'/package.json')('@playwright/test');
const api=await request.newContext({baseURL:'http://127.0.0.1:7810'});
const samples=[];let idleStart=0;let outcome='idle-window-not-observed';
try{
 const sign=await api.get('/embed',{headers:{'sec-fetch-dest':'iframe'},maxRedirects:0});
 if(sign.status()!==302)throw Error('Local sign-in refused');
 const deadline=Date.now()+15*60000;
 while(Date.now()<deadline){
  const r=await api.get('/api/panes');if(r.status()!==200)throw Error('Pane inventory HTTP '+r.status());
  const p=(await r.json()).panes.find(p=>p.id===paneId);
  const items=[...loadLedger().items.values()].filter(i=>i.source==='bot:cb1a5cf9f0ab'&&!i.locked&&!['done','ready','answered','context','dropped'].includes(i.status)&&i.assigned?.at(-1)?.pane===paneId).map(i=>({id:i.id,status:i.status}));
  const eligible=!!p&&['idle','waiting'].includes(p.turn)&&p.pendingTools!==true&&items.length>0&&items.every(i=>i.status==='waiting');
  if(!eligible)idleStart=0;else if(!idleStart)idleStart=Date.now();
  samples.push({at:new Date().toISOString(),turn:p?.turn,pendingTools:p?.pendingTools,producing:p?.producing,eligible,items});
  if(idleStart&&Date.now()-idleStart>=180000){outcome='natural-idle-window-observed';break;}
  await new Promise(r=>setTimeout(r,10000));
 }
 const events=fs.readFileSync('/home/endlessblink/.config/termcontrol/bots/cb1a5cf9f0ab/chat.jsonl','utf8').split('\n').flatMap(s=>{try{const r=JSON.parse(s);return r.role==='event'&&r.at>=idleStart&&idleStart&&/has been working for/.test(r.text||'')&&/popup|consent|browser/i.test(r.text||'')?[{id:r.id,at:r.at}]:[];}catch{return[];}});
 fs.writeFileSync(output,JSON.stringify({at:new Date().toISOString(),outcome,idleStart,elapsedAlertEvents:events,samples,method:'Authenticated loopback API and canonical waiting ledger; read-only metadata. No browser or consent request.'},null,2)+'\n');
}catch(e){fs.writeFileSync(output,JSON.stringify({at:new Date().toISOString(),error:e.message,samples},null,2)+'\n');}
finally{await api.dispose();}
spawnSync(process.execPath,[root+'/scripts/termfleet-team.mjs','send','c91f8af7','--observe','Read the completed bounded idle-alert observation in docs/audits/2026-11-04-waiting-alerts-idle.json. Reconcile only alert correction proof and save owned evidence; no consent, browser, approval question or new trial.'],{stdio:'inherit'});

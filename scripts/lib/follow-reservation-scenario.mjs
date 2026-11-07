// Runs INSIDE the private sandbox from the installed release (see follow-reservation-recipe.mjs). Prints one JSON observation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {privateHomeMounted} from './private-process-boundary.mjs';
import {Bots} from '../../termcontrol/bridge/bots.mjs';
import {checkBotEvents} from '../../termcontrol/bridge/bot-events.mjs';

const [root,taskId]=process.argv.slice(2);
assert.ok(privateHomeMounted(path.join(root,'home')),'Reservation observation needs the physical private boundary');
assert.match(taskId,/^S2\.\d+$/);
const dir=path.join(root,'bots');fs.mkdirSync(dir);
const bots=new Bots({dir,run:async()=>({text:'ok'}),fill:()=>null,checks:{home:path.join(root,'home')}});
const {bot}=bots.create({name:'Quill',cwd:path.join(root,'home')});
const file=path.join(bots.folder(bot.id),'helpers.json');
const woke=[];bots.wake=(id,text)=>{woke.push(text);return {ok:true};};
const old=Date.now()-10*60_000,now=Date.now();
const reserved=(pane,delivery,at)=>({paneId:pane,task:`task ${pane}`,followed:true,at,reserved:{delivery,at,sessionId:`s-${pane}`,provider:'claude'}});
const sweep=(panes)=>checkBotEvents({bots,seen:new Map(),now:Date.now(),panes,readAsk:async()=>null,answer:async()=>({})});
// 1+2: a fresh reservation on an idle agent is inert: no finished row, no wake.
fs.writeFileSync(file,JSON.stringify([reserved('terminal-fresh','D-00000001',now)]));
await sweep([{id:'terminal-fresh',provider:'claude',sessionId:'s-terminal-fresh',turn:'idle'}]);
assert.equal(bots.messages(bot.id).filter(m=>m.pane==='terminal-fresh'&&m.system).length,0); // 1: no false finished row
assert.equal(woke.length,0); // 2: no wake
// 3: a stale reservation whose message the receiver record does not hold ends as not delivered.
fs.writeFileSync(file,JSON.stringify([reserved('terminal-never',  'D-00000002',old),reserved('terminal-sent','D-00000003',old)]));
bots.settleReservations(bot.id,{delivered:(h)=>h.reserved.delivery==='D-00000003'});
const rows=JSON.parse(fs.readFileSync(file,'utf8'));
assert.equal(rows.find(r=>r.paneId==='terminal-never').endedReason,'not-delivered'); // 3
assert.equal(rows.find(r=>r.paneId==='terminal-sent').reserved,undefined); // 4: the one the receiver holds becomes a normal follow
const panes=[{id:'terminal-never',provider:'claude',sessionId:'s-terminal-never',turn:'idle'},{id:'terminal-sent',provider:'claude',sessionId:'s-terminal-sent',turn:'idle'}];
await sweep(panes);await sweep(panes);
const finished=bots.messages(bot.id).filter(m=>m.system==='finished');
assert.deepEqual([finished.length,finished[0]?.pane,woke.length],[1,'terminal-sent',1]); // 5: exactly one finished row and one wake, only for the delivered one
process.stdout.write(JSON.stringify({recipe:'termfleet-follow-reservation-v1',taskId,checks:5,projectionSha256:createHash('sha256').update(JSON.stringify(finished.map(m=>m.pane))).digest('hex')}));

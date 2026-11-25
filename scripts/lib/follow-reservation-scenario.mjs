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
const now=Date.now(),record=(pane)=>path.join(root,`record-${pane}.jsonl`);
bots.receiverRecords={transcriptPath:(pane)=>fs.existsSync(record(pane.id))?record(pane.id):null,fresh:()=>null};
const send=(pane,delivery)=>{assert.equal(bots.noteDelivery(bot.id,{state:'asked',delivery,pane,provider:'claude',sessionId:`s-${pane}`,kind:'ask',owes:true,task:`task ${pane}`}).ok,true);
  return {paneId:pane,provider:'claude',task:`task ${pane}`,followed:true,at:now,sentAs:delivery};};
const sweep=(panes)=>checkBotEvents({bots,seen:new Map(),now:Date.now(),panes,readAsk:async()=>null,answer:async()=>({})});
const pane=(id)=>({id,provider:'claude',sessionId:`s-${id}`,turn:'idle'}),state=(delivery)=>bots.deliveries.get(bot.id,delivery).state;
// 1+2: a follow whose message is not proven received is inert on an idle agent: no finished row, no wake.
fs.writeFileSync(file,JSON.stringify([send('terminal-never','D-00000002'),send('terminal-sent','D-00000003')]));
await sweep([pane('terminal-never'),pane('terminal-sent')]);
assert.equal(bots.messages(bot.id).filter(m=>m.system).length,0); // 1: no false finished row
assert.equal(woke.length,0); // 2: no wake
// 3+4: the one the receiver's own record holds is received; the one typed into a terminal that closed is lost.
fs.writeFileSync(record('terminal-sent'),JSON.stringify({type:'user',sessionId:'s-terminal-sent',timestamp:new Date(Date.now()).toISOString(),message:{role:'user',content:'do it [delivery D-00000003]'}})+'\n');
bots.noteDelivery(bot.id,{state:'typed',delivery:'D-00000002',told:true});
await sweep([pane('terminal-sent')]);await sweep([pane('terminal-sent')]);
assert.equal(state('D-00000002'),'lost'); // 3
assert.equal(state('D-00000003'),'received'); // 4
const finished=bots.messages(bot.id).filter(m=>m.system==='finished');
assert.deepEqual([finished.length,finished[0]?.pane,woke.length],[1,'terminal-sent',1]); // 5: exactly one finished row and one wake, only for the delivered one
process.stdout.write(JSON.stringify({recipe:'termfleet-follow-reservation-v1',taskId,checks:5,projectionSha256:createHash('sha256').update(JSON.stringify(finished.map(m=>m.pane))).digest('hex')}));

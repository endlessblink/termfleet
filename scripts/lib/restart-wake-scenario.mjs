// Runs INSIDE the private sandbox from the installed release (see restart-wake-recipe.mjs). Prints one JSON observation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {privateHomeMounted} from './private-process-boundary.mjs';
import {Bots} from '../../termcontrol/bridge/bots.mjs';
import {checkBotEvents} from '../../termcontrol/bridge/bot-events.mjs';

const [root,taskId]=process.argv.slice(2);
assert.ok(privateHomeMounted(path.join(root,'home')),'Restart observation needs the physical private boundary');
assert.match(taskId,/^S2\.\d+$/);
const dir=path.join(root,'bots');fs.mkdirSync(dir);
const bots=new Bots({dir,run:async()=>({text:'ok'}),fill:()=>null,checks:{home:path.join(root,'home')}});
const {bot}=bots.create({name:'Quill',cwd:path.join(root,'home')});
fs.writeFileSync(path.join(bots.folder(bot.id),'helpers.json'),JSON.stringify([{paneId:'terminal-n',task:'paper bot fix',followed:true,at:Date.now()}]));
const woke=[];const wake=(id,text)=>{woke.push(text);return {ok:true};};
const sweep=(turn)=>checkBotEvents({bots,seen:new Map(),now:Date.now(),panes:[{id:'terminal-n',turn}],readAsk:async()=>null,answer:async()=>({})});
bots.wake=()=>{throw new Error('bridge killed before the wake');};
await sweep('working');
await sweep('idle').catch(()=>{});
assert.ok(bots.messages(bot.id).some(m=>m.role==='event'&&m.system==='finished'&&m.pane==='terminal-n')); // 1: the finished row was saved before the kill
assert.equal(woke.length,0); // 2: the kill happened before any wake
bots.wake=wake;
await sweep('idle'); // restart: a fresh sweep with no memory of the earlier look
assert.equal(woke.length,1); // 3: the wake arrives after restart
assert.match(woke[0],/has finished its turn, and the follow has now ended/); // 4: it is the finished-and-ended wake for the followed agent
await sweep('idle');assert.equal(woke.length,1); // 5: and only once
process.stdout.write(JSON.stringify({recipe:'termfleet-restart-wake-v1',taskId,checks:5,projectionSha256:createHash('sha256').update(JSON.stringify(woke)).digest('hex')}));

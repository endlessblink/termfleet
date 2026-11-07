// Runs INSIDE the private sandbox from the installed release (see busy-bot-evidence-recipe.mjs). Prints one JSON observation.
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {privateHomeMounted} from './private-process-boundary.mjs';
import {createEventLog} from '../../termcontrol/bridge/events-db.mjs';
import {createCompletionObservation} from '../../termcontrol/bridge/completion-observation.mjs';

const [root,taskId]=process.argv.slice(2);
assert.ok(privateHomeMounted(path.join(root,'home')),'Evidence observation needs the physical private boundary');
assert.match(taskId,/^S2\.\d+$/);
const botId='abcdef123456';
const ownerAt=Date.now()-60_000;
const identity={botId,paneId:'p1',incarnation:'i',provider:'codex',sessionId:'s',turnId:'t1',kind:'completion'};
const states=[];
function observe(rows){
  const log=createEventLog({file:':memory:'});
  rows.forEach((r,i)=>log.recordActionEvidence({bot_id:botId,terminal_id:'pane-a',session_id:'session-a',source_id:`r${i}`,...r}));
  const bot={id:botId,generationId:'g1',helperEnrollments:{k:{source:'src',cursor:5,activeTurn:null,lastResult:{turnId:'t1',blocked:false}}}};
  const bots={read:()=>bot,folder:()=>path.join(root,'home'),strictTaskChat:()=>[{id:'o1',role:'operator',text:'go',at:ownerAt}],actionEvidence:log};
  const observation=createCompletionObservation({bots,automatic:{status:()=>({paused:false}),draining:false}})(botId,{identity,enrollmentKey:'k',state:'observed'});
  log.close();
  const kinds=Object.fromEntries(Object.entries(observation.executionBlockers).map(([k,v])=>[k,v.state]));states.push(kinds);return kinds;
}
const tools=Array.from({length:100},(_,i)=>({action_id:`a${i}`,kind:'tool',state:'succeeded',result_code:'tool_returned_success'}));
assert.deepEqual(observe(tools),{questions:'clear',denials:'clear',deliveries:'clear'}); // 1: 100 busy tool rows no longer make coverage unknown
assert.equal(observe([...tools,{action_id:'x1',kind:'tool',state:'failed',result_code:'tool_permission_declined'}]).denials,'blocked'); // 2: a refusal among busy rows is found
assert.equal(observe([...tools,{action_id:'D-00000001',kind:'delivery',state:'queued'}]).deliveries,'blocked'); // 3: a waiting delivery among busy rows is found
assert.equal(observe([...tools,{action_id:'D-00000002',kind:'delivery',state:'queued'},{action_id:'D-00000002',kind:'delivery',state:'received'}]).deliveries,'clear'); // 4: a received delivery clears
const deliveries=Array.from({length:100},(_,i)=>({action_id:`D-${String(i).padStart(8,'0')}`,kind:'delivery',state:'received'}));
assert.equal(observe(deliveries).deliveries,'unknown'); // 5: a truncated narrow answer is still unknown, never guessed clear
process.stdout.write(JSON.stringify({recipe:'termfleet-busy-bot-evidence-v1',taskId,checks:5,projectionSha256:createHash('sha256').update(JSON.stringify(states)).digest('hex')}));

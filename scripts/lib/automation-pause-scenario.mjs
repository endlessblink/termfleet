// Runs INSIDE the private sandbox from the installed release (see automation-pause-recipe.mjs). Prints one JSON observation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {privateHomeMounted} from './private-process-boundary.mjs';
import {createAutomaticActionBarrier} from '../../termcontrol/bridge/automation-pause.mjs';

const [root,taskId]=process.argv.slice(2);
assert.ok(privateHomeMounted(path.join(root,'home')),'Automation observation needs the physical private boundary');
assert.match(taskId,/^S2\.\d+$/);
const dir=path.join(root,'operations');fs.mkdirSync(dir);
const seed=(id,label,extra={})=>fs.writeFileSync(path.join(dir,`${id}.pending.json`),JSON.stringify({version:1,id,label,reference:null,at:1,...extra}));
seed('sweep-a','bot-events');seed('sweep-b','held-delivery');seed('sweep-c','some-future-sweep',{scheduled:true});
seed('delivery-1','automatic delivery',{kind:'delivery',state:'uncertain',receipt:null,reference:{kind:'held',source_id:'row-1',pane_id:'pane-1'}});
const barrier=createAutomaticActionBarrier({operationsDir:dir});
assert.equal(barrier.paused,false); // 1: interrupted sweeps from before the restart do not pause other automation
assert.deepEqual(fs.readdirSync(dir).sort(),['delivery-1.pending.json']); // 2: only the unsettled delivery record remains
assert.equal(barrier.status().retained.length,1);assert.equal(barrier.status().retained[0].delivery,true); // 3: the interrupted delivery is retained, never replayed
assert.equal(await barrier.run(()=>'ran',{label:'unrelated'}),'ran'); // 4: unrelated automatic work runs
const seen=path.join(root,'marks');fs.mkdirSync(seen);
const live=createAutomaticActionBarrier({operationsDir:seen});let release;const hold=new Promise(r=>{release=r;});
const running=live.run(()=>hold,{label:'a-sweep',scheduled:true});
assert.equal(JSON.parse(fs.readFileSync(path.join(seen,fs.readdirSync(seen)[0]),'utf8')).scheduled,true); // 5: a scheduled tick marks itself so the next start forgets it
release();await running;
// 16 Nov: a check that fails while the bridge RUNS (not one left over from before a restart) is settled when it finishes.
const liveDir=path.join(root,'live');fs.mkdirSync(liveDir);const running2=createAutomaticActionBarrier({operationsDir:liveDir});let tick;
running2.schedule(()=>{throw new Error('x');},{label:'usage-alerts',ms:1,set:fn=>(tick=fn,{}),clear(){},onError(){}});tick();
assert.equal(running2.paused,false);assert.equal(await running2.run(()=>'ran',{label:'unrelated'}),'ran');assert.deepEqual(fs.readdirSync(liveDir),[]); // 6: one failed live tick pauses nothing and leaves nothing behind
process.stdout.write(JSON.stringify({recipe:'termfleet-automation-pause-v1',taskId,checks:6,projectionSha256:createHash('sha256').update(JSON.stringify(barrier.status().retained)).digest('hex')}));

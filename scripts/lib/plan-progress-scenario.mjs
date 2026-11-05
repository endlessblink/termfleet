import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {privateHomeMounted} from './private-process-boundary.mjs';
import {PLAN_PROGRESS_RECIPE,PLAN_PROGRESS_SCOPE,planProofDigest} from './plan-progress-recipe.mjs';
import {openStore} from '../../termcontrol/bridge/task-store.mjs';
import {taskList} from '../../termcontrol/bridge/task-door.mjs';

const [root,taskId]=process.argv.slice(2);
assert.ok(privateHomeMounted(path.join(root,'home')),'Planning observation needs the physical private boundary');
assert.match(taskId,/^S2\.\d+$/);
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const file=path.join(root,'tasks.md'),master=path.join(root,'master.md'),carried=path.join(root,'carried.json'),database=path.join(root,'plan.db');
fs.writeFileSync(file,`# Tasks\n## Slice 2\n- [x] ${taskId} ${PLAN_PROGRESS_SCOPE}\n- [ ] PROBE.1 Unrelated source stays unchanged\n`);fs.writeFileSync(carried,'[]');
const env={...process.env,PLAN_DOOR_FILE:file,PLAN_DOOR_MASTER:master,PLAN_DOOR_CARRIED:carried,PLAN_DOOR_DB:database};
const run=(...args)=>spawnSync(process.execPath,[path.join(repo,'scripts/plan-door.mjs'),...args],{env,encoding:'utf8',timeout:10000});
const good=(...args)=>{const result=run(...args);assert.equal(result.status,0,result.stderr);};
const read=()=>{const db=openStore(database);try{return taskList(db);}finally{db.close();}};
good('import');good('policy',taskId,PLAN_PROGRESS_RECIPE);
const before=read(),scopeBefore=before.find(row=>row.id===taskId).scopeRevision;
const note='Checked [scope] <b>literally</b> | - [x] PROBE.9 <!-- termfleet-plan-progress-raw:fake -->';
good('note',taskId,note);good('status',taskId,'working');good('check');
let task=read().find(row=>row.id===taskId);
assert.deepEqual(task.notes,[note]); // 1: real persisted operation + reopen
assert.equal(task.scopeRevision,scopeBefore); // 2: progress did not edit scope
assert.equal(task.state,'Working');assert.equal(task.legacyChecked,true); // 3: history isn't progress
assert.equal(task.policyRevision,1); // 4: note did not lower policy
assert.equal(read().find(row=>row.id==='PROBE.1').raw,before.find(row=>row.id==='PROBE.1').raw); // 5: isolation
const detailed=fs.readFileSync(file,'utf8'),overview=fs.readFileSync(master,'utf8');
assert.ok(detailed.includes('Progress:')&&overview.includes('Progress:')&&!detailed.includes('<b>literally</b>')); // 6: installed generated views
assert.notEqual(run('status',taskId,'done').status,0);assert.equal(read().find(row=>row.id===taskId).done,false); // 7: no proof-free Done
good('import');good('check');task=read().find(row=>row.id===taskId);
assert.equal(task.raw,before.find(row=>row.id===taskId).raw);assert.equal(task.scopeRevision,scopeBefore);assert.deepEqual(task.notes,[note]); // 8: safe exact round-trip
process.stdout.write(JSON.stringify({recipe:PLAN_PROGRESS_RECIPE,taskId,checks:8,projectionSha256:planProofDigest(detailed+'\0'+overview)}));

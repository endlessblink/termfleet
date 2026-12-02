import {defaultDaemonSocket,requestDaemon} from '../../../scripts/termfleetctl.mjs';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const phase=process.argv[2];assert(['before','after'].includes(phase));
const status=await requestDaemon({type:'status'},defaultDaemonSocket());
const sessions=await requestDaemon({type:'listSessions'},defaultDaemonSocket());
assert(status.ok&&sessions.ok);
const proof={at:new Date().toISOString(),pid:status.value.pid,buildId:status.value.buildId,
 sessions:sessions.value.sessions.filter(x=>x.lastExit==null).map(x=>({id:x.id,pid:x.pid,runtimeRunId:x.runtimeRunId})).sort((a,b)=>a.id.localeCompare(b.id))};
await fs.writeFile(new URL(`keeper-${phase}.json`,import.meta.url),JSON.stringify(proof,null,2));
if(phase==='after'){
 const before=JSON.parse(await fs.readFile(new URL('keeper-before.json',import.meta.url),'utf8'));
 assert.equal(proof.pid,before.pid,'Keeper must not restart');assert.equal(proof.buildId,before.buildId);
 for(const session of before.sessions)assert.deepEqual(proof.sessions.find(x=>x.id===session.id),session,'Existing terminal session must survive unchanged');
}
console.log(`Keeper ${phase}: PID ${proof.pid}, ${proof.sessions.length} live sessions${phase==='after'?', all pre-ship sessions unchanged':''}.`);

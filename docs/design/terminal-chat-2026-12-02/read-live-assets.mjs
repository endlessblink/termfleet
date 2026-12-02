import {request} from 'playwright';
import fs from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const context=await request.newContext({baseURL:'http://127.0.0.1:7810'});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try{
 assert.equal((await context.get('/embed',{maxRedirects:0})).status(),302);
 const response=await context.get(`/api/action-evidence?bot_id=99d8f8a371b9&request_id=chat-layout-audit-${randomUUID()}`);
 assert.equal(response.status(),200);
 const payload=await response.json();
 assert.deepEqual(payload.events,[],'Nonmatching scope must return no private events');
 const runtime=payload.runtime;
 const admission=runtime.maintenance_admission;
 const fields=['sealed','pending_handlers','registered_callbacks_active','bot_replies','bot_sides'];
 const proof={at:new Date().toISOString(),scope:'Read-only loopback session; no credential files or conversation messages read',pid:runtime.pid,admission:Object.fromEntries(fields.map(k=>[k,admission?.[k]??null])),assets:[]};
 for(const path of ['/app/terminal-rows.css','/app/terminal-chat.css']){
  const result=await context.get(path);const body=await result.body();
  proof.assets.push({path,status:result.status(),sha256:sha(body)});
 }
 await fs.writeFile(new URL('live-assets-proof.json',import.meta.url),JSON.stringify(proof,null,2));
 console.log(JSON.stringify(proof,null,2));
}finally{await context.dispose()}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {recoverCoordinationFinal} from '../bridge/coordination-report-recovery.mjs';
import {PATHS} from '../bridge/paths.mjs';

const sessionId='01a180e3-b7d4-7240-b581-fd009768512e',turnId='01a18d26-c85f-77f0-aa86-26a71d83b9d1';
const since=Date.parse('2026-10-30T14:11:26Z'),until=Date.parse('2026-10-30T14:11:48Z');
const record=(seconds,type,payload)=>({timestamp:`2026-10-30T14:11:${seconds}.000Z`,type,payload});
const start=record('31','event_msg',{type:'task_started',turn_id:turnId});
const final=record('42','response_item',{type:'message',role:'assistant',phase:'final_answer',content:[{type:'output_text',text:'לפי דיווח הסוכן, השמירה הותקנה; התהליך החי לא אומת.'}]});
const empty=record('46','response_item',{type:'message',role:'assistant',phase:'final_answer',content:[{type:'output_text',text:''}]});
const complete=record('47','event_msg',{type:'task_complete',turn_id:turnId,last_agent_message:null});
function fixture(t,rows,{newline=true,prefix=''}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-report-recovery-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'rollout.jsonl');fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:sessionId}})+'\n'+prefix+rows.map(row=>typeof row==='string'?row:JSON.stringify(row)).join('\n')+(newline?'\n':''));
 return {file,options:{fileForSession:({sessionId:id})=>id===sessionId?file:null}};
}
test('recovers one exact final from one completed turn without treating a trailing empty Stop result as its answer',t=>{
 const {options}=fixture(t,[start,final,empty,complete]);const result=recoverCoordinationFinal({sessionId,since,until},options);
 assert.equal(result.text,final.payload.content[0].text);assert.equal(result.source.turnId,turnId);assert.equal(result.since,since);assert.match(result.source.digest,/^[a-f0-9]{64}$/);
});
for(const [name,rows] of [
 ['missing start',[final,complete]],['missing completion',[start,final]],['wrong turn',[start,final,{...complete,payload:{...complete.payload,turn_id:sessionId}}]],
 ['ambiguous finals',[start,final,{...final,timestamp:'2026-10-30T14:11:43Z'},complete]],
 ['second turn',[start,final,complete,{...start,timestamp:'2026-10-30T14:11:47.500Z'}]],
 ['malformed record',[start,'{bad',final,complete]],['analysis only',[start,{...final,payload:{...final.payload,phase:'analysis'}},complete]],
 ['oversized final',[start,{...final,payload:{...final.payload,content:[{type:'output_text',text:'x'.repeat(32769)}]}},complete]],
 ['final after completion',[start,complete,{...final,timestamp:'2026-10-30T14:11:47.500Z'}]],
 ['contradicting completion',[start,final,{...complete,payload:{...complete.payload,last_agent_message:'Different result'}}]],
 ['invalid completion text',[start,final,{...complete,payload:{...complete.payload,last_agent_message:{text:'Different result'}}}]],
])test(`refuses ${name}`,t=>{const {options}=fixture(t,rows);assert.throws(()=>recoverCoordinationFinal({sessionId,since,until},options));});
test('accepts an exact non-null completion message and refuses a mismatched source session',t=>{
 const {file,options}=fixture(t,[start,final,{...complete,payload:{...complete.payload,last_agent_message:final.payload.content[0].text}}]);
 assert.equal(recoverCoordinationFinal({sessionId,since,until},options).text,final.payload.content[0].text);
 const bytes=fs.readFileSync(file,'utf8');fs.writeFileSync(file,bytes.replace(sessionId,turnId));
 assert.throws(()=>recoverCoordinationFinal({sessionId,since,until},options));
});
test('refuses incomplete file, unavailable session, invalid window and symlink',t=>{
 const {file,options}=fixture(t,[start,final,complete],{newline:false});assert.throws(()=>recoverCoordinationFinal({sessionId,since,until},options));
 assert.throws(()=>recoverCoordinationFinal({sessionId:'other',since,until},options));assert.throws(()=>recoverCoordinationFinal({sessionId,since,until:since-1},options));
 const link=file+'.link';fs.symlinkSync(file,link);assert.throws(()=>recoverCoordinationFinal({sessionId,since,until},{fileForSession:()=>link}));
});
test('bounded tail never reconstructs a start that fell outside its read window',t=>{
 const {options}=fixture(t,[start,' '.repeat(1024*1024),final,complete]);assert.throws(()=>recoverCoordinationFinal({sessionId,since,until},options));
});
test('strict source resolution refuses duplicate filenames instead of choosing the last session copy',async t=>{
 const {file}=fixture(t,[start,final,complete]),dir=path.dirname(file),old=PATHS.codexSessions;
 t.after(()=>{PATHS.codexSessions=old;});PATHS.codexSessions=dir;
 const named=path.join(dir,`rollout-a-${sessionId}.jsonl`);fs.renameSync(file,named);
 const adapter=await import('../bridge/adapters/codex.mjs?strict-recovery-test');
 assert.equal(adapter.transcriptPath({sessionId},{unique:true}),named);
 fs.copyFileSync(named,path.join(dir,`rollout-b-${sessionId}.jsonl`));
 assert.equal(adapter.transcriptPath({sessionId},{unique:true}),null);
});

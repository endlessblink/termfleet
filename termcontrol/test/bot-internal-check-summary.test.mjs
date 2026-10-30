import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
function fixture(t) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-internal-summary-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const id='aaaaaaaaaaaa',folder=path.join(root,id);fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify({id,generationId:'generation',name:'Fixture',provider:'codex',active:'codex',cwd:root,sessions:{}}));
 const bots=new Bots({dir:root,fill:()=>29});bots.requirementsDir=path.join(root,'requirements');bots.preflight=()=>({ok:true});
 bots.append(id,{role:'operator',text:'Existing authorized work'});
 return {bots,id};
}
for(const typed of [false,true])test(`internal preturn failure is separate from bot failure (${typed?'typed':'historical'})`,t=>{
 const {bots,id}=fixture(t);
 bots.append(id,{role:'error',text:typed?'Internal preflight refused':'Coordination stopped before execution: this conversation is not ready.',...(typed?{coordinationFailure:{guardCodes:['context-full'],pendingQuestionIds:[]}}:{})});
 const result=bots.summary(id);assert.equal(result.state,'idle');assert.notEqual(result.health.level,'bad');assert.ok(result.internalCheckFailure);
});
test('current genuine provider failure remains a bot failure',t=>{
 const {bots,id}=fixture(t);bots.append(id,{role:'error',text:'Provider sign-in expired'});
 assert.equal(bots.summary(id).state,'failed');assert.equal(bots.summary(id).health.level,'bad');
});
test('internal failure preserves a genuine question outside shortened chat and uses current guard codes',t=>{
 const {bots,id}=fixture(t);
 bots.append(id,{id:'question-outside-window',role:'bot',text:'Choose the authorized destination',question:{text:'Choose the authorized destination',options:[{label:'A'},{label:'B'}]}});
 bots.append(id,{role:'error',text:'Coordination stopped before execution: this conversation is not ready.'});
 const full=bots.messages.bind(bots);bots.messages=(key)=>full(key).filter(row=>row.id!=='question-outside-window');
 const result=bots.summary(id);assert.equal(result.state,'needs-you');
 assert.ok(result.pendingQuestions.some(q=>q.id==='question-outside-window'));
 assert.ok(result.internalCheckFailure.guardCodes.includes('pending-question'));
 assert.deepEqual(result.internalCheckFailure.pendingQuestionIds,['question-outside-window']);
});

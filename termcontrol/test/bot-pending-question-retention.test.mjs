import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';

function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pending-retention-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const bots=new Bots({dir,run:async()=>{throw Error('No provider');},fill:()=>null,checks:{home:os.homedir()}});
 const {bot}=bots.create({name:'Question retention'});
 return {bots,id:bot.id,write:rows=>fs.writeFileSync(path.join(bots.folder(bot.id),'chat.jsonl'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n')};
}
const question=id=>({id,role:'bot',at:1,text:'',question:{text:'Approve this exact artifact?',options:['Yes','No']}});
const tail=()=>Array.from({length:305},(_,i)=>({id:`tail-${i}`,role:'note',at:i+10,text:'Later activity'}));

test('original strict pending cards survive window trimming and presentation suppression without writes',t=>{
 const f=fixture(t),original={...question('old-pending'),withdrawn:true,duplicate:true,repeated:true};
 f.write([original,...tail()]);
 const file=path.join(f.bots.folder(f.id),'chat.jsonl'),before=fs.readFileSync(file,'utf8');
 const row=f.bots.view(f.id).messages.find(m=>m.id===original.id);
 assert.ok(row,'the exact original pending card is retained');
 assert.deepEqual(row.question,original.question);
 assert.ok(!row.withdrawn&&!row.duplicate&&!row.repeated&&!row.questionResolution);
 assert.equal(fs.readFileSync(file,'utf8'),before);
});

test('a genuine later answer is never resurrected and duplicate IDs cannot gain pending authority',t=>{
 const f=fixture(t),q=question('answered');
 f.write([q,{id:'answer',role:'operator',at:2,text:'Yes',answerTo:q.id},...tail()]);
 assert.equal(f.bots.view(f.id).messages.some(m=>m.id===q.id),false);
 const duplicate={...question('ambiguous'),withdrawn:true,repeated:true};
 f.write([duplicate,{...duplicate,at:2},...tail()]);
 assert.equal(f.bots.view(f.id).messages.some(m=>m.id==='ambiguous'),false);
 const other=f.bots.create({name:'Other bot'}).bot;
 assert.equal(f.bots.view(other.id).messages.some(m=>m.id===q.id),false);
});

test('routed answer-shaped messages do not hide the strict original pending card',t=>{
 const f=fixture(t),q=question('routed-is-not-an-answer');
 f.write([q,{id:'routed',role:'operator',at:2,text:'Yes',answerTo:q.id,from:'another-bot'},...tail()]);
 const row=f.bots.view(f.id).messages.find(m=>m.id===q.id);
 assert.ok(row); assert.equal(row.questionResolution,undefined);
});

test('adjacent exact option cannot hide a strict pending original card or invent an answer',t=>{
 const f=fixture(t),q=question('legacy');
 f.write([q,{id:'legacy-answer',role:'operator',at:2,text:'Yes'}]);
 assert.equal(f.bots.view(f.id).messages.find(m=>m.id===q.id).questionResolution,undefined);
 f.write([q,{id:'legacy-answer',role:'operator',at:2,text:'Yes'},...tail()]);
 const card=f.bots.view(f.id).messages.find(m=>m.id===q.id);
 assert.ok(card,'strict pending original survives beyond the returned window');
 assert.equal(card.questionResolution,undefined);
 assert.deepEqual(card.question,q.question);
});

test('explicit dismissal remains closed despite a later unrelated exact option',t=>{
 const f=fixture(t),q=question('dismissed');
 f.write([q,{id:'dismissal',role:'question-resolution',questionId:q.id,resolution:'dismissed'},
  {id:'unrelated',role:'operator',at:3,text:'Yes'},...tail()]);
 const before=fs.readFileSync(path.join(f.bots.folder(f.id),'chat.jsonl'));
 assert.equal(f.bots.view(f.id).messages.some(m=>m.id===q.id),false);
 assert.deepEqual(fs.readFileSync(path.join(f.bots.folder(f.id),'chat.jsonl')),before);
});

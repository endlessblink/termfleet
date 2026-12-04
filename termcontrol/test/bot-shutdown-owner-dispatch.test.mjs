import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
test('a fresh owner request queued during shutdown stays admitted and executes once', async t=>{
 const root=fs.mkdtempSync('/tmp/tf-shutdown-dispatch-'); t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const home=path.join(root,'home'), socket=path.join(root,'daemon.sock'), bin=path.join(root,'fake-codex');
 fs.mkdirSync(path.join(home,'.codex'),{recursive:true});fs.writeFileSync(path.join(home,'.codex','auth.json'),'{}');
 fs.writeFileSync(socket,'');fs.writeFileSync(bin,'#!/bin/sh\nexit 91\n',{mode:0o700});
 const observations=[];let bots;
 bots=new Bots({dir:path.join(root,'bots'),checks:{home,socket},bins:{codex:bin},fill:()=>null,notify:()=>{},contextTokens:()=>0,
   run:async(b,text)=>{observations.push({text,claim:bots.read(b.id).ownerTaskReturn});return {text:'The private fixture was verified.'}}});
 bots.ownerWordsBase=path.join(root,'owner-words');bots.codexHome=home;bots.requirementsDir=path.join(root,'requirements');
 const {bot}=bots.create({name:'Private shutdown continuity',cwd:root,provider:'codex',fallback:'none'});
 const seeded=bots.read(bot.id);seeded.sessions.codex='private-shutdown-parent';bots.write(seeded);
 bots.closing=true;
 const sent=bots.send(bot.id,'Inspect the separate private fixture and verify the output.',{owner:true,sendId:'private-shutdown-dispatch'});
 assert.equal(sent.ok,true);
 const queued=bots.queues.entries(bot.id).find(row=>row.of===sent.message.id);
 assert.ok(queued?.ownerAdmission,'queued owner work retains admissible origin before restart');
 assert.equal(observations.length,0);
 bots.closing=false; await bots.kick(bot.id);
 for(let i=0;i<100&&bots.running.has(bot.id);i++)await new Promise(r=>setTimeout(r,4));
 assert.equal(observations.length,1);
 assert.equal(observations[0].claim.messageId,sent.message.id);
 const replies=bots.messages(bot.id).filter(x=>x.role==='bot'&&x.text==='The private fixture was verified.');
 assert.equal(replies.length,1);
});

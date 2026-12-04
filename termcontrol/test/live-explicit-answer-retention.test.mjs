import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
const {Bots}=await import(process.env.TF_BOT_IMPL||new URL('../bridge/bots.mjs',import.meta.url))
function setup(t){
 const root=fs.mkdtempSync('/tmp/tf-live-reply-fixture-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 let side=0,drain=0
 const options={dir:path.join(root,'bots'),notify:()=>{},run:async()=>assert.fail('fixture never executes'),side:()=>assert.fail('side provider is never launched')}
 const bots=new Bots(options)
 bots.requirementsDir=path.join(root,'req');bots.ownerWordsBase=path.join(root,'owner')
 bots.drain=()=>{drain++};bots.sideAnswer=()=>{side++}
 const {bot}=bots.create({name:'Private live response retention fixture',cwd:root,provider:'codex',fallback:null})
 return {bots,options,id:bot.id,side:()=>side,drain:()=>drain}
}
test('ordinary explicit card answer while busy is durably in the same queue after bridge process loss',t=>{
 const f=setup(t),{bots,id}=f
 const card=bots.append(id,{role:'bot',question:{text:'Which fixture colour?',options:['Red','Blue']}})
 bots.running.set(id,{task:'a disposable unrelated turn'})
 const input={owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:card.id+':0'},sendId:'live-canonical'}
 const result=bots.send(id,'',input)
 assert.equal(result.queued,true)
 assert.equal(f.side(),0)
 const restarted=new Bots(f.options)
 const waiting=restarted.queues.entries(id)
 assert.deepEqual(waiting.map(r=>r.of),[result.message.id])
 const replay=restarted.send(id,'',input)
 assert.equal(replay.repeated,true)
 assert.equal(restarted.queues.entries(id).length,1)
 assert.equal(restarted.read(id).ownerTaskReturn??null,null)
})
test('shutdown accepts saved exact input as queued, without trying to drain during shutdown',t=>{
 const {bots,id,drain}=setup(t)
 const card=bots.append(id,{role:'bot',question:{text:'Which fixture colour?',options:['Red','Blue']}})
 bots.closing=true
 const result=bots.send(id,'',{owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:card.id+':0'}})
 assert.equal(result.queued,true)
 assert.equal(drain(),0)
 assert.deepEqual(bots.queues.entries(id).map(r=>r.of),[result.message.id])
})
for(const labels of [['Yes','No'],['כן','לא']])test('consent question is not reclassified as ordinary delivery '+labels[0],t=>{
 const f=setup(t),{bots,id}=f
 const card=bots.append(id,{role:'bot',question:{text:'Approve the next change?',options:labels}})
 bots.running.set(id,{task:'a disposable unrelated turn'})
 const result=bots.send(id,'',{owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:card.id+':0'}})
 assert.equal(result.side,true)
 assert.equal(f.side(),1)
 assert.equal(bots.queues.entries(id).length,0)
})
test('an explicit answer saved before queue write failure never gets a false success on resend',t=>{
 const {bots,id,options,drain}=setup(t)
 const card=bots.append(id,{role:'bot',question:{text:'Which fixture colour?',options:['Red','Blue']}})
 bots.closing=true
 const input={owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:card.id+':0'},sendId:'write-failure-fixture'}
 bots.queues.add=()=>{throw Error('fixture queue write interrupted')}
 let first
 try{first=bots.send(id,'',input)}catch{/* old server turns the failed first send into a generic error */}
 const restarted=new Bots(options)
 const saved=restarted.messages(id).find(m=>m.sendId===input.sendId)
 assert.ok(saved)
 assert.equal(saved.text,'Red')
 const receipt=restarted.send(id,'',input)
 assert.deepEqual({ok:receipt.ok,held:receipt.held,code:receipt.code,repeated:receipt.repeated},
  {ok:false,held:true,code:'answer-queue-unconfirmed',repeated:true})
 assert.equal(first?.code,'answer-queue-unconfirmed')
 assert.equal(restarted.messages(id).filter(m=>m.sendId===input.sendId).length,1)
 assert.equal(receipt.message.id,saved.id)
 assert.deepEqual(restarted.queues.entries(id),[])
 assert.equal(restarted.read(id).ownerTaskReturn??null,null)
 assert.equal(drain(),0)
})

test('an exact saved owner answer is not hidden from the waiting alarm by its question prefix',t=>{
 const {bots,id}=setup(t)
 const card=bots.append(id,{role:'bot',question:{text:'Which colour?',options:['Red','Blue']}})
 bots.running.set(id,{task:'unrelated turn'})
 const reply=bots.send(id,'',{owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:card.id+':0'}})
 assert.equal(reply.queued,true)
 bots.running.delete(id)
 let tick=Date.now()
 bots.now=()=>tick
 bots.kick(id)
 tick+=4*60_000
 bots.kick(id)
 bots.kick(id)
 const alerts=bots.messages(id).filter(m=>m.role==='error'&&/waiting more than 3 minutes/.test(m.text))
 assert.equal(alerts.length,1,'a kept owner answer starts the waiting alarm exactly once')
})

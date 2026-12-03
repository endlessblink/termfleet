import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = await import('../app/terminal-outbox.mjs');
const source = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const oldInline = source.match(/^function unconfirmedSent\(queue,events\)\{[\s\S]*?^\}/m)?.[0];
assert.ok(app.unconfirmedSent || oldInline, 'Expected the real app reconciliation, old or new');
const reconcile = app.unconfirmedSent ?? Function('return ('+oldInline+');')();
const t=Date.parse('2026-12-03T11:00:00Z');
const entry=(id,text,when=t)=>({id,text,submissionStartedAt:when,delivered:true});
const event=(text,when=t)=>({kind:'user',text,at:new Date(when).toISOString()});
test('an older copy of the same text is not confirmation for the just-sent copy',()=>{
 const pending=entry('new','Can you check?');
 assert.deepEqual(reconcile([pending],[event('Can you check?',t-60000)]),[pending]);
});
test('another message containing the new text cannot confirm it',()=>{
 const pending=entry('new','OK');
 assert.deepEqual(reconcile([pending],[event('OK, I will follow up.',t+100)]),[pending]);
});
test('one transcript record can confirm only one pending send',()=>{
 const first=entry('A','Again'),second=entry('B','Again',t+200);
 assert.deepEqual(reconcile([first,second],[event('Again',t+300)]),[first,second]);
});
test('an exact newly recorded message can replace its pending copy',()=>{
 assert.deepEqual(reconcile([entry('new','Yes')],[event('Yes',t+500)]),[]);
});
test('same feed remains conservative through repeat renders, then the second row arrives',()=>{
 const first=entry('A','Again'),second=entry('B','Again',t+200);
 const feed=[event('Again',t+300)];
 const once=reconcile([first,second],feed);
 assert.deepEqual(reconcile(once,feed),[first,second]);
 assert.deepEqual(reconcile(once,[...feed,event('Again',t+400)]),[]);
});
test('an unambiguous earlier row cannot be recycled on the next render',()=>{
 const first=entry('A','Again'),second=entry('B','Again',t+200);
 const feed=[event('Again',t+100)];
 assert.deepEqual(reconcile([first,second],feed),[second]);
 assert.deepEqual(reconcile([second],feed),[second]);
 assert.deepEqual(reconcile([second],[...feed,event('Again',t+400)]),[]);
});
test('no server time, duplicate provider timestamp or non-user row is not enough',()=>{
 const noTime={id:'no-time',text:'OK',at:t};
 assert.deepEqual(reconcile([noTime],[event('OK',t+300)]),[noTime]);
 const pending=entry('A','OK');
 assert.deepEqual(reconcile([pending],[event('OK',t+300),event('OK',t+300)]),[pending]);
 assert.deepEqual(reconcile([pending],[{kind:'assistant',text:'OK',at:t+300}]),[pending]);
});

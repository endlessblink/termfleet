import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
import {botDiagnostics,botAttention} from '../app/bot-attention.mjs';
import {diagnosticRecords} from './fixtures/owner-report-diagnostic-fixture.mjs';

test('saved explicit owed reports expose distinct controlled explanations without attention or effects',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-report-diagnostic-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const bots=new Bots({dir,fill:()=>null}),{bot}=bots.create({name:'Private report diagnostic',cwd:dir});
 const file=path.join(bots.folder(bot.id),'bot.json'),saved=JSON.parse(fs.readFileSync(file));saved.ownerAssignments=diagnosticRecords(saved);
 saved.ownerAssignments.legacy={claim:{state:'produced-unverified'}};
 saved.ownerAssignments.invalid={reportIntent:{kind:'owner-report-intent-v1'},report:{state:'owed'}};
 const delivered=structuredClone(Object.values(saved.ownerAssignments)[0]);delivered.report.state='delivered';saved.ownerAssignments.delivered=delivered;
 fs.writeFileSync(file,JSON.stringify(saved));const before=fs.readFileSync(file),chat=fs.readFileSync(path.join(bots.folder(bot.id),'chat.jsonl'));
 const summary=bots.summary(bot.id),reports=summary.helperDelivery.reports;
 assert.deepEqual(reports?.map(row=>row.code),['checker-unsupported','receiver-not-reserved','report-save-unconfirmed','report-authority-paused','report-authority-route-changed','full-result-not-captured','exact-result-unverified','current-admission-unverified','saved-report-unverified']);
 assert.ok(reports.every(row=>Object.keys(row).sort().join(',')==='assignmentId,code,state'));assert.equal(reports.at(-1).state,'unverified');
 const diagnostic=botDiagnostics(summary);assert.equal(diagnostic?.diagnosticOnly,true);assert.match(JSON.stringify(diagnostic),/answer is still owed/);assert.doesNotMatch(JSON.stringify({summary,diagnostic}),/PRIVATE_|resultCapture|resultPreview|receiverAttempt/);
 assert.equal(summary.state,'idle');assert.deepEqual(summary.pendingQuestions,[]);assert.equal(bots.running.size,0);assert.equal(bots.queues.size,0);
 assert.equal(botAttention({...summary,pendingQuestions:[{id:'real-question',kind:'bot',text:'Choose current scope'}]}).kind,'question');
 assert.deepEqual(fs.readFileSync(file),before);assert.deepEqual(fs.readFileSync(path.join(bots.folder(bot.id),'chat.jsonl')),chat);
 saved.ownerAssignments={legacy:saved.ownerAssignments.legacy,invalid:saved.ownerAssignments.invalid};fs.writeFileSync(file,JSON.stringify(saved));
 const corrupt=botDiagnostics(bots.summary(bot.id));assert.equal(corrupt.label[0],'Saved report unverified');assert.doesNotMatch(JSON.stringify(corrupt),/answer is still owed/);
});

test('unknown report codes and caller-supplied explanation text are never rendered',()=>{
 assert.equal(botDiagnostics({helperDelivery:{reports:[{state:'owed',code:'<img src=x>',summary:'PRIVATE_FAKE_REASON'}]}}),null);
 const diagnostic=botDiagnostics({helperDelivery:{reports:[{state:'owed',code:'checker-unsupported',summary:'PRIVATE_FAKE_REASON'}]}});
 assert.match(JSON.stringify(diagnostic),/No supported checker/);assert.doesNotMatch(JSON.stringify(diagnostic),/PRIVATE_FAKE_REASON/);
});

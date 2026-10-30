import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
import {captureMessage} from '../bridge/requirements.mjs';
const actual='הדיווח הקודם שלי התיישן: הסוכן המזוהה דיווח שהתיקון הותקן, ובדקתי שבעותק המותקן אכן קיים קוד לשמירה להיום ללא שעה ולאישור לאחר קריאה חוזרת. הבדיקות השמורות משתמשות בנתונים מבודדים; אין בכך הוכחה שמשימה אישית שלך נשמרה בשיחה בפועל. מהירות השיחה וחסמי Gmail ופתיחת עוזר עדיין לא הוכחו כפתורים, ובסבב הזה לא הצלחתי לאמת מחדש את התהליך החי או לפתוח את קישור Desk בדפדפן.';
for(const text of [actual,'The fix is ready.','The agent reported that the fix was deployed, my fix is ready.'])test(`coordination distinguishes attributed observation from independent delivery ${text.slice(0,36)}`,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-coordination-observation-')),id='aaaaaaaaaaaa',dir=path.join(root,'bots'),folder=path.join(dir,id);
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(folder,{recursive:true});
 fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify({id,name:'Fixture',generationId:'generation',provider:'codex',active:'codex',sessions:{codex:'fixture-session'},queued:[]}));
 const bots=new Bots({dir});bots.requirementsDir=path.join(root,'requirements');
 bots.append(id,{id:'owner',role:'operator',text:'Review the existing result.'});
 const item=captureMessage({source:`bot:${id}`,project:'fixture',msgId:'owner',text:'Review the existing result.'},{dir:bots.reqDir()})[0];
 let turns=0;bots.preflight=()=>({ok:true});bots.fill=()=>0;bots.turn=async()=>{turns++;return{text};};bots.coordinationTurns=new Map();bots.queues.set(id,['review']);
 await bots.drainCoordination(id,{text:'review',requestIds:[item.id],expected:{generationId:'generation',ownerMessageId:'owner',provider:'codex',requireIdle:true}});
 const rows=bots.messages(id);assert.equal(turns,1,'exercise real coordination publication, not a pre-execution refusal');
 if(text===actual){
  const observation=rows.filter(row=>row.coordinationObservation);
  assert.equal(observation.length,1);assert.equal(observation[0].role,'event');assert.equal(observation[0].text,text);
  assert.deepEqual(observation[0].from,{kind:'agent',id:'termfleet-repair',name:'TermFleet repair'});
  assert.equal(rows.some(row=>row.coordinationReport||row.coordinationReportReview||row.role==='bot'||row.role==='error'),false);
  assert.equal(rows.filter(row=>row.role==='operator').length,1);
  assert.equal(bots.read(id).inflight,undefined);assert.equal(bots.running.has(id),false);
  return;
 }
 const held=rows.filter(row=>row.coordinationReport);
 assert.equal(held.length,1);assert.equal(held[0].role,'event');assert.equal(held[0].text,text);
 assert.equal(held[0].coordinationReport.kind,'held');assert.equal(held[0].question,undefined);
 assert.equal(rows.some(row=>row.role==='bot'||row.role==='error'),false);
 assert.equal(rows.filter(row=>row.role==='operator').length,1);
 const ledger=fs.readFileSync(path.join(bots.reqDir(),'ledger.jsonl'));
 const reviewed=bots.reviewCoordinationReport({id,reportId:held[0].coordinationReport.reportId,digest:held[0].coordinationReport.digest,
  expected:{generationId:'generation',ownerMessageId:'owner',provider:'codex',requireIdle:true},mode:'observation'});
 assert.equal(reviewed.ok,true);
 const quote=bots.strictTaskChat(id).find(row=>row.id===reviewed.messageId);
 assert.equal(quote.role,'event');assert.equal(quote.text,text);assert.equal(quote.question,undefined);
 assert.equal(quote.coordinationReportReview.kind,'observation');
 assert.equal(bots.messages(id).some(row=>row.role==='bot'),false,'even independent own-ready prose stays quoted evidence');
 assert.deepEqual(fs.readFileSync(path.join(bots.reqDir(),'ledger.jsonl')),ledger,'review does not mark work ready');
 assert.equal(bots.read(id).inflight,undefined);assert.equal(bots.running.has(id),false);
});

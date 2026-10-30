import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadLedger, itemsView, itemsText, stopProblem } from '../bridge/requirements.mjs';

const own = 'bot:315a7bfa1cef';
const capture = (id, extra = {}) => ({ e:'capture', id, n:Number(id.replace(/\D/g,'')), words:'Fixture request',
  msgId:'fixture-owner', at:100, project:'termfleet', source:own, topics:['requests'], part:1, of:1, kind:'request', ...extra });
const reason = ids => `Request #1 is marked done, but its parts ${ids.map(id => `${id} [new]`).join(', ')} are not. Mark each part with its own evidence, or mark #1 partial and list the open parts.`;
function fixture(t, events) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'tf-escalation-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'ledger.jsonl'),events.map(event=>JSON.stringify({v:1,...event})).join('\n')+'\n');
  const file = path.join(dir,'ledger.jsonl'), before = fs.readFileSync(file,'utf8');
  return { dir, view(options={}) {
    const result = itemsView({source:own,project:'termfleet',...options},{dir});
    assert.equal(fs.readFileSync(file,'utf8'),before,'projection cannot mutate ledger history');
    return result;
  } };
}
const escalation = (ids, extra={}) => ({ e:'escalated', at:110, source:own, reason:reason(ids), ...extra });

test('answered R-20638 never remains an actionable historical warning', t => {
  const f=fixture(t,[capture('R-20638'),escalation(['R-20638']),{e:'status',id:'R-20638',status:'answered',at:120}]);
  const view=f.view();
  assert.deepEqual(view.escalations,[]);
  assert.doesNotMatch(itemsText(view),/Needs attention:/);
  assert.equal(loadLedger({dir:f.dir}).escalations.length,1,'immutable history remains available');
});
test('genuine current open request remains actionable', t => {
  const f=fixture(t,[capture('R-20638'),escalation(['R-20638'])]);
  const view=f.view();
  assert.deepEqual(view.escalations[0].itemIds,['R-20638']);
  assert.match(itemsText(view),/Needs attention:.*R-20638 \[new\]/);
});
test('mixed historical reasons warn only about currently unresolved referenced items', t => {
  const f=fixture(t,[capture('R-20638'),capture('R-20639'),escalation(['R-20638','R-20639']),
    {e:'status',id:'R-20638',status:'answered',at:120}]);
  const view=f.view(), warning=itemsText(view).split('\n').find(line=>line.startsWith('Needs attention:'));
  assert.deepEqual(view.escalations[0].itemIds,['R-20639']);
  assert.doesNotMatch(warning,/R-20638/);
  assert.match(warning,/R-20639/);
});
for(const variant of ['missing','ambiguous','truncated','future']) test(`${variant} historical references cannot infer an actionable warning or hide open work`, t => {
  const event=escalation(variant==='missing'?['R-99999']:['R-20638']);
  if(variant==='ambiguous')event.reason='A note mentions R-20638 but does not identify an unresolved Stop obligation.';
  if(variant==='truncated')event.reason=reason(['R-20638']).slice(0,60)+'…';
  if(variant==='future')event.at=50;
  const f=fixture(t,[capture('R-20638'),event]), view=f.view();
  assert.deepEqual(view.escalations,[]);
  assert.equal(view.items.some(item=>item.id==='R-20638'&&item.status==='new'),true);
});
for(const scope of ['source','topic','project']) test(`actionable warnings cannot leak a foreign ${scope}`, t => {
  const foreign=scope==='source'?{source:'bot:foreign'}:scope==='topic'?{topics:['other-topic']}:{project:'other-project'};
  const f=fixture(t,[capture('R-20638'),capture('R-20639',foreign),escalation(['R-20638','R-20639']),
    escalation(['R-20639'],{source:scope==='source'?'bot:foreign':own})]);
  const view=f.view({topic:'requests'});
  assert.deepEqual(view.items.map(item=>item.id),['R-20638']);
  assert.deepEqual(view.escalations.flatMap(event=>event.itemIds),['R-20638']);
  assert.doesNotMatch(JSON.stringify(view),/R-20639|other-topic|other-project|bot:foreign/);
});
test('includeClosed does not resurrect resolved escalation warnings', t => {
  const f=fixture(t,[capture('R-20638'),escalation(['R-20638']),{e:'status',id:'R-20638',status:'done',at:120}]);
  const view=f.view({includeClosed:true});
  assert.equal(view.items.length,1);
  assert.deepEqual(view.escalations,[]);
});
test('new requests cannot be attributed to an older unknown escalation', t => {
  const f=fixture(t,[capture('R-20638'),escalation(['R-20638']),{e:'status',id:'R-20638',status:'answered',at:120},capture('R-20639',{at:130})]);
  const view=f.view();
  assert.deepEqual(view.escalations,[]);
  assert.equal(view.items.some(item=>item.id==='R-20639'&&item.status==='new'),true);
});

test('actual Stop producer reason retains a waiting approval until explicitly answered', t => {
  const f=fixture(t,[capture('R-20638',{askN:1}),{e:'status',id:'R-20638',status:'waiting',at:105}]);
  const produced=stopProblem({source:own,askMarks:[{n:1,status:'done'}]},{dir:f.dir});
  assert.match(produced,/R-20638 \[waiting\]/);
  const g=fixture(t,[capture('R-20638',{askN:1}),{e:'status',id:'R-20638',status:'waiting',at:105},
    escalation([],{reason:produced})]);
  assert.deepEqual(g.view().escalations[0].itemIds,['R-20638']);
  const h=fixture(t,[capture('R-20638',{askN:1}),{e:'status',id:'R-20638',status:'waiting',at:105},
    escalation([],{reason:produced}),{e:'status',id:'R-20638',status:'answered',at:120}]);
  assert.deepEqual(h.view().escalations,[]);
});

test('actual missing-evidence producer warning clears only when current evidence exists', t => {
  const events=[capture('R-20638'),{e:'status',id:'R-20638',status:'ready',at:105}];
  const f=fixture(t,events);
  const produced=stopProblem({source:own,lastMessage:'The work is finished.'},{dir:f.dir});
  assert.match(produced,/R-20638 has no evidence/);
  const g=fixture(t,[...events,escalation([],{reason:produced})]);
  assert.deepEqual(g.view().escalations[0].itemIds,['R-20638']);
  const h=fixture(t,[...events,escalation([],{reason:produced}),{e:'status',id:'R-20638',status:'ready',evidence:'Private headless fixture passed',at:120}]);
  assert.deepEqual(h.view().escalations,[]);
});

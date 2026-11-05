import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSync } from 'esbuild';
import {openStore} from '../bridge/task-store.mjs';
import {importTasksMd,setTaskStatus} from '../bridge/task-door.mjs';
import {renderMasterPlan} from '../../scripts/lib/plan-generate.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-plan-reader-'));
const output=path.join(root,'reader.mjs');
buildSync({entryPoints:[new URL('../../src/lib/masterPlanTasks.ts',import.meta.url).pathname],outfile:output,bundle:true,platform:'node',format:'esm',logLevel:'silent'});
const {parseMasterPlanTasks}=await import(output);
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
const table=rows=>`# TermFleet\n<!-- termfleet-plan-generation:12; current evidence view -->\n| ID | Lane | Task | Status | Priority | Deps | Source |\n|----|------|------|--------|----------|------|--------|\n${rows}\n`;

test('native reader retains generated task identity, active work and generation',()=>{
 const tasks=parseMasterPlanTasks(table('| S2-38 | Reliability | Keep owed answers | Working | P1 | - | S2.38 |\n| CARRIED-123 | History | Check old result | Review | P2 | - | TF-17 |'));
 assert.equal(tasks.length,2);
 assert.equal(tasks[0].id,'S2-38');assert.equal(tasks[0].status,'in-progress');
 assert.equal(tasks[0].sourceId,'S2.38');assert.equal(tasks[0].planGeneration,12);
 assert.equal(tasks[1].sourceId,'TF-17');assert.equal(tasks[1].status,'in-progress');
});
test('ambiguous generated aliases cannot look completed',()=>{
 for(const rows of [
  '| TF-1 | Work | First | Done | P1 | - | S2.38 |\n| TF-1 | Work | Other | Done | P1 | - | S2.39 |',
  '| TF-1 | Work | First | Done | P1 | - | S2.38 |\n| TF-2 | Work | Other | Done | P1 | - | S2.38 |',
 ]) {
  const tasks=parseMasterPlanTasks(table(rows));assert.ok(tasks.length>0);
  assert.ok(tasks.every(task=>task.status==='unknown'&&/ambiguous/i.test(task.evidenceGap)));
 }
});
test('generated claims need source identity, exact status and one valid generation',()=>{
 for(const text of [
  table('| TF-1 | Work | Missing source | Done | P1 | - | |'),
  table('| TF-1 | Work | Arbitrary status | raw done | P1 | - | S2.38 |'),
  table('| TF-1 | Work | Missing generation | Done | P1 | - | S2.38 |').replace('generation:12','generation:no'),
  table('| TF-1 | Work | Two generations | Done | P1 | - | S2.38 |')+'<!-- termfleet-plan-generation:13; current evidence view -->\n',
 ]) {
  const [task]=parseMasterPlanTasks(text);assert.equal(task.status,'unknown');assert.ok(task.evidenceGap);
 }
});
test('the actual generated projection cannot fall back to legacy status when its generation marker is missing',()=>{
 const db=openStore(path.join(root,'generated.db'));
 try {
  importTasksMd(db,'# Tasks\n## Slice 2\n- [ ] S2.40 Keep progress visible\n');
  setTaskStatus(db,'S2.40','working');
  const contents=renderMasterPlan(db,{generation:12});
  const [valid]=parseMasterPlanTasks(contents);
  assert.equal(valid.id,'S2-40');assert.equal(valid.sourceId,'S2.40');assert.equal(valid.status,'in-progress');assert.equal(valid.planGeneration,12);
  const [missing]=parseMasterPlanTasks(contents.replace(/^<!-- termfleet-plan-generation:.*-->\n/m,''));
  assert.equal(missing.status,'unknown');assert.match(missing.evidenceGap,/generation/i);assert.equal(missing.sourceId,'S2.40');
 } finally {db.close();}
});
test('ordinary project tables retain their existing legacy status interpretation',()=>{
 const [task]=parseMasterPlanTasks('# Project\n| ID | Task | Status |\n|---|---|---|\n| TC-1 | Existing project item | DONE |\n');
 assert.equal(task.id,'TC-1');assert.equal(task.status,'done');assert.equal(task.planGeneration,undefined);assert.equal(task.evidenceGap,undefined);
});

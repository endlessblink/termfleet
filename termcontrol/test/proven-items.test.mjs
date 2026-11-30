import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import { archiveItem, reopenFailing,carriedItemSha,selectCarriedItem,verifyArchiveItem,archiveRecipes } from '../../scripts/lib/proven-items.mjs';

test('a nonexistent proof path, arbitrary URL or fabricated receipt cannot archive an item', () => {
  const carried = [{ id: 'TF-1', title: 'a', state: 'Review' }];
  for (const proof of ['/tmp/nonexistent-proof.png', 'https://example.test/proof', { passed: true, verified: true }]) {
    assert.throws(() => archiveItem(carried, 'TF-1', proof), /verified|admission|evidence/i);
    assert.deepEqual(carried, [{ id: 'TF-1', title: 'a', state: 'Review' }]);
  }
});
test('duplicate IDs cannot silently archive the first distinct item', () => {
  const carried = [{ id: 'TF-069', title: 'first', state: 'Review' }, { id: 'TF-069', title: 'second', state: 'Review' }];
  assert.throws(() => archiveItem(carried, 'TF-069', '/tmp/anything'), /ambiguous|duplicate|exact item/i);
  assert.equal(carried.some(item => item.archived), false);
  assert.equal(selectCarriedItem(carried,'TF-069',carriedItemSha(carried[1])),carried[1]);
  assert.throws(()=>archiveItem(carried,'TF-069',{passed:true},{itemSha:carriedItemSha(carried[1])}),/admission/);
});
test('unsupported items remain open with a concrete gap; known recipe cannot be selected by copied ID alone',async()=>{
  const carried=[{id:'TF-138',title:'Unrelated readiness',state:'Review'}];
  const result=await verifyArchiveItem({carried,id:'TF-138'});
  assert.equal(result.allow,false);assert.equal(result.state,'unverified');
  assert.match(result.reason,/No supported per-item/);assert.ok(result.owner);assert.ok(result.nextAction);
  assert.equal(carried[0].archived,undefined);
  assert.equal(archiveRecipes[0].id,'TF-138');assert.ok(archiveRecipes[0].ownTest);assert.ok(archiveRecipes[0].scenario);
});
test('archive CLI refuses legacy proof flags and inspects duplicate identities without changing carried evidence',()=>{
  const file=new URL('../../docs/plan-review/carried-archive-2026-11.json',import.meta.url),before=fs.readFileSync(file);
  const command=new URL('../../scripts/archive-proven.mjs',import.meta.url).pathname;
  const env={...process.env,CARRIED_FILE:file.pathname};
  const refused=spawnSync(process.execPath,[command,'TF-069','--proof','/tmp/nonexistent-proof'],{encoding:'utf8',env});
  assert.equal(refused.status,2);assert.match(refused.stderr,/not archival authority/);
  const inspect=spawnSync(process.execPath,[command,'TF-069','--inspect'],{encoding:'utf8',env});
  assert.equal(inspect.status,0,inspect.stderr);
  const candidates=JSON.parse(inspect.stdout).candidates;
  assert.equal(candidates.length,2);assert.notEqual(candidates[0].itemSha,candidates[1].itemSha);
  assert.ok(before.equals(fs.readFileSync(file)));
});
test('an archived item comes back to Review when its signal fails again, with the reason recorded', () => {
  const carried = [{ id: 'TF-1', archived: true, state: 'Done' }, { id: 'TF-2', archived: true, state: 'Done' }];
  const back = reopenFailing(carried, new Set(['TF-1', 'TF-9']));
  assert.deepEqual(back.map((c) => c.id), ['TF-1']);
  assert.equal(carried[0].state, 'Review'); assert.equal(carried[0].archived, false); assert.ok(carried[0].reopenedAt);
  assert.equal(carried[1].archived, true);
});

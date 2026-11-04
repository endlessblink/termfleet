// Only a fresh application-owned observation can admit archival. Stored receipts
// describe evidence; deserializing one never recreates an admission capability.
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {regressionResult} from './fix-proof.mjs';
import {collectInstalledPaneStatus,STATUS_RECIPE} from './proven-status-observer.mjs';

const admissions = new WeakMap();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])) : value;
export const carriedItemSha = item => digest(JSON.stringify(canonical(item)));
export function selectCarriedItem(carried,id,itemSha) {
  const candidates = carried.filter(item=>item.id===id && !item.archived);
  if (!candidates.length) throw Error(`No open carried item ${id}.`);
  if (!itemSha && candidates.length!==1) throw Error(`Ambiguous duplicate ID ${id}; select an exact item SHA: ${candidates.map(carriedItemSha).join(', ')}`);
  const matches = itemSha ? candidates.filter(item=>carriedItemSha(item)===itemSha) : candidates;
  if (matches.length!==1) throw Error('The exact item identity is missing, changed or ambiguous.');
  return matches[0];
}

const statusItem = {
  id:'TF-138', title:'Make sure each terminal shows its own correct status',
  what:'Fixes which status file is read; the installed command-line tool needs its own check. Also covers TC-035: each pane keeps its own status, keyed per pane.',
};
export const archiveRecipes = Object.freeze([Object.freeze({id:statusItem.id,producer:STATUS_RECIPE,
  behavior:'Installed command reads two live same-folder Codex conversations independently from their exact fresh pane/session sidecars and canonical unfinished items; process-tree FD metadata must independently match each exact conversation.',
  ownTest:'tests/proven-status-observer.test.mjs',scenario:'termcontrol/test/pane-sidecar-readers.test.mjs',
  inputs:['exact committed revision','two existing live terminal IDs with distinct natural populated statuses and unfinished items','one unambiguous canonical Codex rollout FD in each live terminal process tree; no transcript contents read'],
})]);

export async function verifyArchiveItem({carried,id,itemSha,repo,revision,paneIds}) {
  const blocked = gap => ({allow:false,state:'unverified',reason:gap,owner:'TermFleet item verifier',nextAction:id==='TF-138'?'Keep open; use --inspect for the installed-status recipe, then observe two existing independent same-folder terminals with natural populated fields and unfinished items on the exact installed revision.':'Keep open; define and implement a verifier for this exact behavior with its own regression, scenario and real delivered observation.'});
  let item;
  try { item=selectCarriedItem(carried,id,itemSha); } catch(error) { return blocked(error.message); }
  if (!Object.entries(statusItem).every(([key,value])=>item[key]===value)) return blocked(`No supported per-item delivered verifier for ${id}; arbitrary proof links and unrelated producers cannot establish this behavior.`);
  const recipe=archiveRecipes[0];
  try {
    if (!path.isAbsolute(repo || '') || !/^[a-f0-9]{40,64}$/.test(revision || '')) throw Error('An exact committed revision and repository are required.');
    const git=args=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',maxBuffer:32*1024*1024});
    const sourcePaths=['scripts','shared','termcontrol','tests','package.json','package-lock.json'];
    if (git(['rev-parse','HEAD']).trim()!==revision || git(['diff','--name-only',revision,'--',...sourcePaths]).trim() || git(['ls-files','--others','--exclude-standard','--',...sourcePaths]).trim()) throw Error('Verifier source and tests must match the exact current commit with no uncommitted source files.');
    const results=[];
    for (const test of [recipe.ownTest,recipe.scenario]) {
      const committed=Buffer.from(git(['show',`${revision}:${test}`]));
      if (!committed.equals(fs.readFileSync(path.join(repo,test)))) throw Error('The fixed verifier test is missing or differs from the commit.');
      const result=spawnSync(process.execPath,['--test',test],{cwd:repo,encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024});
      const parsed=regressionResult(result,'green');
      if (!parsed.ok) throw Error(`The fixed own-test or private scenario failed: ${test}`);
      if(!committed.equals(fs.readFileSync(path.join(repo,test))))throw Error('Verifier test bytes changed during execution.');
      results.push({test,testSha256:digest(committed),outputSha256:parsed.outputSha256,tests:parsed.tests});
    }
    const observation=await collectInstalledPaneStatus({repo,revision,paneIds});
    if(git(['rev-parse','HEAD']).trim()!==revision || git(['diff','--name-only',revision,'--',...sourcePaths]).trim())throw Error('Verifier source changed during observation.');
    // Consume only inside this process, against the unchanged exact item, within five seconds.
    const admission=Object.freeze({});
    admissions.set(admission,{itemSha:carriedItemSha(item),id,at:Date.now(),proof:{version:1,kind:'verified-carried-item',itemSha:carriedItemSha(item),producer:recipe.producer,revision,tests:results,observation}});
    return {allow:true,state:'verified',admission};
  } catch(error) { return blocked(error.message); }
}

export function archiveItem(carried, id, admission, {itemSha,now=new Date().toISOString()}={}) {
  const item=selectCarriedItem(carried,id,itemSha);
  const receipt=admission && typeof admission==='object' ? admissions.get(admission) : null;
  if (!receipt || receipt.id!==id || receipt.itemSha!==carriedItemSha(item) || Date.now()-receipt.at>5000) throw Error('Archiving requires fresh verified per-item evidence admission.');
  admissions.delete(admission);
  Object.assign(item, { archived: true, archivedAt: now, proof:receipt.proof, state: 'Done' });
  return item;
}
/** failing: ids whose real-use signal is NOT CLEAN or whose scenario failed. Returns the items brought back. */
export function reopenFailing(carried, failing, now = new Date().toISOString()) {
  const back = [];
  for (const c of carried) {
    if (!c.archived || !failing.has(c.id)) continue;
    Object.assign(c, { archived: false, state: 'Review', reopenedAt: now, reopenedBecause: 'proof failed again' });
    back.push(c);
  }
  return back;
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {privateProcessEnvironment,privateProcessSpec} from './private-process-boundary.mjs';
import {inspectDeployedRelease} from './deployed-reply-evidence.mjs';
import {fixProofDecision,proofBinding} from './fix-proof.mjs';
import {privateCheckDecision} from './private-check-gate.mjs';

export const PLAN_PROGRESS_RECIPE='termfleet-plan-progress-v1';
export const PLAN_PROGRESS_SCOPE='Keep plan progress visible without changing acceptance scope (part of S2.38)';
export const PLAN_PROGRESS_POLICY=Object.freeze({version:1,recipe:PLAN_PROGRESS_RECIPE,scope:PLAN_PROGRESS_SCOPE,parent:'S2.38',
  required:['committed-source-test-config-dependency-closure','canonical-release-admission','fresh-installed-cli-private-copy-observation'],ownerAcceptance:false});
export const planProofDigest=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const sourcePaths=['scripts','shared','termcontrol','tests','package.json','package-lock.json','tsconfig.json','vite.config.ts'];
const need=(condition,message)=>{if(!condition)throw Error(message);};
// S2.38: a recipe owns its dependency scope. The default (null) is the conservative whole-source closure; a recipe passes the exact files
// it depends on, computed as the static relative-import closure of its scenario and recipe files plus the completion infrastructure.
const INFRASTRUCTURE=['scripts/lib/plan-progress-recipe.mjs','scripts/plan-door.mjs','termcontrol/bridge/plan-completion.mjs','termcontrol/bridge/task-door.mjs','termcontrol/test/plan-progress-completion.test.mjs'];
export function recipeSources(entries) {
  const seen=new Set(),queue=[...entries,...INFRASTRUCTURE];
  const link=/(?:\bimport|\bexport)\s[^'"`;]*?\sfrom\s*['"](\.{1,2}\/[^'"]+)['"]|\bimport\s*['"](\.{1,2}\/[^'"]+)['"]|\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;
  while(queue.length) {
    const rel=queue.pop();if(seen.has(rel))continue;
    let text;try{text=fs.readFileSync(path.join(repo,rel),'utf8');}catch{continue;}
    seen.add(rel);
    for(const match of text.matchAll(link)) {
      const next=path.relative(repo,path.resolve(path.dirname(path.join(repo,rel)),match[1]||match[2]||match[3]));
      if(!next.startsWith('..'))queue.push(next);
    }
  }
  return [...seen,'package.json','package-lock.json'].sort();
}
export function currentPlanCandidate(files=null) {
  const git=args=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',maxBuffer:128*1024*1024});
  const revision=git(['rev-parse','HEAD']).trim();
  const scope=files||sourcePaths;
  need(!git(['diff','--name-only','HEAD','--',...scope]).trim()&&!git(['ls-files','--others','--exclude-standard','--',...scope]).trim(),'Recipe source, tests, configuration or dependencies differ from the committed candidate');
  const names=git(['ls-tree','-r','--name-only','-z',revision,'--',...scope]).split('\0').filter(Boolean);
  need(names.includes('termcontrol/test/plan-progress-completion.test.mjs')&&names.includes('scripts/lib/plan-progress-recipe.mjs'),'Committed fixed recipe and its regression are missing');
  const entries=names.map(name=>[name,planProofDigest(fs.lstatSync(path.join(repo,name)).isSymbolicLink()?fs.readlinkSync(path.join(repo,name)):fs.readFileSync(path.join(repo,name)))]);
  return {repo,revision,sourceSha256:planProofDigest(entries),nodeSha256:planProofDigest(fs.readFileSync(fs.realpathSync(process.execPath)))};
}
function canonicalAdmission(candidate) {
  need(!process.env.TF_FIX_PROOF_DIR&&!process.env.TF_PRIVATE_CHECK_DIR,'Overridden admission paths cannot establish canonical release admission');
  const regressionFile=path.join(os.homedir(),'.local/share/termfleet/fix-proofs',`${candidate.revision}.fix.json`);
  const privateFile=path.join(os.homedir(),'.local/share/termfleet/private-checks',`${candidate.revision}.json`);
  const regression=JSON.parse(fs.readFileSync(regressionFile,'utf8'));
  const binding=proofBinding({repo:candidate.repo,headSha:candidate.revision,liveSha:regression.base,test:regression.test});
  need(binding.changedFiles.length&&fixProofDecision({repo:candidate.repo,headSha:candidate.revision,liveSha:binding.base,changedFiles:binding.changedFiles}).ok,'Exact candidate lacks canonical revision-bound red/green admission');
  need(privateCheckDecision({changedFiles:binding.changedFiles,headSha:candidate.revision}).ok,'Exact candidate lacks canonical private release admission');
  return {regressionSha256:planProofDigest(fs.readFileSync(regressionFile)),privateSha256:planProofDigest(fs.readFileSync(privateFile))};
}
function installedArtifact(candidate,files=null) {
  const command=fs.realpathSync(path.join(os.homedir(),'.local/bin/termfleet-team'));
  need(command.endsWith('/scripts/termfleet-team.mjs'),'Installed command does not identify the supported release');
  const releaseDir=path.resolve(path.dirname(command),'..');
  need(releaseDir.startsWith(path.join(os.homedir(),'.cache/termfleet/releases')+path.sep),'Installed command is outside the canonical immutable releases');
  const revision=JSON.parse(fs.readFileSync(path.join(releaseDir,'release-info.json'),'utf8')).commit;
  need(/^[a-f0-9]{40,64}$/.test(revision||''),'Installed release identity is unavailable');
  const changed=execFileSync('git',['-C',candidate.repo,'diff','--name-only',revision,candidate.revision,'--',...(files||sourcePaths)],{encoding:'utf8'}).trim();
  need(!changed,'Installed recipe/source candidate differs from the current committed source');
  const artifact=inspectDeployedRelease({repo:candidate.repo,revision,releaseDir});
  const entry=fs.realpathSync(path.join(releaseDir,'scripts/plan-door.mjs'));
  return {releaseDir,revision,entry,entrySha256:planProofDigest(fs.readFileSync(entry)),artifactSha256:planProofDigest(artifact)};
}
/** Rechecks persisted audit applicability; persisted JSON never issues an admission. */
export function inspectInstalledEvidence(receipt,recipe,entries=null) {
  const files=entries?recipeSources(entries):null;
  const candidate=currentPlanCandidate(files),artifact=installedArtifact(candidate,files),admission=canonicalAdmission({...candidate,revision:artifact.revision});
  need(receipt?.version===1&&receipt.recipe===recipe,'Unsupported completion receipt');
  need(receipt.candidate?.sourceSha256===candidate.sourceSha256&&receipt.candidate?.nodeSha256===candidate.nodeSha256,'Current recipe/source candidate differs from observed evidence');
  need(JSON.stringify(receipt.artifact)===JSON.stringify(artifact)&&JSON.stringify(receipt.releaseAdmission)===JSON.stringify(admission),'Installed tool or canonical admission differs from the observed evidence');
  return {candidate,artifact,releaseAdmission:admission};
}
/** Fixed production collector. No producer injection, arbitrary command or test override. */
export function collectInstalledEvidence({recipe,scenario,checks,taskId,entries=null}) {
  need(/^S2\.\d+$/.test(taskId),'An exact canonical Slice 2 task is required');
  const files=entries?recipeSources(entries):null;
  const candidate=currentPlanCandidate(files),artifact=installedArtifact(candidate,files),releaseAdmission=canonicalAdmission({...candidate,revision:artifact.revision});
  const root=fs.mkdtempSync('/tmp/tf-plan-progress-observation-');
  try {
    const bin=path.join(root,'bin');fs.mkdirSync(bin);
    for(const name of ['claude','codex','opencode'])fs.writeFileSync(path.join(bin,name),'#!/bin/sh\nexit 97\n',{mode:0o700});
    const env=privateProcessEnvironment(root);env.PATH=bin+':'+env.PATH;
    const spec=privateProcessSpec(process.execPath,[path.join(artifact.releaseDir,scenario),root,taskId],{root,env,cwd:artifact.releaseDir});
    // Expose only this verified immutable archive inside the otherwise private home.
    spec.args.splice(spec.args.indexOf('--chdir'),0,'--ro-bind',artifact.releaseDir,artifact.releaseDir);
    const result=spawnSync(spec.command,spec.args,{...spec.options,stdio:'pipe',encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
    need(result.status===0&&!result.error&&!result.signal,`Installed planning scenario did not complete: ${(result.stderr||result.error?.message||'').slice(-700)}`);
    const observation=JSON.parse(result.stdout);
    need(observation.recipe===recipe&&observation.taskId===taskId&&observation.checks===checks&&/^[a-f0-9]{64}$/.test(observation.projectionSha256),'Installed planning observation is incomplete');
    const receipt={version:1,recipe,candidate,artifact,releaseAdmission,observation,observedAt:Date.now()};
    inspectInstalledEvidence(receipt,recipe,entries);
    return receipt;
  } finally {fs.rmSync(root,{recursive:true,force:true});}
}

// S2.37: the first recipe is now one instance of the generic collector and inspector above; behavior is unchanged.
export const inspectPlanProgressEvidence=receipt=>inspectInstalledEvidence(receipt,PLAN_PROGRESS_RECIPE);
export const collectInstalledPlanProgress=taskId=>{
  need(/^S2\.\d+$/.test(taskId),'An exact canonical Slice 2 task is required');
  return collectInstalledEvidence({recipe:PLAN_PROGRESS_RECIPE,scenario:'scripts/lib/plan-progress-scenario.mjs',checks:8,taskId});
};

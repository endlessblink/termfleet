import fs from 'node:fs';
import path from 'node:path';

function inspect(p, uid, kind) {
  if (typeof p !== 'string' || !path.isAbsolute(p) || path.resolve(p) !== p ||
      fs.realpathSync(p) !== p) throw Error('Path is not the fixed plan binding');
  const stat=fs.lstatSync(p,{bigint:true});
  if (stat.uid !== BigInt(uid) || (stat.mode & 0o002n) ||
      !(kind==='directory' ? stat.isDirectory() : stat.isFile()))
    throw Error('Plan binding is not owned by the service account');
  return stat;
}
const identity=s=>s.dev+':'+s.ino;

// roots are supplied by the trusted fixed host profile at startup, never a request.
export function bindOwnerNotePlan({repoRoot, dataRoot, uid=process.getuid()}) {
  const plan = Object.freeze({
    PLAN_DOOR_DB:path.join(dataRoot,'plan-tasks.db'),
    PLAN_DOOR_FILE:path.join(repoRoot,'openspec/changes/rebuild-termcontrol-message-core/tasks.md'),
    PLAN_DOOR_MASTER:path.join(repoRoot,'MASTER_PLAN.md'),
    PLAN_DOOR_CARRIED:path.join(repoRoot,'docs/plan-review/carried.json'),
  });
  const roots = [repoRoot,dataRoot,...new Set(Object.values(plan).map(p=>path.dirname(p)))];
  const rootsAtStartup = roots.map(p=>identity(inspect(p,uid,'directory')));
  const databaseIdentity=identity(inspect(plan.PLAN_DOOR_DB,uid,'file'));
  function verify() {
    roots.forEach((p,i)=>{
      if(identity(inspect(p,uid,'directory'))!==rootsAtStartup[i])
        throw Error('Plan binding directory changed');
    });
    const current=inspect(plan.PLAN_DOOR_DB,uid,'file');
    if(identity(current)!==databaseIdentity)throw Error('Canonical store changed; keep notes disabled until rebound');
    for(const p of Object.values(plan).slice(1)) inspect(p,uid,'file');
    return plan;
  }
  verify();
  return verify;
}

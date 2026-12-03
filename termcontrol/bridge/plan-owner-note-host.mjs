import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ownerUser} from './accounts.mjs';
import {bindOwnerNotePlan} from './owner-note-binding.mjs';
import {createOwnerNoteReadiness} from './plan-owner-note-readiness.mjs';
import {createPlanOwnerNoteHttp} from './plan-owner-note-http.mjs';

const home=os.homedir();
const profilePath=path.join(home,'.config','termcontrol','watchpost-owner-notes.json');
const planDoor=fileURLToPath(new URL('../../scripts/plan-door.mjs',import.meta.url));
const routes=new Set(['/api/termfleet-plan/owner-note','/termfleet-plan/owner-note','/termfleet-plan/owner-note.js']);

function loadProfile(){
  try{
    if(fs.realpathSync(profilePath)!==profilePath)return null;
    const dir=fs.statSync(path.dirname(profilePath));
    if(dir.uid!==process.getuid()||(dir.mode&0o022)!==0)return null;
    const fd=fs.openSync(profilePath,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    let value;
    try{
      const s=fs.fstatSync(fd);
      if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)!==0||s.size>4096)return null;
      const bytes=Buffer.alloc(4097);
      const count=fs.readSync(fd,bytes,0,bytes.length,0);
      if(count!==s.size)return null;
      value=JSON.parse(bytes.subarray(0,count).toString('utf8'));
    }finally{fs.closeSync(fd);}
    const fields=['version','enabled','origin','repoRoot','dataRoot'];
    if(!value||Array.isArray(value)||Object.keys(value).length!==fields.length||!fields.every(k=>Object.hasOwn(value,k))
        ||value.version!==1||value.enabled!==true)return null;
    const u=new URL(value.origin);
    if(u.protocol!=='https:'||u.origin!==value.origin||!u.hostname.includes('.'))return null;
    const verify=bindOwnerNotePlan({repoRoot:value.repoRoot,dataRoot:value.dataRoot});
    return {verify,origin:u.origin,repoRoot:value.repoRoot,dataRoot:value.dataRoot};
  }catch{return null;}
}

export async function createOwnerNoteHost({currentUser,maintenanceAdmission}){
  const profile=loadProfile();
  if(!profile)return async()=>false;
  // Older supported bridge runtimes do not supply node:sqlite. Load it only
  // for an explicitly provisioned profile; leave normal bridge routes working.
  let viewModule;
  try { viewModule=await import('./plan-owner-note-view.mjs'); }
  catch (error) {
    console.error('[plan owner note] unavailable on this bridge runtime:',error.code||'initialization failed');
    return async()=>false;
  }
  const {createReadOwnerNote,createOwnerNoteView}=viewModule;
  const {verify,origin}=profile;
  const active=()=>{
    const next=loadProfile();
    if(!next||next.origin!==origin||next.repoRoot!==profile.repoRoot||next.dataRoot!==profile.dataRoot)return false;
    try{verify();return true;}catch{return false;}
  };
  const readiness=createOwnerNoteReadiness({
    socketPath:path.join(home,'.local/state/termcontrol-owner-note/readiness.sock'),
    available:()=>active()&&!!ownerUser()?.id&&!maintenanceAdmission.snapshot().sealed,
  });
  const read=taskId=>createReadOwnerNote({database:verify().PLAN_DOOR_DB})(taskId);
  const client=fs.readFileSync(new URL('../app/owner-note-client.js',import.meta.url),'utf8');
  const saveNote=({taskId,note,revision,generation,operationId})=>{
    if(!active())return 'uncertain';
    const plan=verify();
    const r=spawnSync(process.execPath,[planDoor,'note',taskId,note,'--revision',String(revision),'--generation',String(generation),'--operation',operationId],
      {cwd:path.dirname(plan.PLAN_DOOR_MASTER),encoding:'utf8',env:{PATH:'/usr/bin:/bin',HOME:home,...plan},timeout:7000,maxBuffer:32768});
    return r.status===0 ? 'saved' : /conflict/i.test(r.stderr||'') ? 'conflict' : 'uncertain';
  };
  const handle=async(req,res,url)=>{
    if(!routes.has(url.pathname)||!active())return false;
    const ownerId=ownerUser()?.id;
    if(!ownerId)return false;
    const view=createOwnerNoteView({enabled:true,authenticate:currentUser,ownerId,read,client});
    const post=createPlanOwnerNoteHttp({enabled:true,authenticate:currentUser,ownerId,origin,saveNote,
      maintenanceOpen:request=>{try{maintenanceAdmission.assertCurrent(request);return active()&&!maintenanceAdmission.snapshot().sealed;}catch{return false;}}});
    return await view(req,res,url)||await post(req,res,url);
  };
  return Object.assign(handle,{listen:readiness.start,close:readiness.stop});
}

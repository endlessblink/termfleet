import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readInstalledPromotion} from '../bridge/release-installation.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
test('authenticated bridge reports host-selected installation without claiming activation',{timeout:30000},async t=>{
 const f=await fixture(t), config=path.join(f.root,'config'), socket=path.join(f.root,'daemon.sock'), requests=[];
 const daemon=net.createServer(conn=>{let raw='';conn.on('data',b=>{raw+=b;});conn.on('end',()=>{const r=JSON.parse(raw);requests.push(r.type);conn.end(JSON.stringify(r.type==='listSessions'?{type:'listSessions',sessions:[]}:{type:r.type,reachable:true,sessions:[]}));});});
 await new Promise(r=>daemon.listen(socket,r));t.after(()=>daemon.close());
 const reservation=net.createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
 const child=spawn(process.execPath,['termcontrol/bridge/server.mjs'],{cwd:new URL('../..',import.meta.url),stdio:'ignore',env:{...process.env,
  TC_PORT:String(port),TC_HOST:'127.0.0.1',TC_CONFIG_DIR:config,TC_BOT_CHECK_HOME:f.root,TC_CODEX_HOME:f.root,XDG_DATA_HOME:path.join(f.root,'data'),TERMFLEET_INSTALL_ROOT:f.root,
  TERMFLEET_DAEMON_SOCKET:socket,TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1'}});
 t.after(async()=>{if(child.exitCode===null){const exited=once(child,'exit');child.kill('SIGTERM');await exited;}});
 const origin='http://127.0.0.1:'+port;let ready=false;
 for(let n=0;n<100;n++){try{if((await fetch(origin+'/login')).ok){ready=true;break;}}catch{}if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,50));}
 assert.ok(ready,'isolated bridge starts');
 assert.equal((await fetch(origin+'/api/release-installation')).status,401);
 const auth=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded',origin},body:new URLSearchParams({email:'fixture@example.test',password:'disposable-fixture-only',confirm:'disposable-fixture-only'})});assert.equal(auth.status,302);
 const cookie=auth.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
 const before=await fs.readFile(path.join(f.release,'manifest.env'),'utf8');
 const response=await fetch(origin+'/api/release-installation?installRoot=/ignored',{headers:{cookie}});assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'no-store');const result=await response.json();assert.equal(result.status,'consistent');assert.equal(result.release.id,'example');assert.equal(result.activation,'unverified');assert.equal(result.checksumPinned,false);
 await fs.writeFile(path.join(f.release,'termfleet'),'changed');
 const drift=await fetch(origin+'/api/release-installation',{headers:{cookie}});assert.equal(drift.status,503);assert.equal((await drift.json()).status,'unavailable');
 const post=await fetch(origin+'/api/release-installation',{method:'POST',headers:{cookie,origin}});assert.ok([404,405].includes(post.status));
 assert.equal(await fs.readFile(path.join(f.release,'manifest.env'),'utf8'),before);assert.equal(await fs.readFile(path.join(f.release,'termfleet'),'utf8'),'changed');
 assert.ok(requests.every(type=>['listSessions','status','getSnapshot','readSession'].includes(type)),'no daemon mutation');
});
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'release-receipt-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const release=path.join(root,'releases','example'), cp=path.join(root,'rollback-checkpoints','example');
 await fs.mkdir(release,{recursive:true});await fs.mkdir(cp,{recursive:true});
 await fs.writeFile(path.join(release,'termfleet'),'binary');
 const resource='resource';await fs.writeFile(path.join(release,'asset.txt'),resource,{mode:0o644});await fs.chmod(path.join(release,'asset.txt'),0o644);await fs.chmod(path.join(release,'asset.txt'),0o644);
 const inventory={version:1,configSha256:hash('config'),files:[{source:'asset.txt',target:'asset.txt',bytes:8,sha256:hash(resource),mode:420}]};
 // Python's canonical format sorts keys recursively.
 const encoded=JSON.stringify({configSha256:inventory.configSha256,files:[{bytes:8,mode:420,sha256:hash(resource),source:'asset.txt',target:'asset.txt'}],version:1})+'\n';
 await fs.writeFile(path.join(release,'resources.json'),encoded);
 const manifest=`TERMFLEET_RELEASE_ID=example\nTERMFLEET_GIT_REVISION=${'a'.repeat(40)}\nTERMFLEET_BINARY_SHA256=${hash('binary')}\nTERMFLEET_FRONTEND_SHA256=${hash('frontend')}\nTERMFLEET_RESOURCES_SHA256=${hash(encoded)}\nTERMFLEET_BUILT_AT=2026-10-29T00:00:00+00:00\n`;
 await fs.writeFile(path.join(release,'manifest.env'),manifest);
 for(const [name,data] of Object.entries({'format.txt':'TERMFLEET_FILE_ROLLBACK_V2\n','targets.nul':`${root}/current\0${root}/bin/termfleet\0`,'promoted-target.txt':'releases/example\n','installer.sha256':`${hash('installer')}  -\n`,'previous-binary.sha256':'absent\n','previous-manifest.sha256':'absent\n','previous-resources.sha256':'absent\n','promoted-manifest.sha256':hash(manifest)+'\n','promoted-resources.sha256':hash(encoded)+'\n'}))await fs.writeFile(path.join(cp,name),data);
 await fs.mkdir(path.join(cp,'before'));await fs.mkdir(path.join(cp,'after'));await fs.symlink('releases/example',path.join(cp,'after','0.data'));await fs.symlink('../current/termfleet',path.join(cp,'after','1.data'));
 await fs.symlink('releases/example',path.join(root,'current'));await fs.symlink('rollback-checkpoints/example',path.join(root,'rollback-checkpoint'));
 return {root,release,cp};
}
test('requires explicit absolute root',async()=>{for(const installRoot of [undefined,'relative','/'])assert.equal((await readInstalledPromotion({installRoot})).status,'unavailable');});
test('verifies release content without claiming launcher application or activation',async t=>{const f=await fixture(t);await assert.rejects(fs.stat(path.join(f.root,'bin','termfleet')),{code:'ENOENT'});const r=await readInstalledPromotion({installRoot:f.root});assert.equal(r.status,'consistent');assert.equal(r.scope,'release-content-consistency');assert.equal(r.targetApplication,'unverified');assert.equal(r.activation,'unverified');assert.equal(r.release.id,'example');assert.match(r.checkpointSha256,/^[a-f0-9]{64}$/);});
test('streams directory entries instead of allocating the entire listing',async t=>{const f=await fixture(t), original=fs.readdir;fs.readdir=async()=>{throw Error('unbounded listing forbidden');};try{assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'consistent');await fs.writeFile(path.join(f.release,'unexpected'),'x');assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');}finally{fs.readdir=original;}});
test('rejects redirected root and escaping pointer',async t=>{const f=await fixture(t);await fs.unlink(path.join(f.root,'current'));await fs.symlink('../elsewhere',path.join(f.root,'current'));assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');});
test('rejects missing receipt, oversized metadata and symlink metadata',async t=>{const f=await fixture(t);const p=path.join(f.cp,'format.txt');await fs.writeFile(p,'x'.repeat(70000));assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');await fs.unlink(p);await fs.symlink('/etc/hostname',p);assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');await fs.unlink(p);assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');});
test('rejects binary, resource and manifest drift',async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.release,'termfleet'),'changed');assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');await fs.writeFile(path.join(f.release,'termfleet'),'binary');await fs.writeFile(path.join(f.release,'asset.txt'),'changed!');assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');});

test('checkpoint digest matches the canonical Bash fingerprint',async t=>{const f=await fixture(t);await fs.writeFile(path.join(f.cp,'before','0.data'),'previous pointer');const result=await readInstalledPromotion({installRoot:f.root});const bash=`set -euo pipefail
cp="$1"
state(){
 if [[ -L "$1" ]]; then printf 'symlink\\n'; stat -c '%f %u %g %s %Y' -- "$1"; readlink -z -- "$1" | sha256sum
 elif [[ -f "$1" ]]; then printf 'file\\n'; stat -c '%f %u %g %s %Y' -- "$1"; sha256sum <"$1"
 else printf 'absent\\n'; fi
}
setfp(){ { for i in 0 1; do printf '%s\\n' "$i"; state "$cp/$1/$i.data"; done; } | sha256sum | awk '{print $1}'; }
{ for n in format.txt targets.nul promoted-target.txt installer.sha256 previous-binary.sha256 previous-manifest.sha256 previous-resources.sha256 promoted-manifest.sha256 promoted-resources.sha256; do sha256sum <"$cp/$n"; done; setfp before; setfp after; } | sha256sum | awk '{print $1}'`;
assert.equal(result.status,'consistent');assert.equal(result.checkpointSha256,execFileSync('bash',['-c',bash,'fixture',f.cp],{encoding:'utf8'}).trim());});
test('rejects a symlink root, mismatched promoted target, and unexpected resources',async t=>{const f=await fixture(t);const alias=f.root+'-alias';await fs.symlink(f.root,alias);t.after(()=>fs.unlink(alias));assert.equal((await readInstalledPromotion({installRoot:alias})).status,'unavailable');await fs.writeFile(path.join(f.cp,'promoted-target.txt'),'releases/other\n');assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');await fs.writeFile(path.join(f.cp,'promoted-target.txt'),'releases/example\n');await fs.writeFile(path.join(f.release,'extra'),'unexpected');assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');});
test('rejects a pointer replaced while it is being read',async t=>{const f=await fixture(t);const original=fs.readlink;let changed=false;fs.readlink=async function(p,...args){const value=await original.call(this,p,...args);if(!changed&&String(p).endsWith('/current')){changed=true;await fs.unlink(path.join(f.root,'current'));await fs.symlink('releases/other',path.join(f.root,'current'));}return value;};try{assert.equal((await readInstalledPromotion({installRoot:f.root})).status,'unavailable');assert.equal(changed,true);}finally{fs.readlink=original;}});

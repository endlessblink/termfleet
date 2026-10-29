// Read-only content consistency of the installer's existing promotion receipt.
// Neither the checkpoint nor its computed digest proves command attribution.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
const digest=/^[a-f0-9]{64}$/;
const MAX_META=65536, MAX_TARGETS=100, MAX_ENTRIES=2048, MAX_BYTES=2*1024**3;
const fail=()=>{throw Error('Promotion receipt is missing, changed, redirected, oversized, or inconsistent.');};
const stable=s=>[s.dev,s.ino,s.mode,s.uid,s.size,s.mtimeNs,s.ctimeNs].join(':');
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v)+'\n';
const parts=rel=>{if(typeof rel!=='string'||!rel||rel.includes('\\')||rel.includes('\0')||rel.split('/').some(p=>!p||p==='.'||p==='..')||path.isAbsolute(rel))fail();return rel.split('/');};

export async function readInstalledPromotion({installRoot}={}) {
 const unavailable={status:'unavailable',scope:'release-content-consistency',targetApplication:'unverified',checksumPinned:false,activation:'unverified'};
 if(typeof installRoot!=='string'||!path.isAbsolute(installRoot)||path.resolve(installRoot)==='/')return {...unavailable,reason:'An explicit absolute install root is required.'};
 const root=path.resolve(installRoot), opened=[], observations=[], directories=new Map();let total=0, count=0;
 try {
  if(await fs.realpath(root)!==root)fail();
  const own=s=>{if(s.uid!==BigInt(process.getuid()))fail();};
  const dir=async p=>{if(directories.has(p))return directories.get(p);if(opened.length>MAX_ENTRIES*4)fail();const h=await fs.open(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);opened.push(h);const s=await h.stat({bigint:true});own(s);observations.push([p,stable(s)]);const value=`/proc/self/fd/${h.fd}`;directories.set(p,value);return value;};
  const base=await dir(root);
  const parent=async rel=>{const p=parts(rel);let d=base;for(const s of p.slice(0,-1))d=await dir(`${d}/${s}`);return `${d}/${p.at(-1)}`;};
  const stat=async p=>{const s=await fs.lstat(p,{bigint:true});own(s);return s;};
  const read=async(rel,limit=MAX_META,hashOnly=false)=>{
   const p=await parent(rel),h=await fs.open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   try{const s=await h.stat({bigint:true});own(s);if(!s.isFile()||s.nlink!==1n||s.size>BigInt(limit))fail();const hash=createHash('sha256'),chunks=[];let n=0;const buf=Buffer.alloc(65536);
    while(true){const {bytesRead}=await h.read(buf,0,buf.length,null);if(!bytesRead)break;n+=bytesRead;total+=bytesRead;if(n>limit||total>MAX_BYTES)fail();const b=buf.subarray(0,bytesRead);hash.update(b);if(!hashOnly)chunks.push(Buffer.from(b));}
    if(stable(s)!==stable(await h.stat({bigint:true}))||BigInt(n)!==s.size||stable(s)!==stable(await stat(p)))fail();
    observations.push([p,stable(s)]);return {bytes:hashOnly?null:Buffer.concat(chunks),hash:hash.digest('hex'),stat:s};
   }finally{await h.close();}
  };
  const text=async rel=>(await read(rel)).bytes.toString('utf8');
  const link=async rel=>{const p=await parent(rel),s=await stat(p);if(!s.isSymbolicLink()||s.size>4096n)fail();const target=await fs.readlink(p);if(stable(s)!==stable(await stat(p)))fail();observations.push([p,stable(s)]);return {target,stamp:stable(s)};};
  const current=await link('current'),checkpoint=await link('rollback-checkpoint');
  if(!/^releases\/[A-Za-z0-9._-]+$/.test(current.target)||!/^rollback-checkpoints\/[A-Za-z0-9._-]+$/.test(checkpoint.target)||current.target.includes('..')||checkpoint.target.includes('..'))fail();
  const cp=checkpoint.target,release=current.target;
  if(await text(`${cp}/format.txt`)!=='TERMFLEET_FILE_ROLLBACK_V2\n'||await text(`${cp}/promoted-target.txt`)!==release+'\n')fail();
  const targetsRaw=await read(`${cp}/targets.nul`),targets=targetsRaw.bytes.toString('utf8').split('\0');
  if(targets.pop()!==''||targets.length<2||targets.length>MAX_TARGETS||new Set(targets).size!==targets.length||targets.some(t=>!path.isAbsolute(t)||path.normalize(t)!==t||/[\r\n]/.test(t))||targets.at(-2)!==`${root}/current`)fail();
  const names=['format.txt','targets.nul','promoted-target.txt','installer.sha256','previous-binary.sha256','previous-manifest.sha256','previous-resources.sha256','promoted-manifest.sha256','promoted-resources.sha256'];
  let fingerprint='';const fields={};
  for(const name of names){const r=await read(`${cp}/${name}`);fingerprint+=`${r.hash}  -\n`;fields[name]=r.bytes.toString('utf8');}
  if(!/^[a-f0-9]{64}  -\n$/.test(fields['installer.sha256']))fail();
  for(const name of names.slice(4)){const value=fields[name];if(!/^[a-f0-9]{64}\n$/.test(value)&&!(name.startsWith('previous-')&&value==='absent\n'))fail();}
  const state=async rel=>{const p=await parent(rel);let s;try{s=await stat(p);}catch(e){if(e.code==='ENOENT')return 'absent\n';throw e;}
   const mode=s.mode.toString(16),uid=s.uid.toString(),gid=s.gid.toString();
   if(s.isSymbolicLink()){const l=await link(rel);return `symlink\n${mode} ${uid} ${gid} ${s.size} ${s.mtimeNs/1000000000n}\n${sha(Buffer.from(l.target+'\0'))}  -\n`;}
   if(!s.isFile())fail();const r=await read(rel,16*1024**2,true);return `file\n${mode} ${uid} ${gid} ${s.size} ${s.mtimeNs/1000000000n}\n${r.hash}  -\n`;
  };
  for(const side of ['before','after']){let value='';for(let i=0;i<targets.length;i++)value+=`${i}\n${await state(`${cp}/${side}/${i}.data`)}`;fingerprint+=sha(value)+'\n';}
  const manifest=await read(`${release}/manifest.env`);if(manifest.hash!==fields['promoted-manifest.sha256'].trim())fail();
  const declarations=manifest.bytes.toString('utf8').trimEnd().split('\n'),m={};
  for(const line of declarations){const match=/^(TERMFLEET_[A-Z0-9_]+)=([^\r\n]*)$/.exec(line);if(!match||Object.hasOwn(m,match[1]))fail();m[match[1]]=match[2];}
  if(m.TERMFLEET_RELEASE_ID!==release.slice(9)||!/^[a-f0-9]{40,64}$/.test(m.TERMFLEET_GIT_REVISION)||![m.TERMFLEET_BINARY_SHA256,m.TERMFLEET_FRONTEND_SHA256,m.TERMFLEET_RESOURCES_SHA256].every(x=>digest.test(x||'')))fail();
  if((await read(`${release}/termfleet`,1024**3,true)).hash!==m.TERMFLEET_BINARY_SHA256)fail();
  const inventory=await read(`${release}/resources.json`);if(inventory.hash!==m.TERMFLEET_RESOURCES_SHA256||inventory.hash!==fields['promoted-resources.sha256'].trim())fail();
  const inv=JSON.parse(inventory.bytes.toString('utf8'));if(canonical(inv)!==inventory.bytes.toString('utf8')||Object.keys(inv).sort().join()!=='configSha256,files,version'||inv.version!==1||!digest.test(inv.configSha256)||!Array.isArray(inv.files)||!inv.files.length||inv.files.length>MAX_ENTRIES)fail();
  const expected=new Set(['manifest.env','termfleet','resources.json']),dirs=new Set();
  for(const row of inv.files){if(Object.keys(row).sort().join()!=='bytes,mode,sha256,source,target')fail();parts(row.source);const p=parts(row.target);if(['manifest.env','termfleet','resources.json'].includes(p[0])||expected.has(row.target)||!Number.isSafeInteger(row.bytes)||row.bytes<0||row.bytes>128*1024**2||!Number.isInteger(row.mode)||row.mode<0||row.mode>511||!digest.test(row.sha256))fail();
   const r=await read(`${release}/${row.target}`,128*1024**2,true);if(r.stat.size!==BigInt(row.bytes)||Number(r.stat.mode&511n)!==row.mode||r.hash!==row.sha256)fail();expected.add(row.target);for(let i=1;i<p.length;i++)dirs.add(p.slice(0,i).join('/'));}
  const walk=async(rel,prefix='')=>{const d=path.dirname(await parent(rel+'/placeholder'));for await(const entry of await fs.opendir(d)){if(++count>MAX_ENTRIES)fail();const name=entry.name,key=prefix+name,s=await stat(`${d}/${name}`);if(s.isDirectory()){if(!dirs.has(key))fail();await walk(`${rel}/${name}`,key+'/');}else if(!s.isFile()||!expected.has(key))fail();}};
  await walk(release);
  if(JSON.stringify(await link('current'))!==JSON.stringify(current)||JSON.stringify(await link('rollback-checkpoint'))!==JSON.stringify(checkpoint)||await fs.realpath(root)!==root)fail();
  for(const [p,stamp] of observations)if(stable(await stat(p))!==stamp)fail();
  return {status:'consistent',scope:'release-content-consistency',targetApplication:'unverified',checksumPinned:false,activation:'unverified',checkpointSha256:sha(fingerprint),release:{id:m.TERMFLEET_RELEASE_ID,gitRevision:m.TERMFLEET_GIT_REVISION,binarySha256:m.TERMFLEET_BINARY_SHA256,frontendSha256:m.TERMFLEET_FRONTEND_SHA256,resourcesSha256:m.TERMFLEET_RESOURCES_SHA256}};
 }catch{return {...unavailable,reason:'Promotion receipt could not be verified.'};}
 finally{await Promise.all(opened.map(h=>h.close().catch(()=>{})));}
}

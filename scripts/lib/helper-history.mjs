import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const syncDirectory=dir=>{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};

const MAX_BYTES=4*1024*1024;
function readHistory(file){
 let fd;
 try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 try{
  const before=fs.fstatSync(fd);
  if(!before.isFile()||before.size>MAX_BYTES)throw Error('Helper history is not a bounded regular file.');
  const buffer=Buffer.alloc(before.size);let offset=0;
  while(offset<buffer.length){const got=fs.readSync(fd,buffer,offset,buffer.length-offset,offset);if(!got)throw Error('Helper history changed during reading.');offset+=got;}
  if(fs.readSync(fd,Buffer.alloc(1),0,1,offset)!==0||fs.fstatSync(fd).size!==before.size)throw Error('Helper history changed during reading.');
  return buffer.toString('utf8');
 }finally{fs.closeSync(fd);}
}
function confirmHistory(file,expected){
 if(expected!==null){const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);try{if(!fs.fstatSync(fd).isFile())throw Error('Helper history is not regular.');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
 syncDirectory(path.dirname(file));
 if(readHistory(file)!==expected)throw Error('Helper mutation could not be confirmed.');
}

/** All helper-history writers share one kernel lock. Never unlink its inode:
 * flock belongs to this open file description and the kernel releases it even
 * if this owner crashes. No stale-lock timeout supplies write permission.
 */
export function mutateHelperHistory(file,transform){
 const dir=path.dirname(file),lock=fs.openSync(file+'.mutation.lock',fs.constants.O_RDWR|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW,0o600);
 let temporary=null;
 try{
  if(!fs.fstatSync(lock).isFile())throw Error('Helper mutation lock is not a regular file.');
  execFileSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','pipe','pipe',lock],env:{PATH:'/usr/bin:/bin',LANG:'C'},timeout:5000});
  let rows=[],original;
  try{original=readHistory(file);if(original!==null)rows=JSON.parse(original);
    if(!Array.isArray(rows)||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Helper history is invalid.');
  }catch(error){error.helperHistoryReadFailed=true;throw error;}
  const result=transform(rows);
  if(!result||!Object.hasOwn(result,'next'))throw Error('Helper mutation has no exact disposition.');
  if(result.next===null){confirmHistory(file,original);return result.value;}
  if(!Array.isArray(result.next)||result.next.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Helper mutation is invalid.');
  const bytes=JSON.stringify(result.next,null,1);if(Buffer.byteLength(bytes)>4*1024*1024)throw Error('Helper history is too large.');
  temporary=`${file}.${process.pid}.${randomUUID()}.tmp`;
  const fd=fs.openSync(temporary,'wx',0o600);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  fs.renameSync(temporary,file);temporary=null;syncDirectory(dir);
  if(readHistory(file)!==bytes)throw Error('Helper mutation could not be confirmed.');
  return result.value;
 }finally{
  try{if(temporary)try{fs.unlinkSync(temporary);}catch(error){if(error.code!=='ENOENT')throw error;}}finally{fs.closeSync(lock);}
 }
}

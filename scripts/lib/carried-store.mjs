import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {withFileMutationLock} from './helper-history.mjs';

function read(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||stat.size>4*1024*1024)throw Error('Carried items must be a bounded regular file.');
  const buffer=Buffer.alloc(stat.size);let offset=0;
  while(offset<buffer.length){const count=fs.readSync(fd,buffer,offset,buffer.length-offset,offset);if(!count)throw Error('Carried items changed while reading.');offset+=count;}
  const after=fs.fstatSync(fd);
  if(fs.readSync(fd,Buffer.alloc(1),0,1,offset)!==0||after.size!==stat.size||after.ctimeMs!==stat.ctimeMs)throw Error('Carried items changed while reading.');
  return buffer.toString('utf8');
 }finally{fs.closeSync(fd);}
}

// Every supported carried-record writer uses this same stable kernel lock.
// Verification happens beforehand; its exact-byte CAS is checked before admission consumption.
export function mutateCarried(file,transform,options={}){
 return withFileMutationLock(file,()=>{
  const before=read(file);
  if(Object.hasOwn(options,'expectedBytes')&&before!==options.expectedBytes)throw Error('Carried items changed during verification; no archive written.');
  const rows=JSON.parse(before);
  if(!Array.isArray(rows)||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Carried items must be an array of records.');
  const result=transform(rows);
  if(!result||typeof result.changed!=='boolean'||typeof result.then==='function')throw Error('Carried mutation must return a synchronous exact disposition.');
  if(!result.changed)return result.value;
  const bytes=JSON.stringify(rows,null,2)+'\n';
  if(Buffer.byteLength(bytes)>4*1024*1024)throw Error('Carried items exceed the bounded store.');
  const temporary=`${file}.${process.pid}.${randomUUID()}.tmp`;
  try{
   const fd=fs.openSync(temporary,'wx',0o600);
   try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
   if(read(file)!==before)throw Error('Carried items changed during mutation; nothing overwritten.');
   fs.renameSync(temporary,file);
   const dir=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}
   if(read(file)!==bytes)throw Error('Carried mutation could not be confirmed.');
   return result.value;
  }finally{try{fs.unlinkSync(temporary);}catch(error){if(error.code!=='ENOENT')throw error;}}
 },{waitForWriter:true});
}

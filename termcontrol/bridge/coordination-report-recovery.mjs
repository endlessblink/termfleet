import fs from 'node:fs';
import crypto from 'node:crypto';
import {transcriptPath} from './adapters/codex.mjs';

const TAIL_BYTES=1024*1024, FINAL_BYTES=32*1024;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const refuse=()=>{throw new Error('The exact historical coordination result could not be verified.');};

/** Read one completed Codex final in a host-established chat window. No input,
 * cursor, source file, request status or provider state is changed here. */
export function recoverCoordinationFinal({sessionId,since,until}, {fileForSession=transcriptPath}={}) {
 if(!uuid.test(sessionId||'') || !Number.isSafeInteger(since) || !Number.isSafeInteger(until)
   || since<0 || until<=since || until-since>30*60*1000) refuse();
 const file=fileForSession({sessionId},{unique:true});if(!file)refuse();
 let fd;
 try {
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  const before=fs.fstatSync(fd);if(!before.isFile() || !before.size)refuse();
  const header=Buffer.alloc(Math.min(before.size,64*1024));
  const headerRead=fs.readSync(fd,header,0,header.length,0),headerEnd=header.subarray(0,headerRead).indexOf(10);
  if(headerEnd<0)refuse();
  const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(header.subarray(0,headerEnd)));
  if(meta?.type!=='session_meta' || meta.payload?.id!==sessionId)refuse();
  const offset=Math.max(0,before.size-TAIL_BYTES),buffer=Buffer.alloc(Math.min(before.size,TAIL_BYTES));
  let read=0;while(read<buffer.length){const n=fs.readSync(fd,buffer,read,buffer.length-read,offset+read);if(!n)refuse();read+=n;}
  const after=fs.fstatSync(fd);
  if(before.dev!==after.dev || before.ino!==after.ino || before.size!==after.size || before.mtimeMs!==after.mtimeMs || buffer.at(-1)!==10)refuse();
  let bytes=buffer;if(offset){const newline=bytes.indexOf(10);if(newline<0)refuse();bytes=bytes.subarray(newline+1);}
  const lines=new TextDecoder('utf-8',{fatal:true}).decode(bytes).split('\n').filter(Boolean);
  let started=null,completed=null,final=null;
  const selected=[];
  for(const line of lines){
   const record=JSON.parse(line),at=Date.parse(record?.timestamp);
   if(!Number.isFinite(at) || at<since || at>until)continue;
   selected.push(line);
   const p=record.payload;
   if(record.type==='event_msg' && p?.type==='task_started'){
    if(started || completed || !uuid.test(p.turn_id||''))refuse();
    started={turnId:p.turn_id,at};
   } else if(record.type==='event_msg' && p?.type==='task_complete'){
    if(!started || completed || p.turn_id!==started.turnId || at<started.at)refuse();
    completed={at,text:p.last_agent_message};
   } else if(record.type==='response_item' && p?.type==='message' && p.role==='assistant' && p.phase==='final_answer'){
    if(!Array.isArray(p.content))refuse();
    const parts=p.content.filter(part=>part?.type==='output_text').map(part=>part.text);
    if(parts.some(part=>typeof part!=='string'))refuse();
    const text=parts.join('\n');if(!text.trim())continue;
    if(!started || completed || final || Buffer.byteLength(text)>FINAL_BYTES)refuse();
    final={text,at};
   }
  }
  if(!started || !completed || !final || final.at<started.at || final.at>completed.at)refuse();
  if(completed.text!=null && (typeof completed.text!=='string' || completed.text!==final.text))refuse();
  return {text:final.text,since,finishedAt:completed.at,source:{provider:'codex',sessionId,turnId:started.turnId,
    startedAt:started.at,completedAt:completed.at,dev:String(before.dev),ino:String(before.ino),
    digest:crypto.createHash('sha256').update(selected.join('\n')+'\n').digest('hex')}};
 } catch {refuse();} finally {if(fd!==undefined)fs.closeSync(fd);}
}

// A saved reply can expose one regular result file in its own current workspace.
// Neither the URL nor the browser supplies filesystem authority.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Map([['.json','application/json'],['.txt','text/plain'],['.md','text/plain'],['.csv','text/csv'],['.pdf','application/pdf']]);
const ID = /^[a-zA-Z0-9-]{1,80}$/;
const digest = text => createHash('sha256').update(text).digest('hex');
const workspace = bot => { try { return digest(JSON.stringify([path.resolve(bot.cwd),fs.realpathSync(bot.cwd)])); } catch { return null; } };
const links = text => [...String(text).matchAll(/\[([^\]\n]+)\]\(\s*<?([^)\s>]+)>?\s*\)/g)];
function readFile(bot, raw, includeBytes = false) {
 let fd;
 try {
  if (!path.isAbsolute(bot?.cwd || '') || !raw || /[\x00-\x1f?#\\]/.test(raw) || /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('~')) return null;
  if (raw.split('/').includes('..')) return null;
  const root = fs.realpathSync(bot.cwd), relative = path.relative(path.resolve(bot.cwd),path.resolve(bot.cwd,raw));
  const candidate = path.resolve(root,relative);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const parts = relative.split(path.sep);
  if (parts.some(p=>p.startsWith('.') || /(?:credentials?|secrets?|tokens?|passwords?|auth)(?:[._-]|$)/i.test(p))) return null;
  const type = TYPES.get(path.extname(candidate).toLowerCase());if (!type) return null;
  let current=root;
  for(const part of parts){current=path.join(current,part);if(fs.lstatSync(current).isSymbolicLink())return null;}
  if(fs.realpathSync(candidate)!==candidate)return null;
  fd=fs.openSync(candidate,fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  const st=fs.fstatSync(fd), live=fs.statSync(candidate);
  if(!st.isFile() || st.size>MAX_BYTES || st.nlink!==1 || st.ino!==live.ino || st.dev!==live.dev || fs.realpathSync(`/proc/self/fd/${fd}`)!==candidate)return null;
  const result={name:path.basename(candidate),type};
  if(includeBytes){result.bytes=fs.readFileSync(fd);if(result.bytes.length>MAX_BYTES)return null;}
  return result;
 }catch{return null;}finally{if(fd!==undefined)fs.closeSync(fd);}
}
export function readBotArtifact(bot, messages, params) {
 if(!bot || !ID.test(bot.id || '') || !workspace(bot) || params.get('workspace')!==workspace(bot) || params.get('bot')!==bot.id || !ID.test(params.get('message') || '') || !/^(0|[1-9]\d{0,3})$/.test(params.get('link') || ''))return null;
 const rows=messages.filter(m=>m.id===params.get('message'));
 if(rows.length!==1 || rows[0].role!=='bot' || typeof rows[0].text!=='string' || digest(rows[0].text)!==params.get('revision'))return null;
 const link=links(rows[0].text)[Number(params.get('link'))];
 return link ? readFile(bot,link[2],true) : null;
}
export function projectBotArtifacts(bot,messages) {
 if(!ID.test(bot?.id || ''))return messages;
 return messages.map(row=>{
  if(row.role!=='bot' || !ID.test(row.id || '') || typeof row.text!=='string' || messages.filter(m=>m.id===row.id).length!==1)return row;
  let index=0,changed=false;
  const renderText=row.text.replace(/\[([^\]\n]+)\]\(\s*<?([^)\s>]+)>?\s*\)/g,(whole,label,raw)=>{
   const at=index++;if(!readFile(bot,raw))return whole;
   changed=true;const query=new URLSearchParams({bot:bot.id,message:row.id,link:String(at),revision:digest(row.text),workspace:workspace(bot)});
   return `[${label}](/api/bot-artifact?${query})`;
  });
  return changed ? {...row,renderText} : row;
 });
}

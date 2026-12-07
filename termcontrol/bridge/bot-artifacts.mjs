// A saved reply can expose one regular result file in its own current workspace.
// Neither the URL nor the browser supplies filesystem authority.
// S2.164: the bot's folder is only ever looked at by the folder-probe helper (bot-artifact-file.mjs runs there);
// this module reads its kept answers, so a bot folder that stops answering cannot stop the bridge.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { folders as sharedFolders } from './folder-probe.mjs';
const ID = /^[a-zA-Z0-9-]{1,80}$/;
const LINK = /\[([^\]\n]+)\]\(\s*<?([^)\s>]+)>?\s*\)/g;
const digest = text => createHash('sha256').update(text).digest('hex');
const workspace = (bot, folders) => { const f = folders.fact(bot.cwd); return f.state === 'ok' ? digest(JSON.stringify([path.resolve(bot.cwd), f.real])) : null; };
const links = text => [...String(text).matchAll(LINK)];
const usable = bot => path.isAbsolute(bot?.cwd || '');
const botRows = (messages) => messages.filter((row) => row.role === 'bot' && ID.test(row.id || '') && typeof row.text === 'string');

/** Lets the helper check, off the bridge's thread, the bot's folder and every result its replies link to. */
export async function learnBotArtifacts(bot, messages, { folders = sharedFolders } = {}) {
  if (!ID.test(bot?.id || '') || !usable(bot)) return;
  const cwd = path.resolve(bot.cwd);
  await folders.ask([{ op: 'fact', path: cwd }, ...botRows(messages).flatMap((row) => links(row.text).map((m) => ({ op: 'artifact', cwd, raw: m[2] })))]);
}

export async function readBotArtifact(bot, messages, params, { folders = sharedFolders } = {}) {
  if (bot && usable(bot)) await folders.learn([bot.cwd]);
  if(!bot || !ID.test(bot.id || '') || !workspace(bot, folders) || params.get('workspace')!==workspace(bot, folders) || params.get('bot')!==bot.id || !ID.test(params.get('message') || '') || !/^(0|[1-9]\d{0,3})$/.test(params.get('link') || ''))return null;
  const rows=messages.filter(m=>m.id===params.get('message'));
  if(rows.length!==1 || rows[0].role!=='bot' || typeof rows[0].text!=='string' || digest(rows[0].text)!==params.get('revision'))return null;
  const link=links(rows[0].text)[Number(params.get('link'))];
  if (!link) return null;
  const [found] = await folders.ask([{ op: 'artifact', cwd: path.resolve(bot.cwd), raw: link[2], bytes: true }]);
  return found?.bytes ? { name: found.name, type: found.type, bytes: Buffer.from(found.bytes, 'base64') } : null;
}

/** Rewrites links to saved results; reads only what learnBotArtifacts found (call it first). */
export function projectBotArtifacts(bot, messages, { folders = sharedFolders } = {}) {
  if(!ID.test(bot?.id || '') || !usable(bot))return messages;
  const cwd = path.resolve(bot.cwd);
  return messages.map(row=>{
    if(row.role!=='bot' || !ID.test(row.id || '') || typeof row.text!=='string' || messages.filter(m=>m.id===row.id).length!==1)return row;
    let index=0,changed=false;
    const renderText=row.text.replace(LINK,(whole,label,raw)=>{
      const at=index++;if(!folders.artifact(cwd,raw))return whole;
      changed=true;const query=new URLSearchParams({bot:bot.id,message:row.id,link:String(at),revision:digest(row.text),workspace:workspace(bot, folders)});
      return `[${label}](/api/bot-artifact?${query})`;
    });
    return changed ? {...row,renderText} : row;
  });
}

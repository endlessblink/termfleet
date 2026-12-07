import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { projectBotArtifacts, readBotArtifact, learnBotArtifacts } from '../bridge/bot-artifacts.mjs';
import { createFolderProbe } from '../bridge/folder-probe.mjs';

// S2.164: the bot's folder is looked at by the folder-probe helper, off the bridge's thread (the chat route runs
// learnBotArtifacts first); each step here uses a fresh probe so it sees the folder as it is now.
const project = async (bot, rows) => { const folders = createFolderProbe(); await learnBotArtifacts(bot, rows, { folders }); return projectBotArtifacts(bot, rows, { folders }); };
const read = (bot, rows, params) => readBotArtifact(bot, rows, params, { folders: createFolderProbe() });

test('saved bot Markdown results receive exact workspace-bound links; original transcript is unchanged',async t=>{
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'tf-artifacts-'));t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 fs.writeFileSync(path.join(cwd,'result.json'),'{"ok":true}\n');
 const bot={id:'bot123',cwd}, row={id:'reply123',role:'bot',text:`[Result](result.json) [absolute](${cwd}/result.json) [outside](${cwd}-proof.json)`};
 const [p]=await project(bot,[row]);assert.equal(row.renderText,undefined);assert.equal(p.text,row.text);
 const matches=[...p.renderText.matchAll(/\]\((\/api\/bot-artifact\?[^)]+)\)/g)];assert.equal(matches.length,2);
 for(const m of matches){const u=new URL(m[1],'http://private.test');const r=await read(bot,[row],u.searchParams);assert.equal(r.bytes.toString(),'{"ok":true}\n');assert.equal(r.name,'result.json');}
 const u=new URL(matches[0][1],'http://private.test');assert.equal(await read(bot,[{...row,text:row.text+' changed'}],u.searchParams),null);
 assert.equal(await read(bot,[row,row],u.searchParams),null);assert.equal(await read({...bot,id:'other'},[row],u.searchParams),null);
});
test('outside, symlink, hidden, secret, traversal, unsafe type and missing paths never become downloadable',async t=>{
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'tf-artifacts-'));t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 fs.writeFileSync(path.join(cwd,'ok.txt'),'okay');fs.writeFileSync(path.join(cwd,'credentials.json'),'private');fs.writeFileSync(path.join(cwd,'page.html'),'<script>bad()</script>');fs.mkdirSync(path.join(cwd,'.hidden'));fs.writeFileSync(path.join(cwd,'.hidden','x.txt'),'private');fs.symlinkSync(path.join(cwd,'ok.txt'),path.join(cwd,'alias.txt'));
 const row={id:'reply123',role:'bot',text:'[a](../out.txt) [b](alias.txt) [c](.hidden/x.txt) [d](credentials.json) [e](page.html) [f](missing.txt) [g](https://public.test/result.json) [h](file:///etc/passwd)'};
 assert.equal((await project({id:'bot123',cwd},[row]))[0].renderText,undefined);
 assert.equal((await project({id:'bot123',cwd},[{...row,role:'operator',text:'[x](ok.txt)'}]))[0].renderText,undefined);
});
test('download rechecks current workspace, link file, size and saved revision instead of trusting the projected URL',async t=>{
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'tf-artifacts-'));t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));fs.writeFileSync(path.join(cwd,'result.txt'),'result');
 const bot={id:'bot123',cwd},row={id:'reply123',role:'bot',text:'[result](result.txt)'};const rendered=(await project(bot,[row]))[0].renderText;const params=new URL(rendered.match(/\]\(([^)]+)\)/)[1],'http://private.test').searchParams;
 assert.ok(await read(bot,[row],params));fs.renameSync(path.join(cwd,'result.txt'),path.join(cwd,'other.txt'));fs.symlinkSync(path.join(cwd,'other.txt'),path.join(cwd,'result.txt'));assert.equal(await read(bot,[row],params),null);
 fs.unlinkSync(path.join(cwd,'result.txt'));fs.writeFileSync(path.join(cwd,'result.txt'),Buffer.alloc(5*1024*1024+1));assert.equal(await read(bot,[row],params),null);assert.equal((await project(bot,[row]))[0].renderText,undefined);
 assert.equal(await read({...bot,cwd:path.join(cwd,'absent')},[row],params),null);assert.equal(await read(bot,[{...row,role:'event'}],params),null);
 params.set('link','../0');assert.equal(await read(bot,[row],params),null);
});
test('S2.164: a bot folder whose drive does not answer gives no links and no download, and nothing waits on it',async()=>{
 const folders=createFolderProbe({timeoutMs:200,startMs:0,run:()=>new Promise(()=>{}),mounts:()=>['/stuck-drive','/']});
 const bot={id:'bot123',cwd:'/stuck-drive/book'},row={id:'reply123',role:'bot',text:'[result](result.txt)'};
 const t0=Date.now();await learnBotArtifacts(bot,[row],{folders});assert.ok(Date.now()-t0<2000,'gives up after the time limit');
 assert.equal(projectBotArtifacts(bot,[row],{folders})[0].renderText,undefined);
 const t1=Date.now();assert.equal(await readBotArtifact(bot,[row],new URLSearchParams({bot:'bot123'}),{folders}),null);assert.ok(Date.now()-t1<100,'a drive known as not answering is not asked again');
});

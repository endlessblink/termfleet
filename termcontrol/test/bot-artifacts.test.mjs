import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { projectBotArtifacts, readBotArtifact } from '../bridge/bot-artifacts.mjs';

test('saved bot Markdown results receive exact workspace-bound links; original transcript is unchanged',t=>{
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'tf-artifacts-'));t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 fs.writeFileSync(path.join(cwd,'result.json'),'{"ok":true}\n');
 const bot={id:'bot123',cwd}, row={id:'reply123',role:'bot',text:`[Result](result.json) [absolute](${cwd}/result.json) [outside](${cwd}-proof.json)`};
 const [p]=projectBotArtifacts(bot,[row]);assert.equal(row.renderText,undefined);assert.equal(p.text,row.text);
 const matches=[...p.renderText.matchAll(/\]\((\/api\/bot-artifact\?[^)]+)\)/g)];assert.equal(matches.length,2);
 for(const m of matches){const u=new URL(m[1],'http://private.test');const r=readBotArtifact(bot,[row],u.searchParams);assert.equal(r.bytes.toString(),'{"ok":true}\n');assert.equal(r.name,'result.json');}
 const u=new URL(matches[0][1],'http://private.test');assert.equal(readBotArtifact(bot,[{...row,text:row.text+' changed'}],u.searchParams),null);
 assert.equal(readBotArtifact(bot,[row,row],u.searchParams),null);assert.equal(readBotArtifact({...bot,id:'other'},[row],u.searchParams),null);
});
test('outside, symlink, hidden, secret, traversal, unsafe type and missing paths never become downloadable',t=>{
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'tf-artifacts-'));t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 fs.writeFileSync(path.join(cwd,'ok.txt'),'okay');fs.writeFileSync(path.join(cwd,'credentials.json'),'private');fs.writeFileSync(path.join(cwd,'page.html'),'<script>bad()</script>');fs.mkdirSync(path.join(cwd,'.hidden'));fs.writeFileSync(path.join(cwd,'.hidden','x.txt'),'private');fs.symlinkSync(path.join(cwd,'ok.txt'),path.join(cwd,'alias.txt'));
 const row={id:'reply123',role:'bot',text:'[a](../out.txt) [b](alias.txt) [c](.hidden/x.txt) [d](credentials.json) [e](page.html) [f](missing.txt) [g](https://public.test/result.json) [h](file:///etc/passwd)'};
 assert.equal(projectBotArtifacts({id:'bot123',cwd},[row])[0].renderText,undefined);
 assert.equal(projectBotArtifacts({id:'bot123',cwd},[{...row,role:'operator',text:'[x](ok.txt)'}])[0].renderText,undefined);
});
test('download rechecks current workspace, link file, size and saved revision instead of trusting the projected URL',t=>{
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'tf-artifacts-'));t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));fs.writeFileSync(path.join(cwd,'result.txt'),'result');
 const bot={id:'bot123',cwd},row={id:'reply123',role:'bot',text:'[result](result.txt)'};const rendered=projectBotArtifacts(bot,[row])[0].renderText;const params=new URL(rendered.match(/\]\(([^)]+)\)/)[1],'http://private.test').searchParams;
 assert.ok(readBotArtifact(bot,[row],params));fs.renameSync(path.join(cwd,'result.txt'),path.join(cwd,'other.txt'));fs.symlinkSync(path.join(cwd,'other.txt'),path.join(cwd,'result.txt'));assert.equal(readBotArtifact(bot,[row],params),null);
 fs.unlinkSync(path.join(cwd,'result.txt'));fs.writeFileSync(path.join(cwd,'result.txt'),Buffer.alloc(5*1024*1024+1));assert.equal(readBotArtifact(bot,[row],params),null);assert.equal(projectBotArtifacts(bot,[row])[0].renderText,undefined);
 assert.equal(readBotArtifact({...bot,cwd:path.join(cwd,'absent')},[row],params),null);assert.equal(readBotArtifact(bot,[{...row,role:'event'}],params),null);
 params.set('link','../0');assert.equal(readBotArtifact(bot,[row],params),null);
});

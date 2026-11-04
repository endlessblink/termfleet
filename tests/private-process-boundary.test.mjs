import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { privateProcessSpec,privateHomeMounted,privateProcessEnvironment } from '../scripts/lib/private-process-boundary.mjs';

test('unit environment contains private paths without imposing bridge policies',()=>{
  const root=fs.mkdtempSync('/tmp/tf-neutral-');
  try {
    const env=privateProcessEnvironment(root);
    assert.deepEqual(Object.keys(env).sort(),['HOME','LANG','PATH','TMPDIR','XDG_CACHE_HOME','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_RUNTIME_DIR'].sort());
    assert.equal(env.HOME,root+'/home');
    assert.equal(env.XDG_RUNTIME_DIR,root+'/runtime');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('environment construction has no effects through an outside home symlink',()=>{
  const root=fs.mkdtempSync('/tmp/tf-env-link-'),outside=fs.mkdtempSync('/tmp/tf-env-outside-');
  try {
    fs.symlinkSync(outside,root+'/home');
    const before=fs.readdirSync(outside);
    const env=privateProcessEnvironment(root);
    assert.equal(env.HOME,root+'/home');
    assert.deepEqual(fs.readdirSync(outside),before,'pure environment construction creates no outside paths');
    assert.throws(()=>privateProcessSpec(process.execPath,[],{root,env}),/Private home/);
    assert.deepEqual(fs.readdirSync(outside),before,'refusal also precedes any outside filesystem effect');
  } finally {fs.rmSync(root,{recursive:true,force:true});fs.rmSync(outside,{recursive:true,force:true});}
});

test('nested private move and scenario retain installed browser discovery', {timeout:60000},()=>{
  const root=fs.mkdtempSync('/tmp/tf-nested-');
  try {
    const env=privateProcessEnvironment(root);
    const spec=privateProcessSpec(process.execPath,['--test','tests/private-scenario-isolation.test.mjs','tests/private-caller-isolation.test.mjs'],{root,env});
    const result=spawnSync(spec.command,spec.args,{...spec.options,stdio:'pipe',encoding:'utf8',timeout:50000});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
    assert.match(result.stdout,/# pass 2\b/);
    assert.match(result.stdout,/# skipped 0\b/);
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('an inherited symlink cannot counterfeit private home admission',()=>{
  const root=fs.mkdtempSync('/tmp/tf-boundary-link-');
  try {
    fs.symlinkSync(os.userInfo().homedir,root+'/home');
    assert.equal(privateHomeMounted(root+'/home'),false);
    assert.throws(()=>privateProcessSpec(process.execPath,[],{root,env:{}}),/Private home/);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});

test('invalid private home refuses before creating a directory',()=>{
  const root=fs.mkdtempSync('/tmp/tf-boundary-invalid-'),other=fs.mkdtempSync('/tmp/tf-boundary-other-');
  try {
    assert.throws(()=>privateProcessSpec(process.execPath,[],{root,home:other+'/must-not-exist',env:{}}),/Private home/);
    assert.equal(fs.existsSync(other+'/must-not-exist'),false);
  } finally {fs.rmSync(root,{recursive:true,force:true});fs.rmSync(other,{recursive:true,force:true});}
});

test('private process physically replaces OS home and keeps its own loopback', () => {
  const root = fs.mkdtempSync('/tmp/tf-boundary-');
  try {
    const probe = root + '/probe.mjs';
    fs.writeFileSync(probe, `import fs from 'node:fs';import os from 'node:os';import http from 'node:http';import assert from 'node:assert/strict';
const a=fs.statSync(os.userInfo().homedir),b=fs.statSync(process.env.HOME);assert.equal(a.dev,b.dev);assert.equal(a.ino,b.ino);
const server=http.createServer((q,r)=>r.end('private'));await new Promise(r=>server.listen(0,'127.0.0.1',r));assert.equal(await(await fetch('http://127.0.0.1:'+server.address().port)).text(),'private');server.close();console.log('private-home-and-loopback');`);
    const spec = privateProcessSpec(process.execPath, [probe], { root, env: { PATH: '/usr/bin:/bin', HOME: root + '/home' } });
    const result = spawnSync(spec.command, spec.args, { ...spec.options, stdio: 'pipe', encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /private-home-and-loopback/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

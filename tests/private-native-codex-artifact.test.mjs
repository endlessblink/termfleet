import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PRIVATE_NATIVE_CODEX_PATH, privateProcessSpec, privateProcessEnvironment } from '../scripts/lib/private-process-boundary.mjs';
const codeModeHost = path.join(path.dirname(PRIVATE_NATIVE_CODEX_PATH), 'codex-code-mode-host');

function fixture(t) {
  const root = fs.mkdtempSync('/tmp/tf-native-artifact-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function runProbe(root, source, nativeCodexArtifact) {
  const probe = path.join(root, 'probe.mjs'); fs.writeFileSync(probe, source);
  const env = privateProcessEnvironment(root);
  const options = { root, env };
  if (nativeCodexArtifact !== undefined) options.nativeCodexArtifact = nativeCodexArtifact;
  const spec = privateProcessSpec(process.execPath, [probe], options);
  assert.equal(spec.options.env.PATH, env.PATH);
  const result = spawnSync(spec.command, spec.args, { ...spec.options, stdio: 'pipe', encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr);
  return { spec, result };
}

test('private process keeps installed Codex hidden unless explicitly opted in', t => {
  const root = fixture(t);
  const { spec } = runProbe(root, `import fs from 'node:fs';import assert from 'node:assert/strict';
assert.equal(fs.existsSync(${JSON.stringify(PRIVATE_NATIVE_CODEX_PATH)}),false);
assert.equal(fs.existsSync(${JSON.stringify(codeModeHost)}),false);
console.log('default-artifact-hidden');`);
  assert.ok(!spec.args.includes(PRIVATE_NATIVE_CODEX_PATH));
  assert.equal(fs.readdirSync(root).some(name => name.startsWith('.native-codex-')), false);
  assert.throws(() => privateProcessSpec(process.execPath, [], { root, env: {}, nativeCodexArtifact: 'true' }), /boolean opt-in/);
});

test('opted-in native executable runs read-only while host auth and sibling artifacts stay hidden', t => {
  const root = fixture(t), nativeDirectory = path.dirname(PRIVATE_NATIVE_CODEX_PATH);
  const { spec, result } = runProbe(root, `import fs from 'node:fs';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
const binary=${JSON.stringify(PRIVATE_NATIVE_CODEX_PATH)};
const result=spawnSync(binary,['--version'],{encoding:'utf8',timeout:5000});
assert.equal(result.status,0);assert.match(result.stdout,/codex-cli 0\\.172\\.0/);
for(const name of ['/home/endlessblink/.codex/auth.json','/home/endlessblink/.codex/config.toml','/home/endlessblink/.npm-global/lib/node_modules/@openai/codex/package.json',process.env.HOME+'/.codex/auth.json']) assert.equal(fs.existsSync(name),false);
assert.deepEqual(fs.readdirSync(${JSON.stringify(nativeDirectory)}).sort(),['codex','codex-code-mode-host']);
for(const executable of [binary,${JSON.stringify(codeModeHost)}]){let fd;try{fd=fs.openSync(executable,fs.constants.O_WRONLY);assert.fail('Executable must be read-only');}catch(error){assert.ok(['EROFS','EACCES','EPERM'].includes(error.code));}finally{if(fd!==undefined)fs.closeSync(fd);}}
const sourceDirs=fs.readdirSync(${JSON.stringify(root)}).filter(name=>name.startsWith('.native-codex-'));
assert.equal(sourceDirs.length,2);for(const sourceDir of sourceDirs)assert.deepEqual(fs.readdirSync(${JSON.stringify(root)}+'/'+sourceDir),[]);
const descendant=spawnSync(process.execPath,['-e',"require('node:assert/strict').equal(require('node:fs').existsSync('/home/endlessblink/.codex/auth.json'),false)"],{encoding:'utf8'});assert.equal(descendant.status,0);
console.log('pinned-native-read-only-private-home');`, true);
  assert.match(result.stdout, /pinned-native-read-only-private-home/);
  assert.equal(spec.args.filter(value => value === PRIVATE_NATIVE_CODEX_PATH).length, 1);
  const mountIndex = spec.args.indexOf(PRIVATE_NATIVE_CODEX_PATH);
  assert.equal(spec.args[mountIndex - 2], '--ro-bind');
  const hostIndex = spec.args.indexOf(codeModeHost);
  assert.equal(spec.args[hostIndex - 2], '--ro-bind');
  assert.equal(spec.args[hostIndex + 1], '--tmpfs');
});

test('an executable substitution fails the fixed digest before any native execution', t => {
  const root = fixture(t), substitute = path.join(root, 'substitute');
  fs.writeFileSync(substitute, '#!/bin/sh\nexit 0\n', { mode: 0o500 });
  const probe = path.join(root, 'mismatch.mjs');
  const moduleUrl = new URL('../scripts/lib/private-process-boundary.mjs', import.meta.url).href;
  fs.writeFileSync(probe, `import fs from 'node:fs';import assert from 'node:assert/strict';
import {privateProcessSpec,privateProcessEnvironment} from ${JSON.stringify(moduleUrl)};
const root=fs.mkdtempSync('/tmp/tf-native-mismatch-');
try{assert.throws(()=>privateProcessSpec(process.execPath,[],{root,env:privateProcessEnvironment(root),nativeCodexArtifact:true}),/Pinned native Codex executable is unavailable or changed/);
assert.equal(fs.readdirSync(root).some(name=>name.startsWith('.native-codex-')),false);console.log('changed-artifact-refused');}
finally{fs.rmSync(root,{recursive:true,force:true});}`);
  const spec = privateProcessSpec(process.execPath, [probe], { root, env: privateProcessEnvironment(root) });
  // Synthetic negative control in this disposable namespace only; no installed
  // executable or production boundary option is modified.
  spec.args.splice(spec.args.indexOf('--proc'), 0, '--ro-bind', substitute, PRIVATE_NATIVE_CODEX_PATH);
  const result = spawnSync(spec.command, spec.args, { ...spec.options, stdio: 'pipe', encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /changed-artifact-refused/);
});

// Noam 2026-11-02 (structural plan step 0b, S2.19): a ship stops on the first failed check; there is no hand-made chain to get wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runSteps } from '../../scripts/lib/ship-safe.mjs';
import { featureOn } from '../bridge/rollout.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

test('clean-tree ship guard refuses dirty issue evidence without discarding it', async t => {
  const { inspectShipTree } = await import('../../scripts/lib/ship-safe.mjs');
  const root = mkdtempSync(join(tmpdir(), 'ship-clean-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => { const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr); };
  git('init'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test');
  mkdirSync(join(root, 'docs')); const file = join(root, 'docs', 'issue-registry.json');
  mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
  for (const relative of ['ship-safe.mjs', 'lib/ship-safe.mjs']) {
    writeFileSync(join(root, 'scripts', relative), readFileSync(new URL(`../../scripts/${relative}`, import.meta.url)));
  }
  writeFileSync(file, 'original evidence'); git('add', '.'); git('commit', '-m', 'baseline');
  assert.equal(inspectShipTree(root).ok, true);
  writeFileSync(file, 'new proof must survive');
  const result = inspectShipTree(root);
  assert.equal(result.ok, false);
  const command = spawnSync(process.execPath, [join(root, 'scripts', 'ship-safe.mjs'), 'a-regression.test.mjs'], { encoding: 'utf8' });
  assert.equal(command.status, 1);
  assert.match(command.stderr, /STOPPED at "clean tree"/);
  assert.equal(readFileSync(file, 'utf8'), 'new proof must survive');
});
test('clean-tree ship guard also refuses untracked code and unreadable repositories', async t => {
  const { inspectShipTree } = await import('../../scripts/lib/ship-safe.mjs');
  const root = mkdtempSync(join(tmpdir(), 'ship-untracked-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  spawnSync('git', ['init', root]);
  writeFileSync(join(root, 'new-code.mjs'), 'unfinished');
  assert.equal(inspectShipTree(root).ok, false);
  assert.equal(inspectShipTree(join(root, 'missing')).ok, false);
});

test('ship CLI verifies each named regression separately and stops before every later operation on failure', t => {
  const root = mkdtempSync(join(tmpdir(), 'ship-arguments-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo'), callsFile = join(root, 'calls.jsonl');
  mkdirSync(join(repo, 'scripts/lib'), { recursive: true });
  for (const relative of ['ship-safe.mjs', 'lib/ship-safe.mjs']) writeFileSync(join(repo, 'scripts', relative), readFileSync(new URL(`../../scripts/${relative}`, import.meta.url)));
  const stub = `import fs from 'node:fs';
fs.appendFileSync(process.env.SHIP_TEST_CALLS, JSON.stringify({script:process.argv[1].split('/').at(-1),args:process.argv.slice(2)})+'\\n');
if(process.argv[2]===process.env.SHIP_TEST_FAILURE) process.exit(1);
`;
  for (const name of ['verify-fix.mjs', 'private-check.mjs', 'tf-release.mjs']) writeFileSync(join(repo, 'scripts', name), stub);
  for (const args of [['init'], ['config','user.email','fixture@example.invalid'], ['config','user.name','Fixture'], ['add','.'], ['commit','-qm','fixture']]) {
    const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'}); assert.equal(result.status,0,result.stderr);
  }
  const tests = ['one.test.mjs','two.test.mjs','three.test.mjs'];
  const env = {...process.env,SHIP_TEST_CALLS:callsFile,SHIP_TEST_FAILURE:'two.test.mjs'};
  const run=()=>spawnSync(process.execPath,[join(repo,'scripts/ship-safe.mjs'),...tests],{env,encoding:'utf8'});
  const failed=run();
  assert.equal(failed.status,1,failed.stdout+failed.stderr);
  const calls=()=>readFileSync(callsFile,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(calls(),[
    {script:'verify-fix.mjs',args:['one.test.mjs']},
    {script:'verify-fix.mjs',args:['two.test.mjs']},
  ]);
  writeFileSync(callsFile,''); env.SHIP_TEST_FAILURE='';
  const succeeded=run(); assert.equal(succeeded.status,0,succeeded.stderr);
  assert.deepEqual(calls(),[
    ...tests.map(test=>({script:'verify-fix.mjs',args:[test]})),
    {script:'private-check.mjs',args:[]},
    {script:'tf-release.mjs',args:['ship','--yes']},
  ]);
});

test('the ship stops at the first failed step and never reaches the ship step', () => {
  const ran = [];
  const steps = [['verify', () => { ran.push('verify'); return 0; }], ['private-check', () => { ran.push('private-check'); return 1; }], ['ship', () => { ran.push('ship'); return 0; }]];
  const result = runSteps(steps);
  assert.deepEqual(ran, ['verify', 'private-check']);
  assert.equal(result.ok, false); assert.equal(result.failedAt, 'private-check');
  assert.equal(runSteps([['a', () => 0], ['ship', () => 0]]).ok, true);
});
test('a new behaviour is on for its canary bot only until promoted; unknown features stay on (nothing existing changes)', () => {
  const table = { newThing: { canary: ['bot-1'], promoted: false }, oldThing: { canary: [], promoted: true } };
  assert.equal(featureOn('newThing', { id: 'bot-1' }, table), true);
  assert.equal(featureOn('newThing', { id: 'bot-2' }, table), false);
  assert.equal(featureOn('oldThing', { id: 'bot-2' }, table), true);
  assert.equal(featureOn('neverListed', { id: 'bot-2' }, table), true);
});

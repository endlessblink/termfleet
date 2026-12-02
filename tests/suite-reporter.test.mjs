import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import reporter from '../scripts/lib/suite-reporter.mjs';
import { suiteResults, judgeSuite, REPORTER } from '../scripts/lib/suite-gate.mjs';
import { privateProcessEnvironment, privateProcessSpec } from '../scripts/lib/private-process-boundary.mjs';

test('native reporter preserves assertion and uncaught failures inside the private boundary', () => {
  const root = fs.mkdtempSync('/tmp/tf-reporter-');
  try {
    const file = root + '/synthetic.test.mjs';
    fs.writeFileSync(file, `import test from 'node:test';import assert from 'node:assert/strict';
test('assertion fixture',()=>assert.equal(1,2,'fixture mismatch'));
test('uncaught fixture',async()=>{setTimeout(()=>{throw Error('fixture asynchronous failure');},5);await new Promise(r=>setTimeout(r,30));});
test('passing fixture',()=>{});
test('late fixture',()=>{setTimeout(()=>{throw Error('fixture late failure');},50);});
`);
    const spec = privateProcessSpec(process.execPath, ['--test', '--test-reporter='+REPORTER, file], { root, env: privateProcessEnvironment(root) });
    const run = spawnSync(spec.command, spec.args, { ...spec.options, stdio: 'pipe', encoding: 'utf8', timeout: 15000 });
    assert.equal(run.status, 1, run.stderr);
    const rows = run.stdout.trim().split('\n').map(line=>JSON.parse(line));
    const failed = rows.find(row=>row.test==='assertion fixture');
    assert.equal(failed.result, 'fail');
    assert.match(JSON.stringify(failed.diagnostic), /fixture mismatch/);
    assert.match(JSON.stringify(failed.diagnostic), /ERR_ASSERTION/);
    assert.ok(failed.diagnostic.location.line > 0);
    assert.match(JSON.stringify(rows.find(row=>row.test==='uncaught fixture').diagnostic), /fixture asynchronous failure/);
    assert.ok(rows.some(row=>row.kind==='diagnostic' && /fixture late failure/.test(row.diagnostic.message)));
    const original = rows.filter(row=>row.result).map(({ diagnostic, ...rest })=>JSON.stringify(rest)).join('\n');
    assert.deepEqual(suiteResults(run.stdout), suiteResults(original));
    assert.deepEqual(judgeSuite(suiteResults(run.stdout), []), judgeSuite(suiteResults(original), []));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('reporter bounds diagnostics and omits source dumps and secret-like values', async () => {
  const message = 'token=private-marker Authorization: Bearer bearer-marker\nInput:\n'+'private-source'.repeat(10000);
  const event = { type: 'test:fail', data: {file: process.cwd()+'/tests/fake.test.mjs', name:'sanitization fixture',line:2,column:3,
    details:{error:{message,code:'ERR_ASSERTION',actual:'actual-private-marker',expected:'expected-private-marker',cause:{message:'password=secret-marker'}}}}};
  let output=''; for await (const line of reporter([event])) output+=line;
  assert.ok(output.length < 3000);
  assert.doesNotMatch(output,/private-marker|bearer-marker|private-source|secret-marker/);
  assert.equal(JSON.parse(output).diagnostic.location.line,2);
});

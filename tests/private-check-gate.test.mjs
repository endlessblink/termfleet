import test from 'node:test';
import assert from 'node:assert/strict';
import { privateCheckDecision, touched, PRIVATE_CHECK_TESTS, PRIVATE_MOVE_STEPS, RELEASE_SAFETY_ROWS, releaseSafetyRecipe } from '../scripts/lib/private-check-gate.mjs';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
// The stored list's checksum, computed here (as suite-gate.mjs does) so this file also runs against a release from before the list.
const knownFailures = (() => { try { return createHash('sha256').update(JSON.stringify(JSON.parse(fs.readFileSync(new URL('../scripts/lib/suite-baseline.json', import.meta.url), 'utf8')))).digest('hex'); } catch { return 'a'.repeat(64); } })();

test('protected files need a marker for this commit; others do not', () => {
  assert.equal(privateCheckDecision({ changedFiles: ['docs/README.md'], headSha: 'abc', exists: () => false }).ok, true);
  const refused = privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs', 'README.md'], headSha: 'abc', exists: () => false });
  assert.equal(refused.ok, false); assert.deepEqual(refused.files, ['termcontrol/bridge/bots.mjs']);
  assert.equal(privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: 'abc', exists: () => true }).ok, false);
  assert.deepEqual(touched(['scripts/lib/provider-launch-policy.mjs', 'termcontrol/core/writer.mjs', 'docs/x.md']).length, 2);
});
const head = 'a'.repeat(40);
const unit = { exitCode: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n' };
const stdout = `${PRIVATE_MOVE_STEPS.map(step => `ok   ${step}\n`).join('')}Private move check passed on ${head.slice(0, 10)}.\n`;
const receipt = () => ({ version: 1, kind: 'termfleet-private-check', head, at: new Date().toISOString(),
  scope: 'isolated-fake-provider', tests: PRIVATE_CHECK_TESTS, unit, safety:releaseSafetyRecipe(),
  moves: [{ botId: '92e6640f5c55', exitCode: 0, stdout }, { botId: '6986898abbcb', exitCode: 0, stdout }],
  sendCheck: { exitCode: 0, steps: 13, notes: [] },
  suite: { ok: true, tests: 3700, failing: 40, baselineSha256: knownFailures, baselineCount: 40, rerun: 0, reasons: [] },
  rehearsal: { policy: 'ratchet-v1', liveRelease: '/x/unify-live', head: { 'replaced-helper': 3 }, live: { 'replaced-helper': 5, silent: 2 } } });

test('a move receipt missing any single step of the check is refused', () => {
  for (const step of PRIVATE_MOVE_STEPS) {
    const value = receipt(); value.moves = [value.moves[0], { ...value.moves[1], stdout: stdout.replace(`ok   ${step}\n`, '') }];
    assert.equal(privateCheckDecision({ changedFiles: ['termcontrol/core/writer.mjs'], headSha: head, read: () => JSON.stringify(value) }).ok, false, step);
  }
});

test('structural continuity families cannot be omitted from canonical release admission', () => {
  const required=[
    'termcontrol/test/carried-writers.test.mjs',
    'termcontrol/test/proof-sweep-concurrency.test.mjs',
    'tests/terminal-owner-browser.test.mjs',
    'termcontrol/test/owner-exclusive-cli.test.mjs',
    'termcontrol/test/owner-exclusive-launch-http.test.mjs',
    'termcontrol/test/owner-exclusive-launch.test.mjs',
    'tests/private-check-gate.test.mjs',
    'termcontrol/test/completion-observation.test.mjs',
    'termcontrol/test/helper-completion-observer.test.mjs',
    'termcontrol/test/helper-completion-observer31.test.mjs',
    'termcontrol/test/helper-completion-offline.test.mjs',
    'termcontrol/test/owner-follow-completion.test.mjs',
    'termcontrol/test/plan-completion.test.mjs',
    'termcontrol/test/plan-progress-completion.test.mjs',
    'termcontrol/test/native-plan-projection.test.mjs',
    'termcontrol/test/liveness-projection.test.mjs',
    'termcontrol/test/provider-presence.test.mjs',
    'termcontrol/test/owner-report-intent.test.mjs',
    'termcontrol/test/owner-report-dispatcher.test.mjs',
    'termcontrol/test/owner-report-client.test.mjs',
    'termcontrol/test/owner-report-server.test.mjs',
    'termcontrol/test/agent-input-boundary.test.mjs',
    'termcontrol/test/team-send-presence.test.mjs',
    'termcontrol/test/owner-child-report-admission.test.mjs',
    'termcontrol/test/owner-checked-report.test.mjs',
    'termcontrol/test/closing-reply.test.mjs',
    'termcontrol/test/owner-launch-source-locks.test.mjs',
    'termcontrol/test/workspace-maintenance-locks.test.mjs',
     'termcontrol/test/owner-launch-profile.test.mjs',
     'termcontrol/test/owner-report-diagnostics.test.mjs',
     'termcontrol/test/owner-report-diagnostics-ui.test.mjs',
    'termcontrol/test/owner-report-recovery.test.mjs',
    'termcontrol/test/progress-publication.test.mjs',
    'termcontrol/test/progress-tick.test.mjs',
    'termcontrol/test/bot-progress.test.mjs',
    'termcontrol/test/bot-progress-server.test.mjs',
  ];
  for(const file of required) {
    assert.ok(PRIVATE_CHECK_TESTS.includes(file),`canonical admission must execute ${file}`);
    assert.ok(RELEASE_SAFETY_ROWS.some(row=>row.tests.includes(file)),`missing executable safety row for ${file}`);
    const omitted=PRIVATE_CHECK_TESTS.filter(candidate=>candidate!==file);
    assert.equal(releaseSafetyRecipe(RELEASE_SAFETY_ROWS,omitted),null,`omitted family must invalidate recipe: ${file}`);
    assert.equal(privateCheckDecision({changedFiles:['termcontrol/bridge/bots.mjs'],headSha:head,
      read:()=>JSON.stringify({...receipt(),tests:omitted})}).ok,false,`omitted family must invalidate receipt: ${file}`);
  }
});
test('protected release requires parsed same-revision complete private evidence', () => {
  const decide = value => privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: head, read: () => JSON.stringify(value) });
  assert.equal(decide(receipt()).ok, true);
  for (const value of [{}, { ...receipt(), head: 'b'.repeat(40) }, { ...receipt(), scope: 'production' },
    { ...receipt(), unit: { passed: true, passCount: 0, failCount: 0 } },
    { ...receipt(), unit: { passed: true, passCount: 1, failCount: 1 } },
    { ...receipt(), unit: { ...unit, stdout: unit.stdout.replace('# fail 0', '# fail 1') } },
    { ...receipt(), safety: {...releaseSafetyRecipe(),recipeSha256:'b'.repeat(64)} },
    { ...receipt(), safety: {...releaseSafetyRecipe(),checkedRows:[]} },
    { ...receipt(), unit: { ...unit, stdout: unit.stdout.replace('# tests 1','# tests 2').replace('# skipped 0','# skipped 1') } },
    { ...receipt(), tests: [] },
    { ...receipt(), moves: [{ botId: '92e6640f5c55', passed: true }] },
    // The real send into a terminal (manager, 26 Nov): missing, failed or cut short, nothing ships.
    { ...receipt(), sendCheck: undefined },
    { ...receipt(), sendCheck: { exitCode: 1, steps: 13, notes: [] } },
    { ...receipt(), sendCheck: { exitCode: 0, steps: 4, notes: [] } },
    { ...receipt(), moves: [{ botId: '92e6640f5c55', passed: false }, { botId: '6986898abbcb', passed: true }] },
    // The real-use rehearsal (S1.7): missing, or with any failed verdict, nothing ships.
    { ...receipt(), rehearsal: undefined },
    // The whole suite (S1.7): missing, failed, or judged against another list of known failures, nothing ships.
    { ...receipt(), suite: undefined },
    { ...receipt(), suite: { ...receipt().suite, ok: false } },
    { ...receipt(), suite: { ...receipt().suite, baselineSha256: 'b'.repeat(64) } },
    { ...receipt(), rehearsal: { ...receipt().rehearsal, head: { 'replaced-helper': 6 } } },
    { ...receipt(), rehearsal: { ...receipt().rehearsal, head: { 'unasked-work': 1 }, live: { 'unasked-work': 4 } } },
    // S1.7: a status reply that no entry owed must be zero, not only fewer than live.
    { ...receipt(), rehearsal: { ...receipt().rehearsal, head: { 'repeated-status': 1 }, live: { 'repeated-status': 120 } } },
    { ...receipt(), rehearsal: { ...receipt().rehearsal, policy: 'none' } }]) assert.equal(decide(value).ok, false);
  assert.equal(privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: head, read: () => '{bad json' }).ok, false);
});


test('the gate refuses to start when the machine is starved (CPU or disk pressure), plainly, and always runs gently (manager, 26 Nov)', async () => {
  const gate = await import('../scripts/lib/private-check-gate.mjs');
  assert.equal(typeof gate.pressureRefusal, 'function', 'the gate reads pressure before it starts');
  assert.deepEqual({ ...gate.GATE_PRESSURE }, { cpuSome: 25, ioFull: 30 });
  assert.match(gate.pressureRefusal({ cpuSome: 0, ioFull: 41.5 }) || '', /too busy.*disk pressure 41\.5%, limit 30%.*Nothing was run/);
  assert.match(gate.pressureRefusal({ cpuSome: 60, ioFull: 1 }) || '', /CPU pressure 60\.0%/);
  assert.equal(gate.pressureRefusal({ cpuSome: 0, ioFull: 12.8 }), null, 'an ordinary working day (load 6, disk 12%) runs');
  const psi = { '/proc/pressure/cpu': 'some avg10=1.00 avg60=2.50 avg300=0.00 total=1\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n', '/proc/pressure/io': 'some avg10=18.43 avg60=13.51 avg300=8.45 total=7\nfull avg10=16.52 avg60=12.24 avg300=7.66 total=6\n' };
  assert.deepEqual(gate.readPressure((f) => psi[f]), { cpuSome: 2.5, ioFull: 12.24 });
  const check = fs.readFileSync(new URL('../scripts/private-check.mjs', import.meta.url), 'utf8');
  assert.match(check, /os\.setPriority\(Math\.max\(os\.getPriority\(\), GATE_NICE\)\)/, 'every test process inherits gentle priority');
  assert.ok(check.indexOf('pressureRefusal(pressureAtStart') < check.indexOf("spawnSync(spec.command"), 'pressure is read before anything runs');
  assert.doesNotMatch(check, /loadavg/, 'load average is not the measure');
});

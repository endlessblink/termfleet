import test from 'node:test';
import assert from 'node:assert/strict';
const load = async () => { const mod = await import('../bridge/tooling-health.mjs').catch(() => null); assert.ok(mod, 'the tooling health module exists'); return mod; };

// S2.82: the tooling self-check names sustained overload and the process family behind it.
test('a family of busy loops is named, quiet processes are not', async () => {
  const { busyFamilies } = await load();
  const rows = Array.from({ length: 25 }, () => ({ command: 'sh -c while :; do :; done', cpu: 99 })).concat([{ command: 'node server', cpu: 3 }]);
  assert.deepEqual(busyFamilies(rows), [{ command: 'sh -c while :; do :; done', count: 25 }]);
});
test('overload names the family; a healthy machine and plan door report nothing; a failing plan door is reported', async () => {
  const { assessTooling } = await load();
  const bad = assessTooling({ load1: 24, cpus: 12, families: [{ command: 'sh -c while', count: 25 }] });
  assert.equal(bad.length, 1); assert.match(bad[0].text, /25 copies/);
  assert.deepEqual(assessTooling({ load1: 2, cpus: 12 }), []);
  assert.match(assessTooling({ load1: 1, cpus: 12, planDoor: { ok: false, detail: 'drift' } })[0].text, /drift/);
  const badLink = assessTooling({ load1: 1, cpus: 12, releaseNodeModulesTarget: '/media/data/.dev-tmp/scratchpad/node_modules' });
  assert.equal(badLink.length, 1);
  assert.equal(badLink[0].kind, 'tooling-release-link');
  assert.deepEqual(assessTooling({ load1: 1, cpus: 12, releaseNodeModulesTarget: '/media/data/my-projects/termfleet/node_modules' }), []);
});

test('S2.81: each new failing step becomes one plan task, never the same one twice', async () => {
  const mod = await import('../../scripts/catch-all-run.mjs'); assert.equal(typeof mod.failuresToFile, 'function', 'failuresToFile exists'); const { failuresToFile } = mod;
  const results = [{ name: 'a', ok: true }, { name: 'b', ok: false, detail: 'x' }, { name: 'c', ok: false }];
  assert.deepEqual(failuresToFile(results, ['c']).map((t) => t.name), ['b']);
  assert.match(failuresToFile(results)[0].text, /LANE Catch-all path; Catch-all lane failure: b\. x/);
});

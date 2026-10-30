import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { classifyAppProcesses } from './doctor-app-processes.mjs';

const release = '/home/example/.local/share/termfleet/releases/release-a/termfleet';
const bridge = '/home/example/.cache/termfleet/releases/request-workflow-02/termcontrol/bridge/server.mjs';
function classify(lines, executables) {
  return classifyAppProcesses(lines.join('\n'), { now: 100_000, executableOf: pid => {
    if (executables[pid] instanceof Error) throw executables[pid];
    return executables[pid];
  } });
}

test('a Node bridge in a frozen release is not the desktop app', () => {
  assert.deepEqual(classify([`276181 10 node ${bridge}`], { 276181: '/usr/bin/node' }), { apps: [], unverified: [] });
});

test('actual release and build binaries count through direct, symlink and desktop launcher argv', () => {
  const result = classify([
    '12 20 /home/example/.local/bin/termfleet --dock',
    `13 30 ${release} --dock`,
    '14 40 /project/src-tauri/target/release/terminal-workspace',
    '15 50 /project/src-tauri/target/debug/terminal-workspace',
    `16 60 bash /home/example/.local/bin/termfleet-desktop --binary ${release}`,
  ], { 12: release, 13: release, 14: '/project/src-tauri/target/release/terminal-workspace',
    15: '/project/src-tauri/target/debug/terminal-workspace', 16: '/usr/bin/bash' });
  assert.deepEqual(result.apps.map(p => [p.pid, p.startedAt]), [['12', 80_000], ['13', 70_000], ['14', 60_000], ['15', 50_000]]);
  assert.deepEqual(result.unverified, []);
});

test('daemon and arbitrary scripts mentioning an app path are excluded by identity', () => {
  const result = classify([`10 2 ${release} --terminal-workspace-daemon`,
    `11 2 node /tmp/check.mjs ${release}`, `12 2 python /home/example/.local/bin/termfleet-helper`],
  { 10: release, 11: '/usr/bin/node', 12: '/usr/bin/python' });
  assert.deepEqual(result, { apps: [], unverified: [] });
});

test('unreadable candidate identities stay unverified; deleted actual binaries retain age', () => {
  const error = Object.assign(new Error('denied'), { code: 'EACCES' });
  const result = classify([`10 80 ${release}`, `11 50 ${release}`], { 10: error, 11: `${release} (deleted)` });
  assert.deepEqual(result.apps, [{ pid: '11', startedAt: 50_000 }]);
  assert.deepEqual(result.unverified, ['10']);
});

test('doctor keeps stale desktop warning even with a newly started bridge and warns when identity is unavailable', () => {
  const source = fs.readFileSync(new URL('../termfleet-doctor.mjs', import.meta.url), 'utf8');
  const section = source.slice(source.indexOf('// 6. Running app process'), source.indexOf('// 6b.'));
  assert.ok(section.includes('classifyAppProcesses'), 'doctor must use executable identity');
  const reports = [];
  const run = (classification, result = { status: 0, stdout: 'fixture' }) => vm.runInNewContext(section, {
    spawnSync: () => result, classifyAppProcesses: () => classification,
    installedBinaryMtime: 90_000, binaryMtime: 80_000,
    report: (...r) => reports.push(r),
  });
  run({ apps: [{ pid: 'old-desktop', startedAt: 10_000 }], unverified: [] });
  assert.deepEqual(reports.pop(), ['warn', 'Running app', 'the running dock app predates the installed release — relaunch it from the dock']);
  run({ apps: [], unverified: ['unknown'] });
  assert.equal(reports.pop()[0], 'warn');
  assert.equal(reports.length, 0, 'unverified does not falsely report desktop absent or healthy');
  run(null, { status: 1, stdout: '' });
  assert.deepEqual(reports.pop(), ['warn', 'Running app', 'could not inspect processes (process listing unavailable)']);
});

// S2.164 / TF-265: the folder probe answers file and folder questions off the bridge's thread, with a time limit,
// and keeps the answers for a short while. These tests pin its rules; bot-folder-hang-process.test.mjs proves the
// whole bridge stays answering with a truly hanging folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFolderProbe, mountOf, SlowStart } from '../bridge/folder-probe.mjs';

test('the real helper answers what is there: real path, kind, size, free space for folders; missing is missing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-probe-'));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
  fs.symlinkSync(path.join(dir, 'a.txt'), path.join(dir, 'link.txt'));
  const folders = createFolderProbe();
  await folders.learn([dir, path.join(dir, 'a.txt'), path.join(dir, 'link.txt'), path.join(dir, 'gone')]);
  assert.equal(folders.fact(dir).kind, 'dir');
  assert.ok(Number.isFinite(folders.fact(dir).free));
  assert.deepEqual([folders.fact(path.join(dir, 'a.txt')).kind, folders.fact(path.join(dir, 'a.txt')).size], ['file', 5]);
  assert.equal(folders.fact(path.join(dir, 'link.txt')).real, fs.realpathSync(path.join(dir, 'a.txt')));
  assert.equal(folders.fact(path.join(dir, 'gone')).state, 'missing');
  assert.equal(folders.fact(path.join(dir, 'never-asked')).state, 'unknown', 'nothing is looked at on the caller thread');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a drive whose helper does not answer is marked for a while; other drives are not; it is asked again later', async () => {
  let clock = 1000, calls = 0;
  const run = (ops) => { calls++; return ops[0].path.startsWith('/stuck') ? new Promise(() => {}) : Promise.resolve(ops.map((op) => ({ real: op.path, kind: 'dir', size: 0 }))); };
  const folders = createFolderProbe({ timeoutMs: 100, startMs: 0, hungMs: 30000, now: () => clock, run, mounts: () => ['/stuck', '/'] });
  const t0 = Date.now();
  await folders.learn(['/stuck/book', '/home/me/calm']);
  assert.ok(Date.now() - t0 < 1500, 'never waits longer than the time limit');
  assert.equal(folders.fact('/stuck/book').state, 'hung');
  assert.equal(folders.fact('/stuck/other').state, 'hung', 'the whole drive counts as not answering');
  assert.equal(folders.fact('/home/me/calm').state, 'ok', 'another drive is answered as usual');
  const before = calls;
  await folders.learn(['/stuck/book']);
  assert.equal(calls, before, 'a drive known as not answering is not asked again');
  clock += 31000;
  assert.equal(folders.fact('/stuck/book').state, 'unknown', 'after a while it may be asked again');
});

test('a helper that cannot even start in time (a busy computer) marks nothing: the drive is not blamed', async () => {
  const run = () => Promise.reject(new SlowStart('busy'));
  const folders = createFolderProbe({ timeoutMs: 100, run, mounts: () => ['/data', '/'] });
  await folders.learn(['/data/bots/calm']);
  assert.equal(folders.fact('/data/bots/calm').state, 'unknown');
  assert.equal(folders.isHung('/data/bots/calm'), false);
});

test('the real helper is timed from its ready line: a busy start is not a hung drive', async () => {
  const folders = createFolderProbe({ timeoutMs: 1 }); // 1 ms after "ready" is too short for any answer
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-probe-'));
  await folders.learn([dir]);
  // Either answered or marked by the 1 ms limit after it was up; never left waiting on the start itself.
  assert.ok(['ok', 'hung'].includes(folders.fact(dir).state));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('answers are kept for a short while; contents, listings and searches are never kept', async () => {
  let clock = 0, calls = 0;
  const run = (ops) => { calls++; return Promise.resolve(ops.map((op) => (op.op === 'list' ? { path: op.path, dirs: [] } : { real: op.path, kind: 'file', size: 1 }))); };
  const folders = createFolderProbe({ freshMs: 15000, now: () => clock, run, mounts: () => ['/'] });
  await folders.learn(['/a']); await folders.learn(['/a']);
  assert.equal(calls, 1);
  await folders.ask([{ op: 'list', path: '/a' }]); await folders.ask([{ op: 'list', path: '/a' }]);
  assert.equal(calls, 3);
  clock += 16000;
  assert.equal(folders.fact('/a').state, 'unknown');
});

test('a path belongs to the deepest drive it sits on', () => {
  const mounts = ['/mnt/drive_d', '/media/me/data', '/'];
  assert.equal(mountOf('/mnt/drive_d/MY PROJECTS/x', mounts), '/mnt/drive_d');
  assert.equal(mountOf('/mnt/drive_dx/y', mounts), '/');
  assert.equal(mountOf('/media/me/data', mounts), '/media/me/data');
});

// S2.164 / TF-265: the folder probe answers file and folder questions off the bridge's thread, with a time limit,
// and keeps the answers for a short while. These tests pin its rules; bot-folder-hang-process.test.mjs proves the
// whole bridge stays answering with a truly hanging folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createFolderProbe, mountOf, SlowStart } from '../bridge/folder-probe.mjs';
import { createLookNow } from '../bridge/folder-look-now.mjs';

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
  fs.mkdirSync(path.join(dir, 'made-later'));
  assert.equal(folders.fact(path.join(dir, 'made-later')).kind, 'dir', 'a path nobody looked at yet is answered at once (first-touch thread), never "not known"');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('first touch: a check on the bridge thread gets a real answer at once, and never waits longer than the limit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-probe-'));
  const folders = createFolderProbe({ run: () => new Promise(() => {}) }); // the helper process is never used here
  assert.equal(folders.fact(dir).kind, 'dir');
  assert.equal(folders.fact(path.join(dir, 'gone')).state, 'missing');
  fs.rmSync(dir, { recursive: true, force: true });
  // A first-touch thread that does not answer in time: that drive counts as not answering, and is not asked again.
  let calls = 0;
  const stuck = createFolderProbe({ timeoutMs: 100, lookNow: () => { calls++; return { timedOut: true }; }, mounts: () => ['/stuck', '/'] });
  assert.equal(stuck.fact('/stuck/book').state, 'hung');
  assert.equal(stuck.fact('/stuck/other').state, 'hung');
  assert.equal(calls, 1, 'a drive known as not answering is not asked again');
  // A thread that could not even start (busy computer): nothing known, nothing marked.
  const busy = createFolderProbe({ lookNow: () => ({ slowStart: true }), mounts: () => ['/data', '/'] });
  assert.equal(busy.fact('/data/x').state, 'unknown');
  assert.equal(busy.isHung('/data/x'), false);
});

test('first touch with a real thread that never answers: the caller is back after the limit, and a fresh thread answers next time', () => {
  // A stand-in thread that waits forever on every question, like a thread stuck on a hung drive.
  const stuck = createLookNow({ worker: new URL('./fixtures/stuck-look-worker.mjs', import.meta.url) });
  const t0 = Date.now();
  assert.equal(stuck([{ op: 'fact', path: '/' }], 300).timedOut, true);
  assert.ok(Date.now() - t0 < 3000, `the caller waited ${Date.now() - t0} ms`);
  const real = createLookNow();
  assert.equal(real([{ op: 'fact', path: '/' }], 1500).answers[0].kind, 'dir');
});

test('a git folder\'s save state is answered on first touch (hand-over note on a first reset)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-probe-git-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-b', 'main'); git('config', 'user.email', 't@e.st'); git('config', 'user.name', 'T');
  fs.writeFileSync(path.join(dir, 'a'), '1'); git('add', 'a'); git('commit', '-m', 'First one');
  const folders = createFolderProbe({ run: () => new Promise(() => {}) });
  const g = folders.git(dir);
  assert.equal(g.branch, 'main');
  assert.match(g.commits[0], /First one/);
  assert.equal(createFolderProbe({ lookNow: () => ({ slowStart: true }) }).git(dir), null, 'not known stays null, never a guess');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a drive whose helper does not answer is marked for a while; other drives are not; it is asked again later', async () => {
  let clock = 1000, calls = 0;
  const run = (ops) => { calls++; return ops[0].path.startsWith('/stuck') ? new Promise(() => {}) : Promise.resolve(ops.map((op) => ({ real: op.path, kind: 'dir', size: 0 }))); };
  const folders = createFolderProbe({ timeoutMs: 100, startMs: 0, hungMs: 30000, now: () => clock, run, mounts: () => ['/stuck', '/'], lookNow: null });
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
  const folders = createFolderProbe({ timeoutMs: 100, run, mounts: () => ['/data', '/'], lookNow: null });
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
  const folders = createFolderProbe({ freshMs: 15000, now: () => clock, run, mounts: () => ['/'], lookNow: null });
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

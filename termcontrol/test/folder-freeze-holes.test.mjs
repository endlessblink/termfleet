// S2.164 holes (manager's full usable run, 7 Dec 14:00, and four repeats): with every chat journey run in order, C21 failed
// "the money bot answers within a minute" 2 of 5 times and "he is told which bot is affected" every time, while C21 alone
// passed. In the full run the book bot had just been used, so the bridge still held a "folder answered" result up to 15 s
// old when its drive stopped answering. Each test here fails by assertion on the shipped f3a53e8ef.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createFolderProbe } from '../bridge/folder-probe.mjs';
import { lastCommitAt } from '../bridge/code-age.mjs';
import * as preflight from '../bridge/bot-preflight.mjs';

const DIR = { real: '/books', kind: 'dir', size: 0, ino: 1, dev: 1 };

test('the time of the last commit comes from the folder helper: the bridge thread never runs git in a bot folder', () => {
  const source = fs.readFileSync(new URL('../bridge/code-age.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /child_process|execFileSync|spawnSync/, 'no git started on the bridge thread');
  const folders = { fact: () => ({ state: 'missing' }), git: () => ({ branch: 'main', modifiedCount: 0, commits: ['abc x'], lastCommitAt: 1765000000000 }) };
  assert.equal(lastCommitAt('/books', { folders }), 1765000000000, 'read from the helper\'s git answer');
});

test('a git look that does not answer looks at the folder again and marks a drive that stopped answering', () => {
  let factCalls = 0;
  const lookNow = (ops) => {
    if (ops[0].op === 'git') return { timedOut: true };
    factCalls++;
    return factCalls === 1 ? { answers: [DIR] } : { timedOut: true };   // answered a moment ago; stopped since
  };
  const probe = createFolderProbe({ lookNow, mounts: () => ['/books', '/'], run: () => new Promise(() => {}) });
  assert.equal(probe.fact('/books').state, 'ok', 'the folder answered a moment ago');
  assert.equal(probe.git('/books'), null);
  assert.equal(probe.isHung('/books'), true, 'the drive is marked: nobody waits on it again');
  assert.equal(probe.git('/books'), null);
  assert.equal(factCalls, 2, 'once marked, a second git call does not look again');
});

test('before a turn the bot\'s folders are looked at again, even when they answered a moment ago', async () => {
  let runs = 0;
  // Folder looks only (the git save state is warmed by its own look afterwards).
  const probe = createFolderProbe({ lookNow: null, mounts: () => ['/books', '/'], run: async (ops) => { if (ops.some((op) => op.op === 'fact')) runs++; return ops.map((op) => (op.op === 'fact' ? DIR : null)); } });
  await probe.learn(['/books']);
  await probe.learn(['/books']);
  assert.equal(runs, 1, 'a plain look reuses a fresh answer');
  await preflight.learnBotFolders({ cwd: '/books' }, { folders: probe });
  assert.equal(runs, 1, 'a screen refresh keeps the fresh answer (no process every 2 s per open chat)');
  await preflight.learnBotFolders({ cwd: '/books' }, { folders: probe, fresh: true });
  assert.equal(runs, 2, 'the look before a turn is always fresh');
  const source = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.equal((source.match(/learnBotFolders\(bot, \{ fresh: true \}\)/g) || []).length, 2, 'both places a turn starts look fresh');
});

test('a drive that stops answering tells every bot with a folder on it at once, in Hebrew, working or not, once', async () => {
  assert.equal(typeof preflight.tellWhenFoldersHang, 'function', 'there is a watcher for drives that stop answering');
  let hung = false, calls = 0;
  const probe = createFolderProbe({ lookNow: null, mounts: () => ['/books', '/money', '/'], run: async (ops) => { calls++; if (hung) return new Promise((_, no) => setTimeout(() => no(new Error('no answer')), 5)); return ops.map(() => DIR); }, timeoutMs: 20, startMs: 20 });
  const lines = [];
  const bots = { list: () => [{ id: 'book', name: 'no-childerns-story', cwd: '/books' }, { id: 'money', name: 'Income-Zen', cwd: '/money' }],
    append: (id, row) => { lines.push({ id, ...row }); return row; } };
  const stop = preflight.tellWhenFoldersHang(bots, { folders: probe });
  hung = true;
  await probe.learn(['/books'], { fresh: true });
  assert.equal(probe.isHung('/books'), true);
  assert.deepEqual(lines.map((l) => l.id), ['book'], 'only the bot whose folder stopped answering');
  assert.match(lines[0].text, /התיקייה "books" של הבוט no-childerns-story לא עונה כרגע/);
  await probe.learn(['/books'], { fresh: true });
  assert.equal(lines.length, 1, 'said once while the drive does not answer');
  stop();
  assert.ok(calls >= 1);
});

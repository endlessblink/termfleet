#!/usr/bin/env node
// The folder-probe helper (S2.164, see folder-probe.mjs). It is the only place that looks into bots' and
// projects' folders: it reads a JSON list of questions on stdin and prints the answers as a JSON list. If a drive
// does not answer, this process waits, the bridge gives up after its time limit and kills it; the bridge itself
// never waits.
//   { op: 'fact', path }                        -> { real, kind: 'file'|'dir'|'other', size, ino, dev, free? } or null
//   { op: 'artifact', cwd, raw, bytes? }        -> { name, type, bytes? (base64) } or null
//   { op: 'list', path }                        -> { path, dirs: [{ name, cwd }] } or { error }
//   { op: 'search', path, query, maxDepth, limit } -> [{ name, cwd }]
//   { op: 'mkdir', path }                       -> { ok: true } or { code }
//   { op: 'git', path }                         -> { branch, modifiedCount, commits } or null (moved from code-age.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readArtifactFile } from './bot-artifact-file.mjs';

// A project folder's save state for a bot's hand-over note. Each git call has its own short limit and gives up
// quietly (null), so a slow git stays inside the helper's limit.
function gitState(cwd) {
  const git = (args) => execFileSync('git', ['-C', cwd, ...args], { cwd: '/', encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const lines = git(['status', '--porcelain=v1', '-b']).trimEnd().split('\n');
    const branchLine = lines[0]?.startsWith('## ') ? lines[0].slice(3).split('...')[0].trim() : '';
    const modifiedCount = lines.slice(1).filter(Boolean).length;
    let commits = [];
    try { commits = git(['log', '-n', '2', '--format=%h %s']).trim().split('\n').filter(Boolean).map((l) => l.slice(0, 100)); } catch { /* empty repo or no commits */ }
    if (!branchLine && !commits.length) return null;
    return { branch: branchLine || 'HEAD', modifiedCount, commits };
  } catch { return null; }
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const SKIP_SEARCH_DIRS = new Set(['node_modules', 'target', 'dist', 'build', '__pycache__', '.git', '.worktrees']);

function fact(p) {
  try {
    const real = fs.realpathSync(p);
    const st = fs.statSync(real);
    const kind = st.isFile() ? 'file' : st.isDirectory() ? 'dir' : 'other';
    const out = { real, kind, size: st.size, ino: st.ino, dev: st.dev };
    if (kind === 'dir') { try { const s = fs.statfsSync(real); out.free = s.bavail * s.bsize; } catch { /* not every system reports free space */ } }
    return out;
  } catch { return null; }
}

function list(folder) {
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return { error: 'That folder cannot be opened.' }; }
  const dirs = entries.filter((e) => !e.name.startsWith('.') && (e.isDirectory() || (e.isSymbolicLink() && isDir(path.join(folder, e.name)))))
    .map((e) => ({ name: e.name, cwd: path.join(folder, e.name) }));
  return { path: folder, dirs };
}

function search(base, query, maxDepth = 3, limit = 20) {
  const q = String(query ?? '').trim().toLowerCase();
  const found = [];
  const queue = [{ dir: base, depth: 0 }];
  while (queue.length && found.length < limit * 3) {
    const { dir, depth } = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith('.') || SKIP_SEARCH_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (!(e.isDirectory() || (e.isSymbolicLink() && isDir(full)))) continue;
      const target = q.includes('/') ? full.toLowerCase() : e.name.toLowerCase();
      if (target.includes(q)) found.push({ name: e.name, cwd: full });
      if (depth + 1 < maxDepth) queue.push({ dir: full, depth: depth + 1 });
    }
  }
  return found;
}

// The terminal file picker's fallback walk (moved from files.mjs unchanged).
function walk(root, limit = 4000) {
  const out = [];
  const skip = new Set(['node_modules', '.git', 'target', 'dist', 'build', '.venv', '__pycache__', '.next', 'vendor']);
  const stack = [{ dir: root, depth: 0 }];
  while (stack.length && out.length < limit) {
    const { dir, depth } = stack.pop();
    if (depth > 5) continue;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith('.') && e.name !== '.env') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!skip.has(e.name)) stack.push({ dir: full, depth: depth + 1 }); }
      else if (out.length < limit) out.push(path.relative(root, full));
    }
  }
  return out;
}

function mkdir(p) { try { fs.mkdirSync(p); return { ok: true }; } catch (e) { return { code: e.code || 'ERR' }; } }

// The first line says the helper is up, before any folder is touched: the bridge's time limit starts here, so a
// helper that is merely slow to start on a busy computer is never taken for a drive that does not answer.
process.stdout.write('ready\n');
let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  let ops = [];
  try { ops = JSON.parse(input); } catch { /* nothing asked */ }
  const answers = ops.map((op) => {
    switch (op?.op) {
      case 'fact': return fact(op.path);
      case 'artifact': return readArtifactFile(op.cwd, op.raw, !!op.bytes);
      case 'list': return list(op.path);
      case 'search': return search(op.path, op.query, op.maxDepth, op.limit);
      case 'mkdir': return mkdir(op.path);
      case 'walk': return walk(op.path, op.limit);
      case 'git': return gitState(op.path);
      default: return null;
    }
  });
  process.stdout.write(JSON.stringify(answers));
});

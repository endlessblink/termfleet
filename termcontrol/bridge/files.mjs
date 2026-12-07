import { execFile } from 'node:child_process';
import { folders as sharedFolders } from './folder-probe.mjs';
import path from 'node:path';

/**
 * Files in a terminal's project, for the "@" picker. Typing a path on a phone
 * is miserable; picking one is not.
 *
 * Git already knows which files matter — it excludes build output, caches and
 * anything ignored — so it is used when the folder is a repository, with a
 * bounded walk as the fallback.
 */
const cache = new Map();                 // cwd -> { at, files }
const CACHE_MS = 30_000;
const LIMIT = 4000;

// S2.164: git is told the folder (-C) and started from '/', so starting it never waits on the folder's drive;
// the walk runs in the folder-probe helper. A folder whose drive does not answer gives an empty list.
const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { cwd: '/', timeout: 4000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
    resolve(error ? null : String(stdout));
  });
});

export async function filesIn(cwd, { folders = sharedFolders } = {}) {
  if (!cwd || !path.isAbsolute(cwd)) return [];
  await folders.learn([cwd]);
  const here = folders.fact(cwd);
  if (here.state !== 'ok' || here.kind !== 'dir') return [];
  const held = cache.get(cwd);
  if (held && Date.now() - held.at < CACHE_MS) return held.files;

  let files = [];
  const tracked = await run('git', ['-C', cwd, 'ls-files', '--cached', '--others', '--exclude-standard']);
  if (tracked) files = tracked.split('\n').filter(Boolean).slice(0, LIMIT);
  if (!files.length) files = (await folders.ask([{ op: 'walk', path: path.resolve(cwd), limit: LIMIT }]))[0] || [];

  cache.set(cwd, { at: Date.now(), files });
  return files;
}

/** Rank by where the query hits: the file's own name first, then its path. */
export function matchFiles(files, query, limit = 40) {
  const q = String(query || '').toLowerCase();
  if (!q) return files.slice(0, limit);

  const scored = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    const name = lower.slice(lower.lastIndexOf('/') + 1);
    let score;
    if (name.startsWith(q)) score = 0;
    else if (name.includes(q)) score = 1;
    else if (lower.includes(q)) score = 2;
    else continue;
    scored.push({ file, score, length: file.length });
    if (scored.length > 2000) break;
  }

  return scored
    .sort((a, b) => a.score - b.score || a.length - b.length || a.file.localeCompare(b.file))
    .slice(0, limit)
    .map((s) => s.file);
}

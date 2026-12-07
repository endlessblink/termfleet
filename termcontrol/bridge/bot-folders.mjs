// Where a bot works (Noam 2026-10-22): a project folder he picks, or its own home folder.
// Existing folders are only checked and listed here. The one thing this file makes is an
// EMPTY new folder he names, inside the folder he is looking at; it never replaces anything.
//
// S2.164 / TF-265: folders he browses can sit on any drive, and one drive that stopped answering froze the whole
// bridge. Every look at a folder here is made by the folder-probe helper, off the bridge's thread, with a time
// limit; a folder whose drive does not answer is reported as such, and nothing else waits for it.
import os from 'node:os';
import path from 'node:path';
import { folders as sharedFolders } from './folder-probe.mjs';

const NOT_ANSWERING = 'That folder is not answering right now (its drive may be stuck). Try again in a minute.';
const knownDir = (folders, p) => { const f = folders.fact(p); return f.state === 'ok' && f.kind === 'dir'; };
const normal = (value) => {
  let raw = String(value ?? '').trim();
  if (!raw) return { folder: null };
  if (raw.includes('\0') || raw.length > 1000) return { error: 'That folder path is not valid.' };
  if (raw === '~' || raw.startsWith('~/')) raw = path.join(os.homedir(), raw.slice(1));
  if (!path.isAbsolute(raw)) return { error: 'Give the full folder path, starting with / or ~.' };
  return { folder: path.resolve(raw) };
};

/** Lets the helper look at a typed or picked folder before checkFolder reads the answer. */
export async function learnFolder(value, { folders = sharedFolders } = {}) {
  const { folder } = normal(value);
  if (folder) await folders.learn([folder]);
}

/** A typed or picked folder → { folder } (null when left empty) or { error }. Reads the helper's answer (learnFolder first). */
export function checkFolder(value, { folders = sharedFolders } = {}) {
  const asked = normal(value);
  if (asked.error || !asked.folder) return asked;
  const f = folders.fact(asked.folder);
  if (f.state === 'hung') return { error: NOT_ANSWERING };
  // Not looked at yet (a caller that did not run learnFolder): it is taken as written and checked again before
  // the bot's first turn (bot-preflight: missing or not answering stops that bot with one plain line).
  if (f.state === 'unknown') { folders.learn([asked.folder]).catch(() => {}); return { folder: asked.folder }; }
  if (f.state !== 'ok') return { error: 'That folder does not exist.' };
  if (f.kind !== 'dir') return { error: 'That is a file, not a folder.' };
  return { folder: asked.folder };
}

/** Folders the fleet already knows (saved projects, live terminals, other bots), once each. */
export async function knownFolders({ projects = [], panes = [], bots = [] } = {}, { folders = sharedFolders } = {}) {
  const wanted = [];
  const add = (cwd, name) => { if (typeof cwd === 'string' && path.isAbsolute(cwd)) wanted.push({ cwd: path.resolve(cwd), name }); };
  for (const p of projects) add(p?.cwd, p?.name);
  for (const p of panes) add(p?.cwd);
  for (const b of bots) add(b?.cwd);
  await folders.learn(wanted.map((w) => w.cwd));
  const seen = new Map();
  for (const { cwd, name } of wanted) if (!seen.has(cwd) && knownDir(folders, cwd)) seen.set(cwd, { name: name || path.basename(cwd) || cwd, cwd });
  return [...seen.values()];
}

/**
 * Where browsing starts: his projects area, the deepest folder that holds most of the known
 * projects (they can sit on more than one drive). Never the top of the disk; else home.
 */
export async function startFolder(known = [], { folders = sharedFolders } = {}) {
  const dirs = [...new Set(known.map((k) => k?.cwd).filter((c) => typeof c === 'string' && path.isAbsolute(c)).map((c) => path.resolve(c)))];
  const counts = new Map();
  for (const d of dirs) for (let up = path.dirname(d); up !== path.parse(up).root; up = path.dirname(up)) counts.set(up, (counts.get(up) || 0) + 1);
  const candidates = [...counts].filter(([, n]) => n > dirs.length / 2).map(([dir]) => dir);
  await folders.learn(candidates);
  const best = candidates.filter((dir) => knownDir(folders, dir)).sort((a, b) => b.length - a.length)[0];
  return best || os.homedir();
}

/** The folders inside one folder (no hidden ones), for browsing. */
export async function subfolders(dir, { folders = sharedFolders } = {}) {
  await learnFolder(dir, { folders });
  const { folder, error } = checkFolder(dir, { folders });
  if (error || !folder) return { error: error || 'That folder does not exist.' };
  const [listed] = await folders.ask([{ op: 'list', path: folder }]);
  if (!listed) return { error: folders.isHung(folder) ? NOT_ANSWERING : 'That folder cannot be opened.' };
  if (listed.error) return { error: listed.error };
  const dirs = listed.dirs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const parent = path.dirname(folder);
  return { path: folder, parent: parent === folder ? null : parent, dirs };
}

/** Case-insensitive folder search under `root` (and `known`), bounded by depth and limit. */
export async function searchFolders(root, query, { known = [], maxDepth = 3, limit = 20, folders = sharedFolders } = {}) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const seen = new Map();
  const add = (cwd, name) => {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return;
    const resolved = path.resolve(cwd);
    if (seen.has(resolved)) return;
    const label = String(name || path.basename(resolved) || resolved);
    const matchTarget = q.includes('/') ? resolved.toLowerCase() : label.toLowerCase();
    if (matchTarget.includes(q)) seen.set(resolved, { name: label, cwd: resolved });
  };
  for (const k of known) add(k?.cwd, k?.name);
  await learnFolder(root, { folders });
  const base = checkFolder(root, { folders }).folder;
  if (base) {
    const [found] = await folders.ask([{ op: 'search', path: base, query: q, maxDepth, limit }]);
    for (const f of found || []) add(f.cwd, f.name);
  }
  return [...seen.values()]
    .sort((a, b) => {
      const aPre = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bPre = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      if (aPre !== bPre) return aPre - bPre;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    })
    .slice(0, limit);
}

/** Makes one empty new folder named `name` inside `dir`. Fails if anything has that name. */
export async function makeFolder(dir, name, { folders = sharedFolders } = {}) {
  await learnFolder(dir, { folders });
  const { folder: parent, error } = checkFolder(dir, { folders });
  if (error || !parent) return { error: error || 'That folder does not exist.' };
  const n = String(name ?? '').trim();
  if (!n || n.length > 120 || n === '.' || n === '..' || n.startsWith('.') || /[/\\\0]/.test(n)) return { error: 'Use a plain name for the new folder (no / and not starting with a dot).' };
  const folder = path.join(parent, n);
  if (path.dirname(folder) !== parent) return { error: 'Use a plain name for the new folder.' };
  const [made] = await folders.ask([{ op: 'mkdir', path: folder }]);
  if (!made) return { error: folders.isHung(parent) ? NOT_ANSWERING : 'Could not make the folder there.' };
  if (!made.ok) return { error: made.code === 'EEXIST' ? 'Something with that name is already there.' : 'Could not make the folder there.' };
  return { folder };
}

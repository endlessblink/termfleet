import os from 'node:os';
import path from 'node:path';
import { folders as sharedFolders } from './folder-probe.mjs';

/**
 * A screenshot path an agent mentions ("/home/…/shot.png") opens as a picture
 * in the chat. Only picture files, only under the home folder or the temp
 * folder, and only to a signed-in viewer: nothing else on the PC is reachable.
 *
 * S2.164: the file and the allowed folders are looked at by the folder-probe helper, off the bridge's thread
 * (learnLocalPaths first); these functions only read its kept answers, so a drive that stops answering cannot
 * stop the bridge.
 */
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const MAX_BYTES = 25 * 1024 * 1024;
const defaultRoots = (home) => [home, os.tmpdir(), '/tmp', '/media', '/mnt'];
const expand = (raw, home) => {
  const asked = String(raw || '').trim();
  if (!asked || asked.includes('\0')) return null;
  const full = asked.startsWith('~/') ? path.join(home, asked.slice(2)) : asked;
  return path.isAbsolute(full) ? path.resolve(full) : null;
};
const inside = (real, roots, folders) => roots.some((root) => {
  const f = folders.fact(root);
  return f.state === 'ok' && f.kind === 'dir' && (real === f.real || real.startsWith(f.real + path.sep));
});

/** Lets the helper look at these paths and the allowed folders (call before resolveLocalImage / resolveLocalFile). */
export async function learnLocalPaths(raws, { home = os.homedir(), roots = defaultRoots(home), folders = sharedFolders } = {}) {
  await folders.learn([...roots, ...raws.map((raw) => expand(raw, home)).filter(Boolean)]);
}

export function resolveLocalImage(raw, { home = os.homedir(), roots = defaultRoots(home), folders = sharedFolders } = {}) {
  const full = expand(raw, home);
  if (!full) return null;
  const type = TYPES[path.extname(full).toLowerCase()];
  if (!type) return null;
  const f = folders.fact(full);
  if (f.state !== 'ok') return null;
  // The real file decides, so a link from home to elsewhere is refused.
  if (!TYPES[path.extname(f.real).toLowerCase()]) return null;
  if (!inside(f.real, roots, folders)) return null;
  if (f.kind !== 'file' || f.size > MAX_BYTES) return null;
  return { file: f.real, type, size: f.size };
}

/**
 * Any file dragged from the PC's file manager onto a chat in the PC app (the engine
 * hands over only its address). Same places as a pasted picture; folders, links that
 * lead elsewhere and files over 25 MB are refused.
 */
export function resolveLocalFile(raw, { home = os.homedir(), roots = defaultRoots(home), folders = sharedFolders } = {}) {
  const full = expand(raw, home);
  if (!full) return null;
  const f = folders.fact(full);
  if (f.state !== 'ok') return null;
  if (!inside(f.real, roots, folders)) return null;
  if (f.kind !== 'file') return null;
  if (f.size > MAX_BYTES) return { error: 'That file is over 25 MB.' };
  return { file: f.real, type: TYPES[path.extname(f.real).toLowerCase()] || 'application/octet-stream', size: f.size };
}

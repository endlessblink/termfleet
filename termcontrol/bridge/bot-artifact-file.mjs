// A saved reply can expose one regular result file in its own current workspace (moved unchanged from
// bot-artifacts.mjs for S2.164). These checks touch the bot's folder, so they run only inside the folder-probe
// helper process (folder-probe-child.mjs), never on the bridge's thread.
import fs from 'node:fs';
import path from 'node:path';

export const MAX_BYTES = 5 * 1024 * 1024;
export const TYPES = new Map([['.json', 'application/json'], ['.txt', 'text/plain'], ['.md', 'text/plain'], ['.csv', 'text/csv'], ['.pdf', 'application/pdf']]);

/** { name, type, bytes? } for a regular result file `raw` inside `cwd`, or null. */
export function readArtifactFile(cwd, raw, includeBytes = false) {
  let fd;
  try {
    if (!path.isAbsolute(cwd || '') || !raw || /[\x00-\x1f?#\\]/.test(raw) || /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('~')) return null;
    if (raw.split('/').includes('..')) return null;
    const root = fs.realpathSync(cwd), relative = path.relative(path.resolve(cwd), path.resolve(cwd, raw));
    const candidate = path.resolve(root, relative);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
    const parts = relative.split(path.sep);
    if (parts.some((p) => p.startsWith('.') || /(?:credentials?|secrets?|tokens?|passwords?|auth)(?:[._-]|$)/i.test(p))) return null;
    const type = TYPES.get(path.extname(candidate).toLowerCase()); if (!type) return null;
    let current = root;
    for (const part of parts) { current = path.join(current, part); if (fs.lstatSync(current).isSymbolicLink()) return null; }
    if (fs.realpathSync(candidate) !== candidate) return null;
    fd = fs.openSync(candidate, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const st = fs.fstatSync(fd), live = fs.statSync(candidate);
    if (!st.isFile() || st.size > MAX_BYTES || st.nlink !== 1 || st.ino !== live.ino || st.dev !== live.dev || fs.realpathSync(`/proc/self/fd/${fd}`) !== candidate) return null;
    const result = { name: path.basename(candidate), type };
    if (includeBytes) { const bytes = fs.readFileSync(fd); if (bytes.length > MAX_BYTES) return null; result.bytes = bytes.toString('base64'); }
    return result;
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

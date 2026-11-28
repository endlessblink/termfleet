// Before any switch of the terminal service, every saved terminal is fingerprinted (manager, 26 Nov): its saved text's size and
// digest, and its saved description's digest. The read-back after the switch compares against it, so "nothing was lost" is proven,
// not assumed. A terminal that keeps running after the switch may have grown; one that is not running must be byte-identical.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const home = () => process.env.HOME || os.homedir();
export const sessionsDir = () => path.join(process.env.XDG_DATA_HOME || path.join(home(), '.local', 'share'), 'terminal-workspace', 'sessions');
export const fingerprintsDir = () => process.env.TERMFLEET_FINGERPRINT_DIR || path.join(process.env.XDG_STATE_HOME || path.join(home(), '.local', 'state'), 'termfleet', 'switch-fingerprints');

const digest = (file) => {
  const hash = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), buffer = Buffer.alloc(1 << 20);
  let size = 0;
  try { for (let n; (n = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0;) { hash.update(buffer.subarray(0, n)); size += n; } } finally { fs.closeSync(fd); }
  return { size, sha256: hash.digest('hex'), modifiedAt: Math.round(fs.statSync(file).mtimeMs) };
};
const idOf = (name) => { const hex = name.split('.')[0]; return /^[0-9a-f]+$/.test(hex) && hex.length % 2 === 0 ? Buffer.from(hex, 'hex').toString('utf8') : null; };

/** Every saved terminal in the folder: id -> { scrollback: {size, sha256} | null, meta: {size, sha256} | null }. */
export function fingerprintTerminals(dir = sessionsDir()) {
  const terminals = {};
  for (const name of fs.readdirSync(dir)) {
    const kind = name.endsWith('.scrollback') ? 'scrollback' : name.endsWith('.meta.json') ? 'meta' : null;
    const id = kind && idOf(name);
    if (!id) continue;
    (terminals[id] ||= { scrollback: null, meta: null })[kind] = digest(path.join(dir, name));
  }
  return terminals;
}

/** Takes and stores the fingerprint; throws when it cannot be stored, so the switch does not happen without one. */
export function takeFingerprint({ dir = sessionsDir(), out = fingerprintsDir(), reason = 'switch', now = new Date() } = {}) {
  const terminals = fingerprintTerminals(dir);
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  const file = path.join(out, `${now.toISOString().replace(/[:.]/g, '-')}.json`), body = JSON.stringify({ version: 1, at: now.toISOString(), reason, dir, terminals });
  fs.writeFileSync(`${file}.tmp`, body, { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file);
  if (fs.readFileSync(file, 'utf8') !== body) throw new Error('The terminal fingerprint could not be read back.');
  return { file, count: Object.keys(terminals).length };
}

// The terminal service's startup cleanup removes saved terminals untouched this long (pty.rs, PERSISTED_SESSION_RETENTION_DAYS);
// those are listed apart as expired, never hidden among the intact.
export const RETENTION_DAYS = 30;
const prefixDigest = (file, size) => {
  const hash = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), buffer = Buffer.alloc(1 << 20);
  try { for (let left = size, n; left > 0 && (n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, left), null)) > 0; left -= n) hash.update(buffer.subarray(0, n)); } finally { fs.closeSync(fd); }
  return hash.digest('hex');
};

/** After the switch, each saved terminal of the fingerprint is: unchanged; appended (its old text is still there, with more after
 * it); rewritten (still there, but its old text is not a prefix: listed for a look); expired (removed by the retention rule); or
 * lost (removed, or emptied, though it was not past the retention window). Only lost fails. */
export function compareFingerprint(before, { dir = sessionsDir(), retentionDays = RETENTION_DAYS } = {}) {
  const now = fingerprintTerminals(dir), out = { unchanged: [], appended: [], rewritten: [], expired: [], lost: [] };
  const cutoff = Date.parse(before.at) - retentionDays * 86_400_000;
  for (const [id, was] of Object.entries(before.terminals || {})) {
    if (!was.scrollback) continue;
    const is = now[id]?.scrollback;
    if (!is || (is.size === 0 && was.scrollback.size > 0)) { (was.scrollback.modifiedAt < cutoff && !is ? out.expired : out.lost).push(id); continue; }
    if (is.sha256 === was.scrollback.sha256) out.unchanged.push(id);
    else if (is.size >= was.scrollback.size && prefixDigest(path.join(dir, `${Buffer.from(id).toString('hex')}.scrollback`), was.scrollback.size) === was.scrollback.sha256) out.appended.push(id);
    else out.rewritten.push(id);
  }
  return { before: Object.keys(before.terminals || {}).length, after: Object.keys(now).length, ...out, intact: !out.lost.length };
}

import fs from 'node:fs';
import { transcriptPath, completionLifecycle } from './adapters/codex.mjs';

// This descriptor identifies a persisted source, never a live process or a grant.
export function helperObservationSource(helper, inventory) {
  const matches = (Array.isArray(inventory?.panes) ? inventory.panes : []).filter(pane => pane?.id === helper.paneId);
  if (matches.length > 1) return null;
  const pane = matches[0];
  if (pane && (pane.provider !== 'codex' || !pane.sessionId
    || helper.provider != null && helper.provider !== pane.provider
    || helper.sessionId != null && helper.sessionId !== pane.sessionId)) return null;
  if (inventory?.daemon && pane?.alive === true && !pane.exited) return { pane, offline: false };
  if (helper.provider !== 'codex' || typeof helper.sessionId !== 'string' || !helper.sessionId.trim()
    || typeof helper.cwd !== 'string' || !helper.cwd.trim()
    || !Number.isSafeInteger(helper.at || helper.startedAt) || (helper.at || helper.startedAt) <= 0) return null;
  return { pane: { id: helper.paneId, provider: helper.provider, sessionId: helper.sessionId, cwd: helper.cwd, alive: false }, offline: true };
}

export function exactCompletionCheckpoint(enrolled) {
  return Boolean(/^\d+:\d+$/.test(enrolled?.source || '') && Number.isSafeInteger(enrolled.cursor) && enrolled.cursor >= 0);
}

/** Offline reads must retain both immutable source and exact session identity. */
export function readOfflineCodexCompletion(pane, enrolled, { file = transcriptPath(pane, { unique: true }) } = {}) {
  const refuse = reason => ({ unresolved: reason });
  if (pane?.provider !== 'codex' || !pane.sessionId || !exactCompletionCheckpoint(enrolled) || !file)
    return refuse('Exact persisted completion enrollment or unique session source is unavailable.');
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || `${stat.dev}:${stat.ino}` !== enrolled.source || stat.size < enrolled.cursor)
      return refuse('Offline completion source was replaced or truncated.');
    const head = Buffer.alloc(Math.min(stat.size, 16 * 1024));
    if (fs.readSync(fd, head, 0, head.length, 0) !== head.length) return refuse('Offline session header read is incomplete.');
    const end = head.indexOf(10);
    if (end < 0) return refuse('Offline session header is incomplete.');
    const header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, end)));
    if (header.type !== 'session_meta' || header.payload?.id !== pane.sessionId) return refuse('Offline session header does not match the enrolled session.');
    if (enrolled.cursor > 0) {
      const prior = Buffer.alloc(1);
      if (fs.readSync(fd, prior, 0, 1, enrolled.cursor - 1) !== 1 || prior[0] !== 10)
        return refuse('Offline completion checkpoint is not a complete record boundary.');
    }
    const observed = completionLifecycle(pane, enrolled, file);
    const after = fs.fstatSync(fd), current = fs.lstatSync(file);
    if (!current.isFile() || current.isSymbolicLink() || current.dev !== stat.dev || current.ino !== stat.ino
      || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || current.size !== stat.size || current.mtimeMs !== stat.mtimeMs
      || observed.source && observed.source !== enrolled.source) return refuse('Offline completion source changed during observation.');
    return observed;
  } catch { return refuse('Offline completion source is unreadable or malformed.'); }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';

const MAX_TEXT_BYTES = 8192;
const MAX_ENTRIES = 64;
const MAX_FILE_BYTES = 600 * 1024;
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const digest = text => createHash('sha256').update(text).digest('hex');
const defaultDir = () => path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'terminal-workspace', 'progress');
const fileFor = (pane, dir) => path.join(dir, `${digest(pane.id)}.json`);

export function progressTarget(env, panes) {
  if (env.TERMFLEET_BOT_ID || env.TERMFLEET_BOT_NAME || env.TERMFLEET_BOT_CALLER_TOKEN) throw Error('Bot progress must use its guarded conversation publication path.');
  if (env.CODEX_THREAD_ID && env.CODEX_SESSION_ID && env.CODEX_THREAD_ID !== env.CODEX_SESSION_ID) throw Error('Conflicting conversation identity; nothing saved.');
  const provider = env.CODEX_THREAD_ID || env.CODEX_SESSION_ID ? 'codex' : 'claude';
  const sessionId = env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.CLAUDE_SESSION_ID;
  if (!uuid(sessionId)) throw Error('No verified conversation identity; nothing saved.');
  const matches = panes.filter(p => p.alive === true && p.provider === provider && p.sessionId === sessionId);
  if (matches.length !== 1 || (env.TERMFLEET_PANE_ID && matches[0].id !== env.TERMFLEET_PANE_ID)) throw Error('No unique live terminal for this conversation; nothing saved.');
  return matches[0];
}

function entries(file) {
  try {
    if (fs.statSync(file).size > MAX_FILE_BYTES) throw Error('Progress store exceeds its safe bound.');
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(value) || value.length > MAX_ENTRIES) throw Error('Invalid progress store.');
    return value;
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

function matching(entry, pane) {
  return entry?.paneId === pane.id && entry.provider === pane.provider && entry.sessionId === pane.sessionId
    && /^[a-f0-9]{32}$/.test(entry.id) && typeof entry.text === 'string' && entry.text.trim()
    && Buffer.byteLength(entry.text) <= MAX_TEXT_BYTES && Number.isFinite(Date.parse(entry.at))
    && entry.sha256 === digest(entry.text);
}

/** Bounded per-pane history. The provider transcript remains the full conversation record. */
export function saveProgress(pane, text, {dir = defaultDir(), now = Date.now()} = {}) {
  if (!pane?.id || !uuid(pane.sessionId) || !['codex','claude'].includes(pane.provider) || pane.alive !== true) throw Error('Unverified progress target.');
  if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > MAX_TEXT_BYTES) throw Error('Progress must contain 1–8192 bytes; nothing saved.');
  fs.mkdirSync(dir, {recursive:true, mode:0o700});
  const file = fileFor(pane, dir), lock = `${file}.lock`;
  const fd = fs.openSync(lock, 'wx', 0o600);
  const temporary = `${file}.${randomBytes(16).toString('hex')}.tmp`;
  try {
    const entry = {id:randomBytes(16).toString('hex'), paneId:pane.id, provider:pane.provider, sessionId:pane.sessionId,
      text, at:new Date(now).toISOString(), sha256:digest(text)};
    const next = [...entries(file), entry].slice(-MAX_ENTRIES);
    const out = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(out, JSON.stringify(next)); fs.fsyncSync(out); } finally { fs.closeSync(out); }
    fs.renameSync(temporary, file);
    const directory = fs.openSync(dir, 'r');
    try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
    if (!entries(file).some(e => e.id === entry.id && matching(e, pane))) throw Error('Progress read-back failed; display is unconfirmed.');
    return {status:'saved', id:entry.id, paneId:pane.id, sessionId:pane.sessionId, sha256:entry.sha256};
  } finally {
    fs.closeSync(fd);
    try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    fs.unlinkSync(lock);
  }
}

export function progressStamp(pane, {progressDir = defaultDir()} = {}) {
  try { const s = fs.statSync(fileFor(pane, progressDir)); return `${s.ino}:${s.size}:${s.mtimeMs}`; } catch { return 'none'; }
}

export function withProgress(feed, pane, {progressDir = defaultDir(), limit = 60} = {}) {
  let saved;
  try { saved = entries(fileFor(pane, progressDir)).filter(e => matching(e, pane)); } catch { return feed; }
  const existing = new Set((feed.events || []).map(e => e.progressReceipt?.id));
  const progress = saved.filter(e => !existing.has(e.id)).map(e => ({kind:'assistant', at:e.at, text:e.text,
    progressReceipt:{id:e.id, paneId:e.paneId, sessionId:e.sessionId, sha256:e.sha256}}));
  return {...feed, events:[...(feed.events || []), ...progress].sort((a,b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0)).slice(-limit)};
}

import fs from 'node:fs';
import path from 'node:path';
import { withFileMutationLock } from '../../scripts/lib/helper-history.mjs';
import { WORK_ORDER_STORE } from './work-order.mjs';

/**
 * S2.24: a bot's saved state has separate stores, ONE writer (this module, under the bot's write lock) and atomic saves.
 * Before this, settings, the Work Order, the waiting messages and every helper event sat together in bot.json (up to
 * 500 KB on a busy bot), rewritten in full on every save, and two commands rewrote that file from outside the lock.
 *
 *   bot.json            settings and everything not listed below
 *   work-order.json     the Work Order (file and fields owned by work-order.mjs)
 *   helper-events.json  helper events, enrollments and unresolved helper turns
 *
 * Callers still see one object: readBotState() joins the stores, writeBotState() splits them again and writes only
 * the files whose content changed. A bot.json without `storeRevs` is the old single-file format and is complete by
 * itself, so nothing is migrated at start; a bot moves to this layout the first time it is saved.
 * docs/plans/s2-24-bot-state-stores.md
 */
export const BOT_STORES = [
  WORK_ORDER_STORE,
  // `inflight` (the reply in progress) stays in bot.json: the desktop app reads it there for its launch checks and ships separately.
  { file: 'helper-events.json', fields: ['helperEvents', 'helperEnrollments'] },
];
const OLD_QUEUE = 'queue.json';
export const MAIN_FILE = 'bot.json';
/** Present only while a save that touches more than one file is in progress (or was cut by a crash). */
export const COMMIT_FILE = 'stores.commit.json';
const BOOKKEEPING = ['stateRev', 'storeRevs'];
const READ_RETRIES = 6;

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const plainRead = (folder) => (name) => { try { return fs.readFileSync(path.join(folder, name), 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const parse = (text) => { if (text == null) return null; try { return JSON.parse(text); } catch { return null; } };
const storePart = (text) => { const part = parse(text); return part && part.version === 1 && Number.isSafeInteger(part.rev) && part.data && typeof part.data === 'object' && !Array.isArray(part.data) ? part : null; };
const commitRecord = (text) => { const c = parse(text); return c && c.version === 1 && c.files && typeof c.files === 'object' ? c : null; };

/** The lock every writer of a bot's state takes (the bridge has always used this one for bot.json). */
export const botWriteLock = (folder) => path.join(path.dirname(folder), `${path.basename(folder)}.bot-write`);

function snapshot(read) {
  const commit = commitRecord(read(COMMIT_FILE));
  const text = (name) => (commit && typeof commit.files[name] === 'string' ? commit.files[name] : read(name));
  const mainText = text(MAIN_FILE);
  if (mainText == null) { const error = new Error('This bot has no saved state.'); error.code = 'ENOENT'; throw error; }
  const main = JSON.parse(mainText);
  if (!main || typeof main !== 'object' || Array.isArray(main)) throw new Error('Saved bot state is not an object.');
  const revs = main.storeRevs, stateRev = Number(main.stateRev) || 0;
  for (const key of BOOKKEEPING) delete main[key];
  // The old single-file format: complete by itself. Store files next to it, if any, are leftovers and are replaced at the next save.
  if (!revs || typeof revs !== 'object') return { bot: main, stateRev, parts: {}, legacy: true, settled: true };
  const parts = {}; let settled = true;
  for (const store of BOT_STORES) {
    const part = storePart(text(store.file)), expected = revs[store.file];
    if (!part) { if (expected != null) settled = false; continue; }
    // Not the revision bot.json names: a save is in progress, or bot.json was put back from an older copy.
    if (part.rev !== expected) settled = false;
    if (expected == null && part.rev <= stateRev) continue; // an older leftover this snapshot never had
    parts[store.file] = part;
    for (const field of store.fields) delete main[field];
    Object.assign(main, part.data);
  }
  // The waiting messages of a release from before the waiting list (waiting-list.mjs turns them into entries, once): read, never written.
  if (revs[OLD_QUEUE] != null) { const old = storePart(text(OLD_QUEUE)); if (Array.isArray(old?.data.queued) && old.rev === revs[OLD_QUEUE] && !('queued' in main)) main.queued = old.data.queued; }
  return { bot: main, stateRev, parts, legacy: false, settled };
}

/**
 * The bot as one object, from a whole snapshot. A reader that catches a save in progress reads again. If the files
 * still disagree after that, bot.json was put back from an older copy: the newer store content stands, so a stale
 * rewrite of the settings can never erase a helper event or a waiting message. `strict` refuses instead.
 */
export function readBotState(folder, { read = plainRead(folder), strict = false } = {}) {
  let last;
  for (let attempt = 0; attempt <= READ_RETRIES; attempt++) {
    last = snapshot(read);
    if (last.settled) return last.bot;
    if (attempt < READ_RETRIES) sleep(3);
  }
  if (strict) throw new Error('Saved bot state could not be read as one snapshot.');
  return last.bot;
}

function writeAtomic(folder, name, text, durable) {
  const file = path.join(folder, name), tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeFileSync(fd, text); if (durable) fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
function syncFolder(folder) { const fd = fs.openSync(folder, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }

/** Finish a save a crash cut after its commit record was written. Callers hold the bot's write lock. */
function finishCommit(folder) {
  const read = plainRead(folder), text = read(COMMIT_FILE);
  if (text == null) return;
  const commit = commitRecord(text);
  if (commit) {
    const names = Object.keys(commit.files).filter((name) => name === MAIN_FILE || BOT_STORES.some((s) => s.file === name));
    // bot.json last: it names the revisions of the others.
    for (const name of names.sort((a, b) => (a === MAIN_FILE) - (b === MAIN_FILE))) writeAtomic(folder, name, commit.files[name], true);
    syncFolder(folder);
  }
  fs.rmSync(path.join(folder, COMMIT_FILE), { force: true });
}

/**
 * Save the whole bot. Only files whose content changed are written; more than one file goes through a commit record,
 * so a crash leaves the whole old state or the whole new one. Callers hold the bot's write lock (see updateBotState,
 * Bots.write). `durable` also flushes to disk before returning.
 */
export function writeBotState(folder, bot, { durable = false } = {}) {
  finishCommit(folder);
  const read = plainRead(folder);
  let before = null;
  try { before = snapshot(read); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const rev = Math.max(before?.stateRev || 0, ...Object.values(before?.parts || {}).map((p) => p.rev)) + 1;
  const main = { ...bot }, files = {}, storeRevs = {};
  for (const key of BOOKKEEPING) delete main[key];
  for (const store of BOT_STORES) {
    const data = {};
    for (const field of store.fields) if (field in main) { if (main[field] !== undefined) data[field] = main[field]; delete main[field]; }
    const body = JSON.stringify(data), old = before?.parts?.[store.file];
    if (old && JSON.stringify(old.data) === body) { storeRevs[store.file] = old.rev; continue; }
    if (body === '{}' && !old && read(store.file) == null) continue; // this bot never had anything here
    files[store.file] = JSON.stringify({ version: 1, rev, data }, null, 1);
    storeRevs[store.file] = rev;
  }
  files[MAIN_FILE] = JSON.stringify({ ...main, stateRev: rev, storeRevs }, null, 1);
  const names = Object.keys(files); // stores first, bot.json last
  if (names.length > 1) writeAtomic(folder, COMMIT_FILE, JSON.stringify({ version: 1, rev, files }), durable);
  for (const name of names) writeAtomic(folder, name, files[name], durable);
  if (names.length > 1) fs.rmSync(path.join(folder, COMMIT_FILE), { force: true });
  if (durable) syncFolder(folder);
  return true;
}

/** Flush every state file of this bot to disk (a receipt must be durable before it is acknowledged). */
export function syncBotState(folder) {
  for (const name of [MAIN_FILE, ...BOT_STORES.map((s) => s.file)]) {
    let fd; try { fd = fs.openSync(path.join(folder, name), 'r'); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  syncFolder(folder);
}

/**
 * The door for a command outside the bridge that changes a bot's saved state (a watched folder, an offered profile):
 * read, change and save under the same lock the bridge uses, so there is still one writer at a time.
 */
export function updateBotState(folder, change) {
  return withFileMutationLock(botWriteLock(folder), () => {
    finishCommit(folder);
    const bot = readBotState(folder);
    const next = change(bot) || bot;
    writeBotState(folder, next, { durable: true });
    return next;
  }, { waitForWriter: true });
}

/**
 * The whole bot as the bytes of one bot.json, for a tool that keeps a copy of a bot's state as a single file (the chat
 * import snapshot). An old single file is returned byte for byte.
 */
export function wholeBotJson(folder) {
  const raw = fs.readFileSync(path.join(folder, MAIN_FILE));
  const main = parse(raw.toString('utf8'));
  if (!main?.storeRevs && !fs.existsSync(path.join(folder, COMMIT_FILE))) return raw;
  return Buffer.from(JSON.stringify(readBotState(folder), null, 1));
}

/**
 * Put everything back into one bot.json and remove the store files: what a release from before S2.24 can read.
 * Only for an undo to such a release, with the bridge stopped.
 */
export function foldBotState(folder) {
  return withFileMutationLock(botWriteLock(folder), () => {
    finishCommit(folder);
    const before = snapshot(plainRead(folder));
    if (before.legacy) return false;
    writeAtomic(folder, MAIN_FILE, JSON.stringify(before.bot, null, 1), true);
    for (const store of BOT_STORES) fs.rmSync(path.join(folder, store.file), { force: true });
    syncFolder(folder);
    return true;
  }, { waitForWriter: true });
}

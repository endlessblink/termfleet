/**
 * Moving one bot's messages onto the conversation record and back, and keeping the record's single writer running.
 * Nothing moves by itself: only `moveToRecord` / `moveToFile`, called on an explicit command, change which store a bot has.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { withFileMutationLock } from '../../scripts/lib/helper-history.mjs';
import { call } from '../core/client.mjs';
import { CHAT_FILE, STORE_FILE, RECORD_DIR, ARCHIVE_FILE as ARCHIVE, RecordChat, chatStore, onRecord, parseLines } from './chat-store.mjs';

const SERVICE = fileURLToPath(new URL('../core/service.mjs', import.meta.url));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const syncDir = (dir) => { const fd = fs.openSync(dir, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };
function writeDurable(file, text) {
  const tmp = `${file}.${process.pid}.tmp`, fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file); syncDir(path.dirname(file));
}

/**
 * Keeps one writer alive per moved bot. The kernel lock decides who writes: if another writer (one a killed bridge left
 * behind) still holds it, this one simply tries again later. Saves never wait for it.
 */
export class RecordKeeper {
  constructor({ retryMs = 2000 } = {}) { this.retryMs = retryMs; this.cores = new Map(); this.closed = false; }
  keep(folder) {
    if (this.closed || this.cores.has(folder)) return;
    const core = { child: null, timer: null };
    this.cores.set(folder, core);
    const start = () => {
      let wanted = false; try { wanted = onRecord(folder); } catch { /* an unreadable store is not started */ }
      if (this.closed || !wanted) { this.cores.delete(folder); return; }
      const child = spawn(process.execPath, [SERVICE, path.join(folder, RECORD_DIR)], { stdio: 'ignore', env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=192' } });
      core.child = child;
      child.on('error', () => {});
      child.on('close', () => { core.child = null; if (this.closed) return; core.timer = setTimeout(start, this.retryMs); core.timer.unref?.(); });
      child.unref();
    };
    start();
  }
  close() { this.closed = true; for (const core of this.cores.values()) { clearTimeout(core.timer); try { core.child?.kill('SIGTERM'); } catch { /* gone */ } } this.cores.clear(); }
}

const exact = (text) => text.split('\n').filter(Boolean);

/** One command moves a bot at a time; the mark of a command that died is taken over. */
function holdMove(folder) {
  const file = path.join(folder, 'chat-store.moving');
  for (let n = 0; n < 2; n++) {
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 }); return () => fs.rmSync(file, { force: true }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const pid = Number(fs.readFileSync(file, 'utf8')) || 0;
      try { if (pid) process.kill(pid, 0); else throw new Error('dead'); } catch { fs.rmSync(file, { force: true }); continue; }
      break;
    }
  }
  throw new Error('This chat is being moved by another command. Nothing was changed.');
}

/** Puts this bot's chat on the record. The old file stays, untouched, as the read-only copy for undo. */
export async function moveToRecord(folder, { approved = false, botName } = {}) {
  if (!approved) throw new Error('Noam has not approved this move. Nothing was changed.');
  const release = holdMove(folder);
  try { return await copyToRecord(folder, botName || path.basename(folder)); } finally { release(); }
}

async function copyToRecord(folder, botName) {
  if (onRecord(folder)) return { ok: true, already: true };
  const directory = path.join(folder, RECORD_DIR), chatFile = path.join(folder, CHAT_FILE);
  // A copy that never became the store holds nothing the chat file does not; it must not keep words he deletes later. A killed
  // move's record service ends with its command (TC_CORE_PARENT_PID); it is waited for, never raced.
  const lock = path.join(directory, 'writer.lock');
  for (let n = 0; fs.existsSync(lock) && spawnSync('flock', ['--nonblock', lock, 'true']).status !== 0; n++) {
    if (n > 150) throw new Error('A record service of an earlier move still runs for this chat. Nothing was changed; try again.');
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const name of [directory, `${directory}.unfinished`, `${directory}.leaving`]) fs.rmSync(name, { recursive: true, force: true });
  fs.mkdirSync(path.join(directory, 'inbox'), { recursive: true, mode: 0o700 });
  const conversation = randomUUID(), source = (role, sender) => ({ id: randomUUID(), conversation, run: randomUUID(), sender, role, token: randomUUID() });
  const importer = source('importer', 'old-chat'), owner = source('owner', 'owner'), bot = source('bot', botName);
  writeDurable(path.join(directory, 'config.json'), JSON.stringify({ sources: [importer, owner, bot] }));
  const core = spawn(process.execPath, [SERVICE, directory], { stdio: 'ignore', env: { ...process.env, TC_CORE_PARENT_PID: String(process.pid) } });
  const gone = new Promise((r) => core.once('close', r));
  let copied;
  try {
    for (let n = 0; ; n++) { try { if ((await call(directory, owner.token, 'GET', '/view?limit=1')).status === 200) break; } catch { /* starting */ } if (n > 400 || core.exitCode !== null) throw new Error('The record could not be started. Nothing was changed.'); await delay(25); }
    if (!fs.existsSync(chatFile)) fs.writeFileSync(chatFile, '', { mode: 0o600, flag: 'a' }); // a bot nobody has written to yet
    copied = exact(fs.readFileSync(chatFile, 'utf8'));
    for (const [i, line] of copied.entries()) {
      const r = await call(directory, importer.token, 'POST', '/entries', { protocol: 1, id: randomUUID(), source: importer.id, token: importer.token, conversation, run: importer.run, sequence: i + 1,
        created: new Date(Number(JSON.parse(line).at) || Date.now()).toISOString(), action: 'legacy', expected: null, payload: { line, order: i + 1, reason: 'Copied from the old chat' } });
      if (r.status !== 200 || r.body.status !== 'accepted') throw new Error(`Line ${i + 1} of the chat could not be copied (${r.body.error}). Nothing was changed.`);
    }
    // From here both stores are closed for a moment: whatever was said during the copy is added, all of it is compared, then the store changes hands.
    return withFileMutationLock(chatFile, () => {
      const now = exact(fs.readFileSync(chatFile, 'utf8'));
      if (now.length < copied.length || copied.some((line, i) => now[i] !== line)) throw new Error('The old chat changed while it was copied. Nothing was changed; try again.');
      const record = new RecordChat(directory);
      try {
        for (const line of now.slice(copied.length)) record.append(JSON.parse(line));
        if (JSON.stringify(record.lines.all()) !== JSON.stringify(now)) throw new Error('The copy is not identical to the old chat. Nothing was changed.');
      } finally { record.lines.close(); }
      writeDurable(path.join(folder, STORE_FILE), JSON.stringify({ version: 1, store: 'record', at: new Date().toISOString() }));
      fs.renameSync(chatFile, path.join(folder, ARCHIVE)); syncDir(folder);
      return { ok: true, lines: now.length, addedDuringCopy: now.length - copied.length };
    }, { waitForWriter: true });
  } catch (error) {
    if (!onRecord(folder)) { core.kill('SIGTERM'); await gone; fs.rmSync(directory, { recursive: true, force: true }); }
    throw error;
  } finally { core.kill('SIGTERM'); }
}

/** Back to the old file, with everything said on the record included. */
export function moveToFile(folder) {
  const release = holdMove(folder);
  try { return copyToFile(folder); } finally { release(); }
}

function copyToFile(folder) {
  if (!onRecord(folder)) return { ok: true, already: true };
  const store = chatStore(folder), chatFile = path.join(folder, CHAT_FILE), directory = path.join(folder, RECORD_DIR);
  return withFileMutationLock(store.lock, () => withFileMutationLock(chatFile, () => {
    const text = store.text(), before = exact(fs.readFileSync(path.join(folder, ARCHIVE), 'utf8')).length;
    parseLines(text);
    writeDurable(chatFile, text);
    if (fs.readFileSync(chatFile, 'utf8') !== text) throw new Error('The old chat file could not be written. The bot stays on the record.');
    fs.renameSync(path.join(folder, STORE_FILE), path.join(folder, `${STORE_FILE}.returned`)); syncDir(folder);
    store.lines.close();
    // The chat file now holds every line, read back identical. The record and the older copy are removed: a second copy
    // would keep words he deletes later. The writer notices its folder is gone and ends.
    fs.renameSync(directory, `${directory}.leaving`);
    fs.rmSync(`${directory}.leaving`, { recursive: true, force: true });
    fs.rmSync(path.join(folder, ARCHIVE), { force: true });
    fs.rmSync(path.join(folder, `${STORE_FILE}.returned`), { force: true });
    return { ok: true, lines: exact(text).length, saidOnRecord: exact(text).length - before };
  }, { waitForWriter: true }), { waitForWriter: true });
}

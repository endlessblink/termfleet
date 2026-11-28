/**
 * The chat store: the only door to a bot's messages. Behind it is the old chat file or, for a moved bot, the conversation
 * record. The engine, the screens, the timers and the commands a bot runs all come through here, so a bot can live on the
 * record without a second engine or a second screen. Which one is used is one small file in the bot's folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { encode, MAX_ENTRY_BYTES } from '../core/envelope.mjs';
import { ChatLines } from '../core/chat-lines.mjs';

export const CHAT_FILE = 'chat.jsonl';
export const STORE_FILE = 'chat-store.json';
export const RECORD_DIR = 'record';
export const ARCHIVE_FILE = 'chat.before-record.jsonl';

/** Is this bot's chat on the record? Unreadable means refuse, never "the old file after all". */
export function onRecord(folder) {
  let text;
  try { text = fs.readFileSync(path.join(folder, STORE_FILE), 'utf8'); } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  const s = JSON.parse(text);
  if (s?.version !== 1 || s.store !== 'record') throw new Error('This chat\'s store is not readable.');
  return true;
}

class FileChat {
  constructor(folder, name = CHAT_FILE) { this.file = path.join(folder, name); this.lock = this.file; }
  text() { return fs.readFileSync(this.file, 'utf8'); }
  bytes(max = Infinity) {
    if (fs.statSync(this.file).size > max) throw new Error('History too large.');
    const bytes = fs.readFileSync(this.file);
    if (bytes.length > max) throw new Error('History too large.');
    return bytes;
  }
  /** The whole file, refusing a link, a special file or a cut-off end. */
  strictText(max = 64 * 1024 * 1024) {
    const fd = fs.openSync(this.file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size > max) throw Error('Chat unavailable');
      const text = fs.readFileSync(fd, 'utf8');
      if (!text.endsWith('\n')) throw Error('Incomplete chat');
      return text;
    } finally { fs.closeSync(fd); }
  }
  append(row) { fs.appendFileSync(this.file, JSON.stringify(row) + '\n', { mode: 0o600 }); }
  appendDurable(row) {
    const fd = fs.openSync(this.file, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_NOFOLLOW);
    try { if (!fs.fstatSync(fd).isFile()) throw Error('Invalid chat evidence file.'); fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  /** Puts `change(old)` in the place of one row; false when the row is not there. */
  replace(rowId, change) {
    const lines = fs.readFileSync(this.file, 'utf8').split('\n');
    const at = lines.findIndex((l) => { try { return JSON.parse(l).id === rowId; } catch { return false; } });
    if (at < 0) return false;
    lines[at] = JSON.stringify(change(JSON.parse(lines[at])));
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, lines.join('\n'), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    return true;
  }
  erase(rowId, marker) { return this.replace(rowId, () => marker); }
  sync(writable = false) { const fd = fs.openSync(this.file, writable ? 'r+' : 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
}

/**
 * The record side. A write is one durable file in the record's inbox (the same door every outside report uses); the
 * single writer takes it from there. So a save never waits for another process and survives any of them dying.
 */
export class RecordChat {
  constructor(directory) {
    this.directory = directory; this.lock = path.join(path.dirname(directory), 'chat-record');
    this.lines = new ChatLines(directory);
    const { sources } = JSON.parse(fs.readFileSync(path.join(directory, 'config.json'), 'utf8'));
    this.owner = sources.find((s) => s.role === 'owner'); this.bot = sources.find((s) => s.role === 'bot');
    if (!this.owner || !this.bot) throw new Error('This chat\'s record has no owner or bot.');
  }
  text() { return this.lines.text(); }
  bytes(max = Infinity) { const bytes = Buffer.from(this.text()); if (bytes.length > max) throw new Error('History too large.'); return bytes; }
  strictText(max = 64 * 1024 * 1024) {
    const text = this.text();
    if (this.lines.refused.length) throw Error('Chat unavailable'); // a refused line must be looked at before anything is decided on this history
    if (!text || Buffer.byteLength(text) > max) throw Error('Incomplete chat');
    return text;
  }
  submit(source, order, action, payload, { relatesTo = null, expected = null, recipient = null } = {}) {
    const envelope = { protocol: 1, id: randomUUID(), source: source.id, token: source.token, conversation: source.conversation, run: source.run,
      sequence: this.lines.nextSequence(source.id), created: new Date().toISOString(), action, payload, relatesTo, expected, ...(recipient ? { recipient } : {}) };
    const body = encode(envelope);
    if (Buffer.byteLength(body) > MAX_ENTRY_BYTES) throw new Error('This message is too long for the record.');
    const inbox = path.join(this.directory, 'inbox');
    // The name keeps the order in which things were said.
    const file = path.join(inbox, `${String(order).padStart(12, '0')}-${String(envelope.sequence).padStart(9, '0')}-${envelope.id}.json`), tmp = path.join(inbox, `.${envelope.id}.tmp`);
    fs.mkdirSync(inbox, { recursive: true, mode: 0o700 });
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, body); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    const dir = fs.openSync(inbox, 'r'); try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
    return envelope;
  }
  append(row) {
    const order = this.lines.lastOrder() + 1, line = JSON.stringify(row);
    if (row.role === 'operator') this.submit(this.owner, order, 'message', { line, order, assignedRun: this.bot.run }, { recipient: this.bot.sender });
    else {
      this.submit(this.bot, order, row.role === 'bot' ? 'message' : 'row', { line, order }, row.role === 'bot' ? { recipient: this.owner.sender } : {});
      this.settle(row, order);
    }
  }
  appendDurable(row) { this.append(row); }
  /** What the engine just said decides where his messages stand: a step means working, a reply or a failure ends them. */
  settle(row, order) {
    const ends = row.role === 'bot' && !row.side ? ['closed', 'Answered'] : ['error', 'needs-you'].includes(row.role) ? ['failed', 'The bot could not answer'] : row.role === 'note' && row.answered ? ['failed', 'Stopped by Noam'] : null;
    if (row.kept) return; // held for Retry, not over: the answer to the retry is what closes it
    if (!ends && row.role !== 'activity') return;
    for (const [id, open] of this.lines.openOwner()) {
      const said = JSON.parse(open.line);
      if (ends && Number.isFinite(row.answered) && said.at > row.answered) continue; // said after this turn began: still his to be answered
      if (!ends && open.state === 'working') continue;
      const [state, reason] = ends || ['working', 'The bot took it'];
      this.submit(this.bot, order, 'state', { state, reason }, { relatesTo: id, expected: { state: open.state, revision: open.revision } });
    }
  }
  replace(rowId, change) {
    const old = this.lines.all().map((l) => JSON.parse(l)).find((r) => r.id === rowId);
    if (!old) return false;
    const order = this.lines.lastOrder() + 1;
    this.submit(this.bot, order, 'row-change', { rowId, line: JSON.stringify(change(old)), order });
    return true;
  }
  /** His words are gone, the marker stays: from the record (by its writer) and from the retained copy of the old file. */
  erase(rowId, marker) {
    if (!this.lines.all().some((l) => JSON.parse(l).id === rowId)) return false;
    this.submit(this.owner, this.lines.lastOrder() + 1, 'erase', { rowId, line: JSON.stringify(marker), order: this.lines.lastOrder() + 1 });
    const copy = new FileChat(path.dirname(this.directory), ARCHIVE_FILE);
    if (fs.existsSync(copy.file)) copy.erase(rowId, marker);
    return true;
  }
  sync() { /* every write is already on disk before it returns */ }
}

const records = new Map();
/** The store of the bot whose folder this is. */
export function chatStore(folder) {
  if (!onRecord(folder)) return new FileChat(folder);
  const directory = path.join(folder, RECORD_DIR);
  const made = fs.statSync(path.join(directory, 'config.json'));
  const key = `${directory}:${made.dev}:${made.ino}`;
  for (const [k, store] of records) if (k !== key && k.startsWith(`${directory}:`)) { store.lines.close(); records.delete(k); }
  if (!records.has(key)) records.set(key, new RecordChat(directory));
  return records.get(key);
}
export const parseLines = (text) => text.split('\n').filter(Boolean).map((l) => JSON.parse(l));

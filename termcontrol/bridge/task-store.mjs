import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { loadLedger } from './requirements.mjs';

/**
 * One database as the source of truth for tasks (Noam 2026-11-02, R-22995, S2.32). Step 1: a lossless, repeatable import of the existing ledger
 * (every event kept once, keyed by its content hash) and the items it folds into, using the SAME folding code as today, so the numbers match exactly.
 */
const require = createRequire(import.meta.url);
/** SQLite is loaded on first use, and its one-line "experimental" notice is swallowed: this code runs inside commands bots read, which must stay quiet. */
function sqlite() {
  const emit = process.emitWarning;
  process.emitWarning = (warning, ...rest) => (/SQLite/i.test(String(warning?.message || warning)) ? undefined : emit.call(process, warning, ...rest));
  try { return require('node:sqlite'); } finally { process.emitWarning = emit; }
}
/** The real plan database. A test run (node --test sets NODE_TEST_CONTEXT, and its child processes inherit it) must never open it: on 6 Nov a full-suite run imported a one-task fixture into it three times and wiped the live plan until it was restored from its own generation snapshot. */
const REAL_PLAN_DB = path.join(os.homedir(), '.local/share/termfleet/plan-tasks.db');
export function openStore(file) {
  if (process.env.NODE_TEST_CONTEXT && path.resolve(String(file)) === REAL_PLAN_DB) throw Error('refusing to open the real plan database inside a test run; use a temporary database');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new (sqlite().DatabaseSync)(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
  db.exec(`CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT UNIQUE NOT NULL, at INTEGER, e TEXT, item_id TEXT, json TEXT NOT NULL);
           CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, status TEXT, topics TEXT, json TEXT NOT NULL);`);
  return db;
}

/** Adds every event line not yet stored; returns how many were new. The raw text is kept, so nothing is lost or reinterpreted. */
export function importLedgerText(db, text) {
  const insert = db.prepare('INSERT OR IGNORE INTO events (hash, at, e, item_id, json) VALUES (?, ?, ?, ?, ?)');
  let added = 0;
  db.exec('BEGIN');
  try {
    for (const line of text.split('\n')) {
      if (!line) continue;
      let row; try { row = JSON.parse(line); } catch { row = {}; }
      const r = insert.run(crypto.createHash('sha256').update(line).digest('hex'), Number(row.at) || null, row.e || null, row.id || null, line);
      added += Number(r.changes);
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  if (added || !db.prepare('SELECT COUNT(*) AS n FROM items').get().n) rebuildItems(db);
  return { events: added };
}

/** Folds the stored events into items with the existing ledger code (one reducer, not a second one to keep in step). */
export function rebuildItems(db) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-store-fold-'));
  try {
    const lines = db.prepare('SELECT json FROM events ORDER BY seq').all().map((r) => r.json);
    fs.writeFileSync(path.join(dir, 'ledger.jsonl'), lines.join('\n') + (lines.length ? '\n' : ''));
    const { items } = loadLedger({ dir });
    const put = db.prepare('INSERT OR REPLACE INTO items (id, status, topics, json) VALUES (?, ?, ?, ?)');
    db.exec('BEGIN; DELETE FROM items;');
    for (const it of items.values()) put.run(it.id, it.status, JSON.stringify(it.topics || []), JSON.stringify(it));
    db.exec('COMMIT');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

export function summarize(db) {
  const byStatus = {};
  for (const r of db.prepare('SELECT status, COUNT(*) AS n FROM items GROUP BY status').all()) byStatus[r.status] = Number(r.n);
  return { total: Number(db.prepare('SELECT COUNT(*) AS n FROM items').get().n), byStatus, events: Number(db.prepare('SELECT COUNT(*) AS n FROM events').get().n) };
}

/** Writes already-serialised ledger lines (one JSON event per line) into the database, once each; best effort by the caller. */
export function shadowAppend(db, text) {
  const insert = db.prepare('INSERT OR IGNORE INTO events (hash, at, e, item_id, json) VALUES (?, ?, ?, ?, ?)');
  for (const line of text.split('\n')) {
    if (!line) continue;
    let row; try { row = JSON.parse(line); } catch { row = {}; }
    insert.run(crypto.createHash('sha256').update(line).digest('hex'), Number(row.at) || null, row.e || null, row.id || null, line);
  }
}

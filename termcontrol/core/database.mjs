import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync, existsSync, chmodSync } from 'node:fs';

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000; PRAGMA secure_delete=ON;'); // erased words leave no bytes behind in the file
  const migrations = readdirSync(new URL('./migrations/', import.meta.url)).filter(n => /^\d+.*\.sql$/.test(n)).sort();
  const current = Number(db.prepare('PRAGMA user_version').get().user_version);
  if (current > migrations.length) throw new Error('INCOMPATIBLE_SCHEMA: use a newer core');
  for (let version = current + 1; version <= migrations.length; version++) {
    if (current > 0) {
      const backup = `${path}.before-${version}.sqlite`;
      if (existsSync(backup)) throw new Error(`Backup already exists: ${backup}`);
      db.prepare('VACUUM INTO ?').run(backup);
      const check = new DatabaseSync(backup, { readOnly: true });
      try {
        if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Backup integrity check failed');
      } finally { check.close(); }
      chmodSync(backup, 0o600);
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(readFileSync(new URL(`./migrations/${migrations[version - 1]}`, import.meta.url), 'utf8'));
      db.exec(`PRAGMA user_version=${version}; COMMIT`);
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return db;
}

export function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try { const value = action(); db.exec('COMMIT'); return value; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

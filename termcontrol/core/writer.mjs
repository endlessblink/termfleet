import { createServer } from 'node:http';
import { readFileSync, mkdirSync, readdirSync, unlinkSync, chmodSync, statfsSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, transaction } from './database.mjs';
import { validateEnvelope, applyEntry, currentView } from './record.mjs';
import { storeAttachment } from './attachments.mjs';
import { encode, MAX_ENTRY_BYTES } from './envelope.mjs';

const directory = process.argv[2];
if (!directory) throw new Error('Launch with service.mjs (kernel writer lock required)');
// Verify flock really owns the writer lock before opening SQLite, including direct launches.
const locks = readFileSync('/proc/locks', 'utf8');
const inode = String(statSync(join(directory, 'writer.lock')).ino);
if (!locks.split('\n').some(line => /FLOCK\s+ADVISORY\s+WRITE/.test(line) && line.split(/\s+/)[4] === String(process.pid) && line.split(/\s+/)[5]?.split(':')[2] === inode)) {
  throw new Error('WRITER_LOCK_REQUIRED: launch service.mjs');
}
const config = JSON.parse(readFileSync(join(directory, 'config.json'), 'utf8'));
const inboxDirectory = join(directory, 'inbox');
mkdirSync(inboxDirectory, { recursive: true, mode: 0o700 });
const db = openDatabase(join(directory, 'record.sqlite'));
transaction(db, () => {
  for (const source of config.sources) {
    db.prepare('INSERT OR IGNORE INTO conversations(id,created) VALUES(?,?)').run(source.conversation, new Date().toISOString());
    const existing = db.prepare('SELECT * FROM sources WHERE id=?').get(source.id);
    if (existing) {
      for (const key of ['conversation','run','sender','role','token']) if (existing[key] !== source[key]) throw new Error(`source identity changed: ${source.id}`);
    } else db.prepare('INSERT INTO sources(id,conversation,run,sender,role,token) VALUES(?,?,?,?,?,?)').run(source.id, source.conversation, source.run, source.sender, source.role, source.token);
  }
});
const log = (event, data) => console.log(JSON.stringify({ event, ...data }));
let scrub = true; // also at start: a writer killed right after an erase leaves the old pages in the log
const sourceFor = envelope => db.prepare('SELECT * FROM sources WHERE id=?').get(envelope.source);

function ingest(envelope) {
  const source = sourceFor(envelope);
  validateEnvelope(envelope, source);
  const encoded = encode(envelope);
  const duplicate = db.prepare('SELECT * FROM inbox WHERE id=? OR (source=? AND sequence=?)').get(envelope.id, envelope.source, envelope.sequence);
  if (duplicate) {
    if (duplicate.id !== envelope.id || duplicate.envelope !== encoded) throw new Error('IDENTITY_CONFLICT: event id or sequence reused');
    return { id: duplicate.id, status: duplicate.status, error: duplicate.error };
  }
  if (envelope.sequence <= source.sequence) throw new Error('STALE source sequence');
  const disk = statfsSync(directory);
  if (disk.bavail * disk.bsize < (config.reserveBytes ?? 16 * 1024 * 1024)) throw new Error('STORAGE_LOW: new work refused; saved inbox retained');
  transaction(db, () => {
    db.prepare("INSERT INTO inbox VALUES(?,?,?,?,'pending',NULL)").run(envelope.id, envelope.source, envelope.sequence, encoded);
    db.prepare('UPDATE conversations SET receipt_revision=receipt_revision+1 WHERE id=?').run(envelope.conversation);
  });
  drainPending();
  const row = db.prepare('SELECT status,error FROM inbox WHERE id=?').get(envelope.id);
  return { id: envelope.id, ...row };
}

function drainPending() {
  let advanced;
  do {
    advanced = false;
    for (const source of db.prepare('SELECT * FROM sources').all()) {
      const row = db.prepare("SELECT * FROM inbox WHERE source=? AND sequence=? AND status='pending'").get(source.id, source.sequence + 1);
      if (!row) continue;
      const e = JSON.parse(row.envelope);
      let error = null;
      transaction(db, () => {
        // Roll back the entire event, including any partially inserted rows, on rejection.
        db.exec('SAVEPOINT event');
        try { applyEntry(db, e, source, payload => storeAttachment(join(directory, 'attachments'), payload)); db.exec('RELEASE event'); }
        catch (failure) { db.exec('ROLLBACK TO event; RELEASE event'); error = failure.message; }
        db.prepare('UPDATE inbox SET status=?,error=? WHERE id=?').run(error ? 'rejected' : 'accepted', error, row.id);
        db.prepare('UPDATE sources SET sequence=? WHERE id=?').run(row.sequence, source.id);
        db.prepare('UPDATE conversations SET receipt_revision=receipt_revision+1 WHERE id=?').run(e.conversation);
      });
      if (e.action === 'erase' && !error) scrub = true;
      log(error ? 'entry-rejected' : 'entry-committed', { id: e.id, conversation: e.conversation, run: e.run, source: e.source, sequence: e.sequence, error });
      advanced = true;
    }
  } while (advanced);
}

function drainFiles() {
  for (const name of readdirSync(inboxDirectory).filter(n => n.endsWith('.json')).sort()) {
    const path = join(inboxDirectory, name);
    try {
      const raw = readFileSync(path, 'utf8');
      // A report from outside stays small; only a stored chat line may be longer.
      if (Buffer.byteLength(raw) > (JSON.parse(raw).payload?.line === undefined ? 65536 : MAX_ENTRY_BYTES)) throw new Error('report exceeds its size limit');
      ingest(JSON.parse(raw));
      // Commit first, remove second. Crash in between safely replays the same id.
      unlinkSync(path);
    } catch (error) {
      log('inbox-failure', { file: name, error: error.message });
      if (!error.message.startsWith('STORAGE_LOW') && !error.code?.includes('SQLITE')) renameSync(path, `${path}.failed`);
    }
  }
  drainPending();
  // After an erase the write-ahead log still holds the old pages: it is emptied as soon as no reader is in the middle of a read.
  if (scrub) { try { scrub = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy !== 0; } catch { /* tried again */ } }
}

const socket = join(directory, 'core.sock');
try { unlinkSync(socket); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const server = createServer(async (request, response) => {
  const send = (status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)); };
  try {
    if (request.headers['x-core-protocol'] !== '1') return send(426, { error: 'INCOMPATIBLE_CLIENT: protocol 1 required' });
    const token = request.headers.authorization?.replace(/^Bearer /, '');
    const source = db.prepare('SELECT * FROM sources WHERE token=?').get(token ?? '');
    if (!source) return send(403, { error: 'unauthorized' });
    const url = new URL(request.url, 'http://local');
    if (request.method === 'GET' && url.pathname === '/health') {
      if (source.role !== 'owner') return send(403, { error: 'owner gateway required' });
      return send(200, { asOf: new Date().toISOString(),
        failedReports: readdirSync(inboxDirectory).filter(name => name.endsWith('.failed')),
        pending: db.prepare("SELECT COUNT(*) AS count FROM inbox WHERE status='pending'").get().count });
    }
    if (request.method === 'GET' && url.pathname === '/view') {
      if ((url.searchParams.get('conversation') ?? source.conversation) !== source.conversation) return send(403, { error: 'conversation scope mismatch' });
      return send(200, currentView(db, source.conversation, { before: Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER), limit: Number(url.searchParams.get('limit') ?? 100) }));
    }
    if (request.method === 'GET' && url.pathname.startsWith('/reports/')) {
      const row = db.prepare('SELECT id,status,error FROM inbox WHERE id=? AND source=?').get(url.pathname.slice(9), source.id);
      return send(row ? 200 : 404, row ?? { error: 'report missing' });
    }
    if (request.method !== 'POST' || url.pathname !== '/entries') return send(404, { error: 'unknown route' });
    let body = '';
    for await (const part of request) { body += part; if (Buffer.byteLength(body) > 65536) return send(413, { error: 'report exceeds 64 KiB' }); }
    const envelope = JSON.parse(body);
    if (envelope.token !== token) return send(403, { error: 'source token mismatch' });
    const result = ingest(envelope);
    return send(result.status === 'rejected' ? 409 : result.status === 'pending' ? 202 : 200, result);
  } catch (error) { send(400, { error: error.message }); }
});
server.requestTimeout = 5000;
server.headersTimeout = 5000;
drainFiles();
const timer = setInterval(drainFiles, 100);
server.listen(socket, () => { chmodSync(socket, 0o600); log('ready', { pid: process.pid, protocol: 1 }); });
for (const signal of ['SIGTERM','SIGINT']) process.on(signal, () => {
  clearInterval(timer);
  server.close(() => { db.close(); process.exit(0); });
});

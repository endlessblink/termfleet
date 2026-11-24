import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Node's own database, loaded only when a chat on the record is read: an older Node (20) has none and must still serve every other bot. */
function database() {
  const emit = process.emitWarning;
  process.emitWarning = (warning, ...rest) => (/SQLite/.test(String(warning)) ? undefined : emit.call(process, warning, ...rest));
  try { return createRequire(import.meta.url)('node:sqlite').DatabaseSync; }
  catch { throw new Error(`This chat is on the record, which needs Node 22 or newer (this is ${process.version}).`); }
  finally { process.emitWarning = emit; }
}

/**
 * A conversation's chat as exact lines, read straight from the record (never written here). What a caller saved a moment
 * ago is still a file in the inbox: it is shown too, so a reader always sees its own words, also while the writer is down.
 * A line the writer refused is shown as well, and named in `refused`, so nothing said is ever lost silently.
 */
export class ChatLines {
  constructor(directory) { this.directory = directory; this.db = null; this.reset(); }
  reset() { this.lines = new Map(); this.seen = new Set(); this.ordinal = 0; this.refusedSeen = ''; this.refused = []; this.changes = new Map(); }
  open() {
    if (this.db) return this.db;
    const file = join(this.directory, 'record.sqlite');
    if (!existsSync(file)) throw new Error('This chat is on the record, but its record is missing.');
    this.db = new (database())(file, { readOnly: true });
    this.db.exec('PRAGMA busy_timeout=2000;');
    return this.db;
  }
  close() { this.db?.close(); this.db = null; this.reset(); }

  /** order -> the line; a later version of a row takes its place. */
  take(id, action, payload, into) {
    if (typeof payload?.line !== 'string' || into.seen.has(id)) return;
    into.seen.add(id);
    // Erased words are dropped from what this reader remembers too.
    if (action === 'erase') for (const [order, line] of into.lines) if (JSON.parse(line).id === payload.rowId) into.lines.set(order, payload.line);
    if (action === 'row-change' || action === 'erase') { const last = into.changes.get(payload.rowId); if (!last || last.order < payload.order) into.changes.set(payload.rowId, payload); }
    else into.lines.set(payload.order, payload.line);
  }

  waiting() {
    const inbox = join(this.directory, 'inbox');
    let names = []; try { names = readdirSync(inbox).filter((n) => /\.json(\.failed)?$/.test(n) && !n.startsWith('.')).sort(); } catch { return []; }
    return names.flatMap((name) => { try { return [JSON.parse(readFileSync(join(inbox, name), 'utf8'))]; } catch { return []; } }); // taken by the writer meanwhile
  }

  refresh() {
    // The inbox is listed before the record is read: an entry moving from one to the other is seen at least once.
    const pending = this.waiting();
    const db = this.open();
    for (const row of db.prepare("SELECT ordinal,id,kind,payload FROM entries WHERE ordinal>? AND kind IN ('legacy-unknown','owner-message','bot-answer','chat-row','chat-row-change','chat-row-erase') ORDER BY ordinal").all(this.ordinal)) {
      this.ordinal = row.ordinal;
      this.take(row.id, { 'chat-row-change': 'row-change', 'chat-row-erase': 'erase' }[row.kind] || 'row', JSON.parse(row.payload), this);
    }
    this.refused = [];
    for (const row of db.prepare("SELECT id,envelope,error FROM inbox WHERE status='rejected'").all()) {
      const e = JSON.parse(row.envelope);
      if (typeof e.payload?.line === 'string') { this.refused.push({ id: row.id, error: row.error }); if (e.action !== 'erase') this.take(e.id, e.action, e.payload, this); }
    }
    const extra = { lines: new Map(this.lines), seen: new Set(this.seen), changes: new Map(this.changes) };
    for (const e of pending) this.take(e.id, e.action, e.payload, extra);
    return extra;
  }

  all() {
    const { lines, changes } = this.refresh();
    return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, line]) => {
      if (!changes.size) return line;
      const change = changes.get(JSON.parse(line).id);
      return change ? change.line : line;
    });
  }
  text() { const all = this.all(); return all.length ? all.join('\n') + '\n' : ''; }
  lastOrder() { const { lines, changes } = this.refresh(); return Math.max(0, ...lines.keys(), ...[...changes.values()].map((c) => c.order)); }

  /** The next number of one source: everything accepted, refused or still waiting counts. */
  nextSequence(source) {
    const waiting = this.waiting(), db = this.open(); // inbox first, as everywhere: what moves on meanwhile is then in the record
    const known = db.prepare('SELECT MAX(sequence) AS n FROM inbox WHERE source=?').get(source)?.n || 0;
    const stored = db.prepare('SELECT sequence AS n FROM sources WHERE id=?').get(source)?.n || 0;
    return Math.max(known, stored, 0, ...waiting.filter((e) => e.source === source).map((e) => e.sequence)) + 1;
  }
  /** Owner messages the record still counts as open, with the state the next change must name. */
  openOwner() {
    const waiting = this.waiting(), db = this.open(), out = new Map();
    const stored = new Set();
    for (const row of db.prepare("SELECT id FROM entries WHERE kind='owner-message'").all()) stored.add(row.id);
    for (const row of db.prepare("SELECT e.id,e.payload,s.state,s.revision FROM states s JOIN entries e ON e.id=s.entry WHERE e.kind='owner-message' AND s.state IN ('waiting','delivered','received','working')").all()) out.set(row.id, { state: row.state, revision: row.revision, line: JSON.parse(row.payload).line });
    for (const e of waiting) {
      if (e.action === 'message' && e.payload?.line && JSON.parse(e.payload.line).role === 'operator' && !out.has(e.id) && !stored.has(e.id)) out.set(e.id, { state: 'waiting', revision: 1, line: e.payload.line });
      if (e.action === 'state' && out.has(e.relatesTo) && out.get(e.relatesTo).revision === e.expected?.revision) {
        if (['closed', 'failed', 'dismissed'].includes(e.payload.state)) out.delete(e.relatesTo);
        else out.set(e.relatesTo, { ...out.get(e.relatesTo), state: e.payload.state, revision: e.expected.revision + 1 });
      }
    }
    return out;
  }
}

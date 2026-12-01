// Bounded repair of the five known synthetic test receipts. Never reads a key
// or emits receipt bodies/signatures; other rows are preserved byte-for-byte.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const CLEANUP_WINDOW = Object.freeze({
  from: Date.parse('2026-12-01T23:07:50.536Z'), until: Date.parse('2026-12-01T23:14:00Z'),
});
const hash = value => createHash('sha256').update(value).digest('hex');
function open(logPath, writable) {
  const fd = fs.openSync(logPath, (writable ? fs.constants.O_RDWR : fs.constants.O_RDONLY) | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.uid === process.getuid() && stat.nlink === 1 && !(stat.mode & 0o077), 'Receipt log must be one private owned regular file');
    return { fd, stat };
  } catch (error) { fs.closeSync(fd); throw error; }
}
function selected(bytes) {
  const rows = [];
  for (let start = 0; start < bytes.length;) {
    const end = bytes.indexOf(10, start);
    assert.ok(end !== -1, 'A partial last row requires a fresh inspection');
    const raw = bytes.subarray(start, end), text = raw.toString('utf8');
    let row;
    try { row = JSON.parse(text); } catch { throw Error('Malformed receipt row; nothing may be changed'); }
    const fixture = row.bot === 'Recovery probe' && row.text === 'Calculate six times seven.'
      || ['Deadcancelled', 'Deadblocked'].includes(row.bot) && row.text === 'hello';
    if (fixture
      && row.at >= CLEANUP_WINDOW.from && row.at < CLEANUP_WINDOW.until) {
      assert.match(row.id, /^[a-zA-Z0-9_-]+$/); assert.match(row.botId, /^[a-zA-Z0-9_-]+$/);
      const key = Object.hasOwn(row, 'sig') ? 'sig' : Object.hasOwn(row, 'rev') ? 'rev' : null;
      const match = key && new RegExp(`"${key}"(?=\\s*:\\s*"[a-f0-9]{64}"\\s*}\\s*$)`).exec(text);
      assert.ok(match && !(Object.hasOwn(row, 'sig') && Object.hasOwn(row, 'rev')), 'Synthetic receipt signature shape changed');
      rows.push({ id: row.id, botId: row.botId, fixture: row.bot, at: row.at, start, length: raw.length,
        digest: hash(raw), keyOffset: start + Buffer.byteLength(text.slice(0, match.index)) + 1, state: key === 'sig' ? 'valid-shaped' : 'invalidated' });
    }
    start = end + 1;
  }
  assert.equal(rows.length, 5, 'Expected exactly five known synthetic receipts; inspect ambiguity before changing anything');
  assert.equal(new Set(rows.map(row => row.id)).size, 5, 'Synthetic receipt IDs must be distinct');
  for (const [fixture, expected] of [['Recovery probe', 3], ['Deadcancelled', 1], ['Deadblocked', 1]]) {
    assert.equal(rows.filter(row => row.fixture === fixture).length, expected, 'Synthetic receipt distribution changed');
  }
  return rows;
}
function sameFile(logPath, stat) {
  const current = fs.lstatSync(logPath);
  assert.ok(current.isFile() && current.dev === stat.dev && current.ino === stat.ino, 'Receipt log was replaced; inspect the active file again');
}
export function inspectSyntheticReceipts(logPath) {
  const { fd, stat } = open(logPath, false);
  try {
    const entries = selected(fs.readFileSync(fd)); sameFile(logPath, stat);
    return { path: logPath, dev: stat.dev, ino: stat.ino, entries };
  } finally { fs.closeSync(fd); }
}
export function invalidateReviewedSyntheticReceipts(review) {
  const { fd, stat } = open(review.path, true);
  try {
    assert.equal(stat.dev, review.dev); assert.equal(stat.ino, review.ino);
    const before = fs.readFileSync(fd), entries = selected(before);
    assert.deepEqual(entries, review.entries, 'Selected receipts changed since inspection');
    sameFile(review.path, stat);
    const expected = Buffer.from(before);
    for (const entry of entries.filter(row => row.state === 'valid-shaped')) {
      const current = Buffer.alloc(entry.length);
      assert.equal(fs.readSync(fd, current, 0, current.length, entry.start), current.length);
      assert.equal(hash(current), entry.digest, 'Synthetic receipt changed before invalidation');
      sameFile(review.path, stat);
      assert.equal(fs.writeSync(fd, Buffer.from('rev'), 0, 3, entry.keyOffset), 3);
      expected.write('rev', entry.keyOffset, 'ascii');
    }
    fs.fsyncSync(fd); sameFile(review.path, stat);
    const after = Buffer.alloc(expected.length);
    assert.equal(fs.readSync(fd, after, 0, after.length, 0), after.length);
    assert.ok(after.equals(expected), 'Unexpected change to pre-existing bytes; inspect before claiming cleanup');
    assert.ok(selected(after).every(row => row.state === 'invalidated'));
    return { invalidatedIds: entries.map(row => row.id), unrelatedOriginalBytesPreserved: true,
      originalBytes: before.length, appendBytesObserved: fs.fstatSync(fd).size - before.length };
  } finally { fs.closeSync(fd); }
}

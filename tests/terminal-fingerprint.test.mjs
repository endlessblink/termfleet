// Release procedure (manager, 26 Nov): before any switch every saved terminal is fingerprinted, and the read-back compares against it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const load = async () => { try { return await import('../scripts/lib/terminal-fingerprint.mjs'); } catch { return {}; } };
const save = (dir, id, text, ageDays = 0) => { const f = path.join(dir, `${Buffer.from(id).toString('hex')}.scrollback`); fs.writeFileSync(f, text); const t = Date.now() / 1000 - ageDays * 86400; fs.utimesSync(f, t, t); return f; };

test('the read-back tells unchanged, grown, rewritten, expired and lost saved terminals apart; only lost fails', async (t) => {
  const { takeFingerprint, compareFingerprint } = await load();
  assert.equal(typeof takeFingerprint, 'function', 'a fingerprint can be taken');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-fp-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'sessions'), out = path.join(root, 'prints'); fs.mkdirSync(dir);
  save(dir, 'terminal-same', 'quiet card'); const grown = save(dir, 'terminal-grown', 'running');
  const rewritten = save(dir, 'terminal-rewritten', 'old text'); const lost = save(dir, 'terminal-lost', 'recent text');
  const old = save(dir, 'terminal-old', 'untouched for weeks', 40);
  const taken = takeFingerprint({ dir, out, reason: 'test' });
  assert.equal(taken.count, 5); assert.ok(fs.existsSync(taken.file));
  fs.appendFileSync(grown, ' and more'); fs.writeFileSync(rewritten, 'other'); fs.rmSync(lost); fs.rmSync(old);
  const r = compareFingerprint(JSON.parse(fs.readFileSync(taken.file, 'utf8')), { dir });
  assert.deepEqual([r.unchanged, r.appended, r.rewritten, r.expired, r.lost], [['terminal-same'], ['terminal-grown'], ['terminal-rewritten'], ['terminal-old'], ['terminal-lost']]);
  assert.equal(r.intact, false);
});

test('the switch stops nothing before the saved terminals are fingerprinted, and refuses when it cannot store one', () => {
  const source = fs.readFileSync(new URL('../scripts/termfleet-stop-all.mjs', import.meta.url), 'utf8');
  const print = source.indexOf('takeFingerprint('), kill = source.indexOf('process.kill(');
  assert.ok(print > 0 && print < kill, 'the fingerprint is taken before any process is signalled');
  assert.match(source.slice(print, kill), /process\.exit\(1\)/, 'a fingerprint that cannot be stored stops the switch');
});

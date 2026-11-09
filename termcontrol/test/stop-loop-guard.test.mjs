import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// S2.82 (Noam R-25635, 9 Nov): a Stop gate blocked the same turn 9 times in a row until Claude Code overrode it, burning
// money and changing nothing. A gate may block a few times with the same reason; after that it lets the turn end and
// records that it looped, so the timed sweep tells Noam instead of the loop burning tokens.
const load = async () => { const mod = await import('../../scripts/lib/stop-loop-guard.mjs').catch(() => null); assert.ok(mod, 'the loop guard exists'); return mod; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-loop-'));

test('the same gate with the same reason blocks 3 times, then lets the turn end and records the loop', async () => {
  const { stopGuard } = await load();
  const dir = tmp();
  const ask = (reason, now) => stopGuard({ session: 's1', gate: 'live-gate', reason, now, dir });
  assert.equal(ask('say the live line', 1000).block, true);
  assert.equal(ask('say the live line', 2000).block, true);
  assert.equal(ask('say the live line', 3000).block, true);
  const fourth = ask('say the live line', 4000);
  assert.equal(fourth.block, false);
  assert.equal(fourth.escaped, true);
  const rows = fs.readFileSync(path.join(dir, 'stop-loop-escapes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].gate, 'live-gate');
});

test('a different reason, another session, another gate, or a long pause starts a fresh count', async () => {
  const { stopGuard } = await load();
  const dir = tmp();
  for (let n = 0; n < 3; n++) stopGuard({ session: 's1', gate: 'g', reason: 'a', now: 1000 + n, dir });
  assert.equal(stopGuard({ session: 's1', gate: 'g', reason: 'b', now: 2000, dir }).block, true);
  assert.equal(stopGuard({ session: 's2', gate: 'g', reason: 'a', now: 2001, dir }).block, true);
  assert.equal(stopGuard({ session: 's1', gate: 'h', reason: 'a', now: 2002, dir }).block, true);
  for (let n = 0; n < 3; n++) stopGuard({ session: 's3', gate: 'g', reason: 'a', now: 1000 + n, dir });
  assert.equal(stopGuard({ session: 's3', gate: 'g', reason: 'a', now: 1000 + 60 * 60_000, dir }).block, true);
});

test('every Stop gate that blocks goes through the guard, and the sweep reports an escape', () => {
  const read = (p) => { try { return fs.readFileSync(new URL(p, import.meta.url), 'utf8'); } catch { return ''; } };
  for (const f of ['termfleet-live-gate', 'termfleet-claim-gate', 'termfleet-no-patch-gate']) assert.ok(read(`../../scripts/${f}.mjs`).includes('stopGuard'), `${f} uses the loop guard`);
  assert.ok(read('../bridge/catch-all-sweep.mjs').includes('stop-loop-escapes'), 'the sweep reads the escapes');
});

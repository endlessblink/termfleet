// The clean-up plan for leftover held-message files is a dry run: it classifies every file and changes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { planHeldMigration, renderHeldMigration } from '../../scripts/held-messages-migrate.mjs';

const from = (id, text) => `[Message from the bot "fixture" (bot:${id}), sent through TermFleet.] ${text}`;
const line = (row) => JSON.stringify(row) + '\n';
function snapshot(dir) {
  const out = {};
  const walk = (folder) => { for (const name of fs.readdirSync(folder).sort()) { const file = path.join(folder, name); const stat = fs.statSync(file); if (stat.isDirectory()) walk(file); else out[path.relative(dir, file)] = `${stat.size}:${stat.mtimeMs}:${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`; } };
  walk(dir);
  return out;
}

test('every kind of leftover is classified, no text is printed, and nothing on disk changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-held-migrate-'));
  try {
    const now = Date.parse('2026-11-17T08:00:00Z'), old = Date.parse('2026-10-26T15:04:00Z');
    // 1. Closed and archived, sender status recorded.
    const queued = line({ id: 'r1', at: old, pane: 'terminal-a', text: from('fecef58f219d', 'SECRET WORDS one') });
    const archive = path.join(dir, 'quarantine', '11111111-1111-4111-8111-111111111111');
    fs.mkdirSync(archive, { recursive: true });
    fs.writeFileSync(path.join(archive, 'queued.jsonl'), queued);
    fs.writeFileSync(path.join(archive, 'manifest.json'), JSON.stringify({ version: 1, id: path.basename(archive), pane: 'terminal-a', quarantinedAt: old + 3_600_000, reason: 'old-dead-target', receiptState: 'not-attempted',
      targets: [{ rowId: 'r1', at: old, pane: 'terminal-a', sender: 'fecef58f219d' }], files: [{ source: 'terminal-a.jsonl', saved: 'queued.jsonl', sha256: createHash('sha256').update(queued).digest('hex'), bytes: queued.length }] }));
    fs.writeFileSync(path.join(archive, 'status-fecef58f219d.json'), '{"recorded":true}');
    fs.writeFileSync(path.join(dir, 'terminal-a.jsonl.quarantine'), JSON.stringify({ version: 1, id: path.basename(archive), pane: 'terminal-a' }));
    // 2. Read by the agent.
    fs.writeFileSync(path.join(dir, 'terminal-b.jsonl.inflight.76f29765-4934-4e4c-818b-6ea1d2fc9da3.received'), line({ id: 'r2', at: old, pane: 'terminal-b', text: 'SECRET WORDS two', sessionId: 's', provider: 'codex' }));
    // 3. Legacy never-delivered file from the October code.
    fs.writeFileSync(path.join(dir, 'terminal-c.jsonl.undelivered'), line({ at: old, pane: 'terminal-c', text: from('315a7bfa1cef', 'SECRET WORDS three') }) + line({ at: old + 1000, pane: 'terminal-c', text: 'SECRET WORDS four' }));
    // 4. Still live, and a marker whose archive is missing.
    fs.writeFileSync(path.join(dir, 'terminal-d.jsonl'), line({ id: 'r5', at: now - 1000, pane: 'terminal-d', text: from('abcdef012345', 'SECRET WORDS five') }));
    fs.writeFileSync(path.join(dir, 'terminal-e.jsonl.quarantine'), JSON.stringify({ version: 1, id: '22222222-2222-4222-8222-222222222222', pane: 'terminal-e' }));
    fs.writeFileSync(path.join(dir, '.told.json'), '[]');

    const before = snapshot(dir);
    const plan = planHeldMigration({ dir, now });
    const printed = renderHeldMigration(plan);
    assert.deepEqual(snapshot(dir), before, 'a dry run changes nothing: same files, sizes, times and bytes');

    const by = Object.fromEntries(plan.items.map((item) => [item.pane, item]));
    assert.equal(by['terminal-a'].action, 'KEEP-ARCHIVE');
    assert.deepEqual(by['terminal-a'].sendersRecorded, ['fecef58f219d']);
    assert.equal(by['terminal-a'].intact, true);
    assert.equal(by['terminal-b'].action, 'WOULD-MOVE');
    assert.equal(by['terminal-c'].action, 'WOULD-ARCHIVE');
    assert.equal(by['terminal-c'].rows, 2);
    assert.deepEqual(by['terminal-c'].senders, ['315a7bfa1cef']);
    assert.equal(by['terminal-c'].fromOtherAgents, 1);
    assert.equal(by['terminal-c'].ageDays, 21);
    assert.equal(by['terminal-d'].action, 'LEAVE');
    assert.equal(by['terminal-e'].kind, 'marker-without-archive');
    assert.equal(by['terminal-e'].action, 'LEAVE');
    assert.deepEqual(plan.summary, { files: 5, keepArchive: 1, wouldMove: 1, wouldArchive: 1, leave: 2 });
    assert.match(printed, /^DRY RUN: nothing is changed\./);
    assert.doesNotMatch(printed + JSON.stringify(plan), /SECRET WORDS/, 'message text never leaves the files');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a tampered archive is not called safe, and a missing folder is reported plainly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-held-migrate-'));
  try {
    const archive = path.join(dir, 'quarantine', '33333333-3333-4333-8333-333333333333');
    fs.mkdirSync(archive, { recursive: true });
    fs.writeFileSync(path.join(archive, 'queued.jsonl'), 'changed after archiving\n');
    fs.writeFileSync(path.join(archive, 'manifest.json'), JSON.stringify({ version: 1, id: path.basename(archive), pane: 'terminal-x', targets: [], files: [{ saved: 'queued.jsonl', sha256: '0'.repeat(64) }] }));
    fs.writeFileSync(path.join(dir, 'terminal-x.jsonl.quarantine'), JSON.stringify({ id: path.basename(archive), pane: 'terminal-x' }));
    const plan = planHeldMigration({ dir });
    assert.equal(plan.items[0].action, 'LEAVE');
    assert.equal(plan.items[0].intact, false);
    assert.match(renderHeldMigration(planHeldMigration({ dir: path.join(dir, 'nope') })), /does not exist/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

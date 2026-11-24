import { test } from 'node:test';
import { importThirtyNine, rejectsUnsafe } from './fixture.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, symlinkSync, renameSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspace, privateWorkspace, capture, digest } from './snapshot.mjs';
import { prepare, importItems, recordItems, verify } from './index.mjs';
import { startPrivateCore } from './runner.mjs';

test('import keeps 39 open requests with exact rows, attachments, questions and restart-safe replay', importThirtyNine);
test('malformed history fails closed and destinations outside private workspaces are refused', rejectsUnsafe);

function durableFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'tc-d-'));
  const parent = join(root, 'd'), systemTemp = join(root, 't');
  mkdirSync(parent, { mode: 0o700 }); mkdirSync(systemTemp, { mode: 0o700 });
  const previous = process.env.TMPDIR;
  process.env.TMPDIR = systemTemp;
  t.after(() => { if (previous === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previous; rmSync(root, { recursive: true, force: true }); });
  return { root, parent, systemTemp };
}

test('durable imports require an explicit private parent and retain its exact identity', t => {
  const { root, parent, systemTemp } = durableFixture(t);
  const temporary = workspace();
  assert.ok(temporary.startsWith(systemTemp + '/'));
  assert.equal(JSON.parse(readFileSync(join(temporary, 'private-import.json'))).version, 1);
  const directory = workspace({ parent });
  assert.ok(!directory.startsWith(tmpdir() + '/'));
  assert.equal(privateWorkspace(directory), directory);
  const markerPath = join(directory, 'private-import.json');
  const marker = readFileSync(markerPath);
  const arbitrary = mkdtempSync(join(parent, 'termcontrol-import-'));
  assert.throws(() => privateWorkspace(arbitrary), /PRIVATE_IMPORT_WORKSPACE_REQUIRED/);
  copyFileSync(markerPath, join(arbitrary, 'private-import.json'));
  assert.throws(() => privateWorkspace(arbitrary), /PRIVATE_IMPORT_WORKSPACE_REQUIRED/, 'copied markers do not authorize another directory');
  const linked = join(root, 'linked-parent'); symlinkSync(parent, linked);
  assert.throws(() => workspace({ parent: linked }), /PRIVATE_IMPORT_PARENT_REQUIRED/);
  chmodSync(parent, 0o755);
  assert.throws(() => workspace({ parent }), /PRIVATE_IMPORT_PARENT_REQUIRED/);
  assert.throws(() => privateWorkspace(directory), /PRIVATE_IMPORT_WORKSPACE_REQUIRED/);
  chmodSync(parent, 0o700);
  assert.equal(privateWorkspace(directory), directory);
  const tooLong = join(root, 'x'.repeat(80)); mkdirSync(tooLong, { mode: 0o700 });
  assert.throws(() => workspace({ parent: tooLong }), /PRIVATE_IMPORT_PATH_TOO_LONG/);
  writeFileSync(markerPath, JSON.stringify({ purpose: 'S1.6-private-import', version: 1 }));
  assert.throws(() => privateWorkspace(directory), /PRIVATE_IMPORT_WORKSPACE_REQUIRED/, 'a temporary marker cannot authorize durable storage');
  writeFileSync(markerPath, marker);
  const moved = join(root, 'moved'); renameSync(parent, moved);
  assert.throws(() => privateWorkspace(join(moved, directory.split('/').at(-1))), /PRIVATE_IMPORT_WORKSPACE_REQUIRED/);
  renameSync(moved, parent);
  assert.equal(privateWorkspace(directory), directory);
});

test('synthetic durable import runs in place and keeps attachment paths valid after core restart', async t => {
  const { root, parent } = durableFixture(t);
  const directory = workspace({ parent }), original = join(root, 'old-bot'); mkdirSync(original, { mode: 0o700 });
  const botId = 'durable-fixture', at = 1700000000000, bytes = Buffer.from('synthetic picture bytes');
  const picture = join(original, 'picture.png'); writeFileSync(picture, bytes);
  writeFileSync(join(original, 'bot.json'), JSON.stringify({ id: botId }));
  writeFileSync(join(original, 'chat.jsonl'), JSON.stringify({ id: 'original-message', role: 'operator', at, text: 'Original exact words', attachments: [{ path: picture, kind: 'image' }] }) + '\n');
  const ledgerFile = join(root, 'ledger.jsonl');
  writeFileSync(ledgerFile, JSON.stringify({ v: 1, e: 'capture', id: 'R-1', n: 1, words: 'Original open request', source: `bot:${botId}`, at, topics: [], part: 1, of: 1 }) + '\n');
  const backup = capture({ directory, botDirectory: original, ledgerFile, ownerWordsFile: join(root, 'missing-owner-words') });
  const manifest = prepare({ directory, backup, botId });
  let stop = await startPrivateCore(directory, manifest);
  try {
    await importItems(directory, manifest);
    const result = await verify(directory, manifest);
    assert.equal(result.openRequests, 1); assert.equal(result.storedAttachments, 1);
    const attachment = (await recordItems(directory, manifest)).find(entry => entry.kind === 'attachment');
    assert.ok(attachment.payload.location.startsWith(directory + '/'));
    assert.equal(digest(readFileSync(attachment.payload.location)), digest(bytes));
    await stop(); stop = await startPrivateCore(directory, manifest);
    await importItems(directory, manifest);
    assert.deepEqual(await verify(directory, manifest), result);
    const reopened = (await recordItems(directory, manifest)).find(entry => entry.id === attachment.id);
    assert.equal(reopened.payload.location, attachment.payload.location);
    assert.equal(digest(readFileSync(reopened.payload.location)), digest(bytes));
    assert.equal(privateWorkspace(directory), directory);
  } finally { await stop(); }
});

test('waiting messages saved as plain text import exactly, with no invented time', async t => {
  const { root, parent } = durableFixture(t);
  const directory = workspace({ parent }), original = join(root, 'old-bot'); mkdirSync(original, { mode: 0o700 });
  const botId = 'text-queue-fixture', words = ['I dont see any animations', 'מילה שנייה'];
  writeFileSync(join(original, 'bot.json'), JSON.stringify({ id: botId, queued: words, blocked: { queued: ['blocked words'] } }));
  writeFileSync(join(original, 'chat.jsonl'), '');
  const ledgerFile = join(root, 'ledger.jsonl'); writeFileSync(ledgerFile, '');
  const backup = capture({ directory, botDirectory: original, ledgerFile, ownerWordsFile: join(root, 'missing-owner-words') });
  const manifest = prepare({ directory, backup, botId });
  const stop = await startPrivateCore(directory, manifest);
  try {
    await importItems(directory, manifest);
    const result = await verify(directory, manifest);
    assert.equal(result.queued, 3);
    const rows = (await recordItems(directory, manifest)).filter(row => row.kind === 'legacy-unknown');
    assert.deepEqual(rows.map(row => row.payload.legacy.original), [...words, 'blocked words']);
    assert.deepEqual(rows.map(row => row.payload.text), [...words, 'blocked words'], 'the words stay readable');
    assert.ok(rows.every(row => row.payload.legacy.originalTime === null));
    assert.ok(manifest.entries.every(entry => entry.flags.includes('missing-or-invalid-time: envelope uses snapshot time')));
  } finally { await stop(); }
});

import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspace, capture, readSnapshot } from './snapshot.mjs';
import { prepare, sourceItems, importedView, readImportedView, importItems, recordItems, verify } from './index.mjs';
import { startPrivateCore } from './runner.mjs';
import { itemsView } from '../../bridge/requirements.mjs';
import { projectInteractiveQuestions } from '../../bridge/interactive-questions.mjs';

export async function importThirtyNine(t) {
  const original = mkdtempSync(join(tmpdir(), 'old-health-chat-'));
  const directory = workspace();
  t.after(() => { rmSync(original, { recursive: true, force: true }); rmSync(directory, { recursive: true, force: true }); });
  const botId = '92e6640f5c55', at = 1700000000000;
  const picture = join(original, 'picture.png'); writeFileSync(picture, Buffer.from([0, 255, 1, 2]));
  const chat = [
    { id: 'owner1', at, role: 'operator', text: '  Exact words\nמילה!  ', attachments: [{ path: picture, kind: 'image' }], images: 1 },
    { id: 'q1', at: at + 1, role: 'bot', text: 'choose', question: { text: 'Which?', options: ['A', 'B'] } },
    { id: 'q2', at: at + 2, role: 'bot', text: 'choose again', question: { text: 'Another?', options: ['C', 'D'] } },
    { id: 'a2', at: at + 3, role: 'operator', text: 'C', answerTo: 'q2' },
    { id: 't1', at, role: 'terminal-ask', text: 'Waiting for you', settled: false },
    { id: 'count-only', at, role: 'operator', text: 'picture gone', images: 2 },
    { id: 'duplicate', role: 'event', text: 'same' }, { id: 'duplicate', role: 'event', text: 'same' },
  ];
  const bot = { id: botId, helperEvents: { h1: { at, state: 'delivered', text: 'exact helper result', identity: { pane: 'one' } } },
    queued: [{ at, text: 'queued exact words', status: 'unsure' }], blocked: { queued: [{ at, text: 'blocked queue' }] } };
  const ledger = [];
  for (let n = 1; n <= 42; n++) {
    ledger.push({ v: 1, e: 'capture', id: `R-${n}`, n, words: ` Exact request ${n}\n`, at, project: 'health', source: `bot:${botId}`, msgId: 'owner1', topics: [], part: 1, of: 1 });
    if (n > 39) ledger.push({ v: 1, e: 'status', id: `R-${n}`, status: 'done', at: at + 1, note: 'exact status', by: 'helper' });
  }
  ledger.push({ v: 1, e: 'capture', id: 'R-999', n: 999, words: 'unrelated bot', source: 'bot:other', at });
  const ledgerDirectory = join(original, 'requirements'); mkdirSync(ledgerDirectory);
  const ledgerFile = join(ledgerDirectory, 'ledger.jsonl'), ownerWordsFile = join(original, 'owner-words.jsonl');
  const lines = values => values.map(value => JSON.stringify(value)).join('\n') + '\n';
  const files = {
    [join(original, 'bot.json')]: JSON.stringify(bot), [join(original, 'chat.jsonl')]: lines(chat),
    [join(original, 'actions.jsonl')]: lines([{ at, actor: 'helper', kind: 'read', needsApproval: true, text: 'exact action' }]),
    [ledgerFile]: lines(ledger), [ownerWordsFile]: lines([{ id: 'owner1', botId, at, text: chat[0].text, sig: 'historical-proof-only' }, { id: 'other', botId: 'other', at, text: 'do not import' }]),
  };
  for (const [path, bytes] of Object.entries(files)) writeFileSync(path, bytes);
  const backup = capture({ directory, botDirectory: original, ledgerFile, ownerWordsFile });
  const manifest = prepare({ directory, backup, botId });
  // A power loss after the manifest but before config must keep all retry ids.
  unlinkSync(join(directory, 'config.json'));
  assert.deepEqual(prepare({ directory, backup, botId }), manifest);
  // Originals may disappear after backup; importer must need only the frozen copy.
  unlinkSync(picture);
  assert.equal(statSync(join(directory, 'manifest.json')).mode & 0o077, 0);
  const oldOpen = itemsView({ source: `bot:${botId}` }, { dir: ledgerDirectory }).items;
  assert.equal(oldOpen.length, 39);
  let stop = await startPrivateCore(directory, manifest);
  try {
    await importItems(directory, manifest);
    const result = await verify(directory, manifest);
    assert.equal(result.openRequests, 39);
    assert.equal(result.storedAttachments, 1);
    const rows = await recordItems(directory, manifest);
    const view = importedView(rows.filter(row => row.kind === 'legacy-unknown').map(row => row.payload.legacy), botId);
    assert.deepEqual(view.openRequests, oldOpen);
    assert.deepEqual(await readImportedView(directory, manifest), view);
    assert.deepEqual(view.questions, projectInteractiveQuestions(chat).filter(q => q.status === 'pending'));
    assert.equal(view.terminalQuestions.length, 1); assert.equal(view.queued.length, 2);
    assert.ok(result.flags['image-count-without-original-files']);
    assert.ok(manifest.entries.some(row => row.flags.includes('duplicate-old-id: distinct source occurrence preserved')));
    assert.deepEqual(prepare({ directory, backup, botId }), manifest);
    await importItems(directory, manifest);
    assert.deepEqual(await verify(directory, manifest), result);
    await stop(); stop = await startPrivateCore(directory, manifest);
    await importItems(directory, manifest);
    assert.deepEqual(await verify(directory, manifest), result);
    for (const [path, bytes] of Object.entries(files)) assert.equal(readFileSync(path, 'utf8'), bytes);
    assert.deepEqual(readFileSync(join(backup, 'attachments', readSnapshot(backup).receipt.attachments[0].sha256)), Buffer.from([0, 255, 1, 2]));
    // The saved copy is independently checked against the captured original bytes.
    assert.deepEqual(readSnapshot(backup).files.get('chat.jsonl'), Buffer.from(files[join(original, 'chat.jsonl')]));
    assert.equal(sourceItems(backup, botId).items.filter(row => row.store === 'owner-words').length, 1);
    assert.throws(() => prepare({ directory, backup, botId: 'other' }), /BOT_ID_MISMATCH/);
  } finally { await stop(); }
}

export function rejectsUnsafe(t) {
  const directory = workspace(); t.after(() => rmSync(directory, { recursive: true, force: true }));
  const original = join(directory, 'old'); mkdirSync(original);
  writeFileSync(join(original, 'bot.json'), '{"id":"one"}');
  writeFileSync(join(original, 'chat.jsonl'), '{bad json}\n');
  const ledgerFile = join(original, 'ledger.jsonl'); writeFileSync(ledgerFile, '');
  // Sources must be outside the destination, including copied source trees.
  assert.throws(() => capture({ directory, botDirectory: original, ledgerFile, ownerWordsFile: join(original, 'missing') }), /SOURCE_INSIDE_DESTINATION/);
  const other = workspace(); t.after(() => rmSync(other, { recursive: true, force: true }));
  assert.throws(() => capture({ directory: other, botDirectory: original, ledgerFile, ownerWordsFile: join(original, 'missing') }), /INVALID_JSON/);
  rmSync(join(other, 'backup'), { recursive: true });
  writeFileSync(join(original, 'chat.jsonl'), '');
  const backup = capture({ directory: other, botDirectory: original, ledgerFile, ownerWordsFile: join(original, 'missing') });
  assert.throws(() => prepare({ directory: original, backup, botId: 'one' }), /PRIVATE_IMPORT_WORKSPACE_REQUIRED/);
  const alias = join(directory, 'alias'); symlinkSync(other, alias);
  assert.throws(() => prepare({ directory: alias, backup, botId: 'one' }), /PRIVATE_IMPORT_WORKSPACE_REQUIRED/);
}

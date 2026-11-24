import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { call } from '../client.mjs';
import { encode } from '../envelope.mjs';
import { foldRequirementsEvents, itemsView } from '../../bridge/requirements.mjs';
import { projectInteractiveQuestions } from '../../bridge/interactive-questions.mjs';
import { digest, save, syncDirectory, privateWorkspace, readSnapshot, rows, attachmentDescriptors, attachmentReference } from './snapshot.mjs';

export function sourceItems(backup, botId) {
  const { files, receipt } = readSnapshot(backup);
  const bot = JSON.parse(files.get('bot.json'));
  if (bot.id !== botId) throw new Error('BOT_ID_MISMATCH');
  const chat = rows(files.get('chat.jsonl'), 'chat.jsonl');
  const ledger = rows(files.get('ledger.jsonl'), 'ledger.jsonl');
  const ids = new Set(ledger.filter(({ original: e }) => e.e === 'capture' && e.source === `bot:${botId}`).map(({ original: e }) => e.id));
  const selected = ledger.filter(({ original: e }) => ids.has(e.id) || e.source === `bot:${botId}` || ['archive-stale', 'topic-meta', 'topic-alias'].includes(e.e));
  const items = [
    ...chat.map(r => ({ ...r, store: 'chat' })),
    ...Object.entries(bot.helperEvents ?? {}).map(([key, original]) => ({ store: 'helpers', locator: `bot.json:/helperEvents/${key}`, original })),
    ...(bot.queued ?? []).map((original, index) => ({ store: 'queued', locator: `bot.json:/queued/${index}`, original })),
    ...(bot.blocked?.queued ?? []).map((original, index) => ({ store: 'queued', locator: `bot.json:/blocked/queued/${index}`, original })),
    ...rows(files.get('actions.jsonl'), 'actions.jsonl').map(r => ({ ...r, store: 'actions' })),
    ...selected.map(r => ({ ...r, store: 'ledger' })),
    ...rows(files.get('owner-words.jsonl'), 'owner-words.jsonl').filter(r => r.original.botId === botId).map(r => ({ ...r, store: 'owner-words' })),
  ];
  return { items, receipt, botId };
}

// Read-only compatibility view. No text classification or fresh authority is added.
export function importedView(items, botId) {
  const originals = store => items.filter(item => item.store === store).map(item => item.original);
  const requests = [...foldRequirementsEvents(originals('ledger')).items.values()].filter(item => item.source === `bot:${botId}`).sort((a, b) => b.n - a.n);
  return {
    requests, openRequests: requests.filter(item => item.locked || !['done', 'dropped', 'context'].includes(item.status)),
    questions: projectInteractiveQuestions(originals('chat')).filter(question => question.status === 'pending'),
    terminalQuestions: originals('chat').filter(item => item.role === 'terminal-ask' && !item.settled),
    queued: originals('queued'),
  };
}

export function prepare({ directory, backup, botId }) {
  privateWorkspace(directory);
  const { items, receipt } = sourceItems(backup, botId);
  const path = join(directory, 'manifest.json');
  const snapshot = digest(encode(receipt));
  if (existsSync(path)) {
    const manifest = JSON.parse(readFileSync(path));
    if (manifest.snapshot !== snapshot || manifest.botId !== botId) throw new Error('IMPORT_SNAPSHOT_MISMATCH');
    const config = { sources: [...manifest.sources, manifest.owner] };
    if (!existsSync(join(directory, 'config.json'))) save(join(directory, 'config.json'), JSON.stringify(config));
    else if (encode(JSON.parse(readFileSync(join(directory, 'config.json')))) !== encode(config)) throw new Error('IMPORT_CONFIG_MISMATCH');
    syncDirectory(directory);
    return manifest;
  }
  if (existsSync(join(directory, 'config.json')) || existsSync(join(directory, 'record.sqlite'))) throw new Error('DESTINATION_NOT_EMPTY');
  const conversation = randomUUID();
  const source = { id: randomUUID(), conversation, run: randomUUID(), sender: 'legacy-unknown', role: 'importer', token: randomUUID() };
  const owner = { ...source, id: randomUUID(), run: randomUUID(), sender: 'private-verifier', role: 'owner', token: randomUUID() };
  const sources = new Map([[source.sender, source]]);
  const sequences = new Map();
  const nextSequence = id => { const sequence = (sequences.get(id) ?? 0) + 1; sequences.set(id, sequence); return sequence; };
  const blobs = join(directory, 'attachment-backup'); mkdirSync(blobs, { mode: 0o700, recursive: true });
  const seen = new Set();
  const entries = items.map(item => {
    const original = item.original;
    // A waiting message is saved as plain text; only an object has fields (text has built-in ones such as `at`).
    const fields = original && typeof original === 'object' ? original : {};
    const flags = ['legacy-kind-unclassified'];
    const rawTime = fields.at ?? fields.createdAt;
    const time = typeof rawTime === 'number' || typeof rawTime === 'string' ? new Date(rawTime) : null;
    const created = time && Number.isFinite(time.getTime()) ? time.toISOString() : receipt.capturedAt;
    if (!time || !Number.isFinite(time.getTime())) flags.push('missing-or-invalid-time: envelope uses snapshot time');
    const sender = fields.role ?? fields.actor ?? fields.by ?? (item.store === 'helpers' ? fields.identity?.paneId : null) ?? (item.store === 'owner-words' ? 'owner' : null);
    if (typeof sender !== 'string' || !sender) flags.push('sender-not-recorded');
    const senderName = typeof sender === 'string' && sender ? sender : 'legacy-unknown';
    if (!sources.has(senderName)) sources.set(senderName, { ...source, id: randomUUID(), run: randomUUID(), sender: senderName, token: randomUUID() });
    const writerSource = sources.get(senderName);
    const key = `${item.store}:${original?.id}`;
    if (original?.id && seen.has(key) && item.store !== 'ledger') flags.push('duplicate-old-id: distinct source occurrence preserved');
    seen.add(key);
    if (item.store === 'ledger' && !original?.id) flags.push('shared-ledger-context');
    const attachments = [];
    for (const descriptor of attachmentDescriptors(original)) {
      const reference = attachmentReference(descriptor);
      const attachment = { descriptor, reference: reference ?? null };
      const saved = receipt.attachments.find(item => item.reference === reference);
      if (saved && !saved.missing) {
        const bytes = readFileSync(join(backup, 'attachments', saved.sha256));
        if (digest(bytes) !== saved.sha256) throw new Error('ATTACHMENT_BACKUP_CHANGED');
        if (!existsSync(join(blobs, saved.sha256))) save(join(blobs, saved.sha256), bytes);
        Object.assign(attachment, { sha256: saved.sha256, bytes: bytes.length, backup: `attachment-backup/${saved.sha256}` });
      } else flags.push('attachment-bytes-unavailable');
      attachments.push(attachment);
    }
    if (typeof original?.images === 'number' && original.images > (original.attachments?.filter(a => a.kind === 'image').length ?? 0)) flags.push('image-count-without-original-files');
    const legacy = { ...item, sender, originalTime: rawTime ?? null, attachments };
    const envelope = { protocol: 1, id: randomUUID(), source: writerSource.id, token: writerSource.token, conversation, run: writerSource.run,
      sequence: nextSequence(writerSource.id), created, action: 'legacy', expected: null,
      payload: { legacy, text: typeof original === 'string' ? original : typeof fields.text === 'string' ? fields.text : fields.words ?? '', reason: 'Historical import; original status retained in legacy record' } };
    if (Buffer.byteLength(JSON.stringify(envelope)) > 65536) throw new Error(`ITEM_TOO_LARGE: ${item.locator}`);
    return { locator: item.locator, id: envelope.id, sha256: digest(encode(original)), flags, envelope };
  });
  const attachmentEntries = [];
  for (const entry of entries) for (const attachment of entry.envelope.payload.legacy.attachments) {
    if (!attachment.backup) continue;
    if (attachment.bytes > 32 * 1024 * 1024) { entry.flags.push('attachment-exceeds-core-limit: backup retained'); continue; }
    const id = randomUUID();
    attachmentEntries.push({ id, locator: entry.locator, envelope: { ...entry.envelope, id, sequence: nextSequence(entry.envelope.source),
      action: 'attachment', relatesTo: entry.id, expected: { state: 'waiting', revision: 1 },
      payload: { id, digest: attachment.sha256, file: join(directory, attachment.backup), descriptor: attachment.descriptor } } });
  }
  const manifest = { version: 1, botId, snapshot, conversation, source, sources: [...sources.values()], owner, entries, attachmentEntries };
  // The full retry identity is synced before the writer is started or called.
  save(path, JSON.stringify(manifest, null, 2));
  save(join(directory, 'config.json'), JSON.stringify({ sources: [...sources.values(), owner] }));
  syncDirectory(blobs); syncDirectory(directory);
  return manifest;
}

export async function importItems(directory, manifest, progress = () => {}) {
  privateWorkspace(directory);
  const entries = [...manifest.entries, ...manifest.attachmentEntries];
  progress({ completed: 0, total: entries.length });
  for (const [index, entry] of entries.entries()) {
    const result = await call(directory, entry.envelope.token, 'POST', '/entries', entry.envelope);
    if (result.status !== 200 || result.body.status !== 'accepted') throw new Error(`IMPORT_REFUSED: ${entry.locator}: ${result.body.error ?? result.status}`);
    progress({ completed: index + 1, total: entries.length });
  }
}

export async function recordItems(directory, manifest) {
  const entries = [];
  let before = Number.MAX_SAFE_INTEGER;
  while (true) {
    const result = await call(directory, manifest.owner.token, 'GET', `/view?limit=500&before=${before}`);
    if (result.status !== 200) throw new Error('IMPORT_READBACK_FAILED');
    if (!result.body.entries.length) break;
    entries.unshift(...result.body.entries);
    before = result.body.nextBefore;
  }
  return entries;
}

export async function readImportedView(directory, manifest) {
  const entries = await recordItems(directory, manifest);
  return importedView(entries.filter(entry => entry.kind === 'legacy-unknown').map(entry => entry.payload.legacy), manifest.botId);
}

export async function verify(directory, manifest) {
  const all = await recordItems(directory, manifest);
  if (all.length !== manifest.entries.length + manifest.attachmentEntries.length) throw new Error('IMPORT_TOTAL_COUNT_MISMATCH');
  const entries = all.filter(entry => entry.kind === 'legacy-unknown');
  if (entries.length !== manifest.entries.length) throw new Error('IMPORT_COUNT_MISMATCH');
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index], expected = manifest.entries[index];
    const sender = manifest.sources.find(source => source.id === expected.envelope.source).sender;
    if (entry.id !== expected.id || entry.sender !== sender || entry.kind !== 'legacy-unknown' || !entry.payload.imported || entry.created !== expected.envelope.created ||
        encode(entry.payload.legacy) !== encode(expected.envelope.payload.legacy)) throw new Error(`IMPORT_ROW_MISMATCH: ${expected.locator}`);
    for (const attachment of entry.payload.legacy.attachments) if (attachment.backup && digest(readFileSync(join(directory, attachment.backup))) !== attachment.sha256) throw new Error('ATTACHMENT_BACKUP_CHANGED');
  }
  const source = sourceItems(join(directory, 'backup'), manifest.botId);
  if (encode(entries.map(entry => { const { store, locator, original } = entry.payload.legacy; return { store, locator, original }; })) !== encode(source.items)) throw new Error('IMPORT_ORIGINAL_MISMATCH');
  for (const expected of manifest.attachmentEntries) {
    const entry = all.find(row => row.id === expected.id);
    if (!entry || entry.kind !== 'attachment' || entry.relates_to !== expected.envelope.relatesTo ||
        digest(readFileSync(entry.payload.location)) !== expected.envelope.payload.digest) throw new Error('IMPORT_ATTACHMENT_MISMATCH');
  }
  const view = importedView(entries.map(entry => entry.payload.legacy), manifest.botId);
  if (encode(view) !== encode(importedView(source.items, manifest.botId))) throw new Error('IMPORT_VIEW_MISMATCH');
  const fullOldRequests = itemsView({ source: `bot:${manifest.botId}` }, { dir: join(directory, 'backup') }).items;
  if (encode(view.openRequests) !== encode(fullOldRequests)) throw new Error('IMPORT_OLD_REQUEST_VIEW_MISMATCH');
  const fullOldChat = rows(readSnapshot(join(directory, 'backup')).files.get('chat.jsonl'), 'chat.jsonl').map(row => row.original);
  if (encode(view.questions) !== encode(projectInteractiveQuestions(fullOldChat).filter(q => q.status === 'pending'))) throw new Error('IMPORT_OLD_QUESTION_VIEW_MISMATCH');
  return { items: entries.length, storedAttachments: manifest.attachmentEntries.length, openRequests: view.openRequests.length, unansweredQuestions: view.questions.length,
    terminalQuestions: view.terminalQuestions.length, queued: view.queued.length,
    flaggedRows: manifest.entries.filter(entry => entry.flags.length).length,
    flags: Object.fromEntries([...new Set(manifest.entries.flatMap(e => e.flags))].map(flag => [flag, manifest.entries.filter(e => e.flags.includes(flag)).length])) };
}

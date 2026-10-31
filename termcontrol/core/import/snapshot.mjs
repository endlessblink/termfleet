import { constants, openSync, closeSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, lstatSync, realpathSync, fsyncSync, fstatSync, linkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep, isAbsolute } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function save(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    try { writeFileSync(fd, value); fsyncSync(fd); } finally { closeSync(fd); }
    linkSync(temporary, path); // Atomic, complete, and never overwrites an existing identity.
  } finally { unlinkSync(temporary); }
}
export function syncDirectory(directory) {
  const fd = openSync(directory, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); }
}
export function workspace() {
  const directory = mkdtempSync(join(tmpdir(), 'termcontrol-import-'));
  save(join(directory, 'private-import.json'), JSON.stringify({ purpose: 'S1.6-private-import', version: 1 }));
  syncDirectory(directory);
  return directory;
}
export function privateWorkspace(directory) {
  const real = realpathSync(directory);
  if (real !== resolve(directory) || !real.startsWith(realpathSync(tmpdir()) + sep) ||
      !real.split(sep).at(-1).startsWith('termcontrol-import-') || (lstatSync(real).mode & 0o077) ||
      JSON.parse(readFileSync(join(real, 'private-import.json'))).purpose !== 'S1.6-private-import') {
    throw new Error('PRIVATE_IMPORT_WORKSPACE_REQUIRED');
  }
  return real;
}
function read(path, required) {
  try {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try { if (!fstatSync(fd).isFile()) throw new Error('REGULAR_FILE_REQUIRED'); return readFileSync(fd); } finally { closeSync(fd); }
  } catch (error) { if (!required && error.code === 'ENOENT') return null; throw error; }
}
export function attachmentDescriptors(original) {
  return [...(Array.isArray(original?.attachments) ? original.attachments : []), ...(Array.isArray(original?.media) ? original.media : []), ...(Array.isArray(original?.images) ? original.images : [])];
}
export const attachmentReference = descriptor => typeof descriptor === 'string' ? descriptor : descriptor?.path ?? descriptor?.href ?? descriptor?.url;
export function rows(bytes, name) {
  if (!bytes) return [];
  return bytes.toString('utf8').split('\n').flatMap((line, index) => {
    if (!line.trim()) return [];
    let original;
    try { original = JSON.parse(line); } catch { throw new Error(`INVALID_JSON: ${name}:${index + 1}`); }
    if (!original || typeof original !== 'object' || Array.isArray(original)) throw new Error(`INVALID_ROW: ${name}:${index + 1}`);
    return [{ locator: `${name}:${index + 1}`, original }];
  });
}
export function capture({ directory, botDirectory, ledgerFile, ownerWordsFile }) {
  privateWorkspace(directory);
  const sources = [
    ['chat.jsonl', join(botDirectory, 'chat.jsonl'), true], ['bot.json', join(botDirectory, 'bot.json'), true],
    ['actions.jsonl', join(botDirectory, 'actions.jsonl'), false], ['ledger.jsonl', ledgerFile, true],
    ['owner-words.jsonl', ownerWordsFile, false],
  ];
  for (const [, path] of sources) if (resolve(path).startsWith(resolve(directory) + sep)) throw new Error('SOURCE_INSIDE_DESTINATION');
  let bytes;
  for (let attempt = 0; attempt < 5; attempt++) {
    const first = sources.map(([, path, required]) => read(path, required));
    const second = sources.map(([, path, required]) => read(path, required));
    if (first.every((value, index) => value === null ? second[index] === null : second[index] !== null && value.equals(second[index]))) { bytes = first; break; }
  }
  if (!bytes) throw new Error('SOURCE_CHANGED: no stable snapshot; originals unchanged');
  const backup = join(directory, 'backup'); mkdirSync(backup, { mode: 0o700 });
  const files = sources.map(([name, path], index) => {
    if (bytes[index] !== null) save(join(backup, name), bytes[index]);
    return { name, source: resolve(path), missing: bytes[index] === null, sha256: bytes[index] === null ? null : digest(bytes[index]), bytes: bytes[index]?.length ?? 0 };
  });
  const attachments = [];
  const references = new Set(rows(bytes[0], 'chat.jsonl').flatMap(row => attachmentDescriptors(row.original)).map(attachmentReference).filter(Boolean));
  mkdirSync(join(backup, 'attachments'), { mode: 0o700 });
  for (const reference of references) {
    const attachment = { reference, missing: true };
    if (isAbsolute(reference)) {
      try {
        const first = read(reference, true), second = read(reference, true);
        if (!first.equals(second)) throw new Error('ATTACHMENT_CHANGED');
        const sha256 = digest(first);
        if (!attachments.some(item => item.sha256 === sha256)) save(join(backup, 'attachments', sha256), first);
        Object.assign(attachment, { missing: false, sha256, bytes: first.length });
      } catch { /* The descriptor is retained; missing bytes are never invented. */ }
    }
    attachments.push(attachment);
  }
  const receipt = { version: 1, capturedAt: new Date().toISOString(), consistency: 'stable-double-read', files, attachments };
  save(join(backup, 'snapshot.json'), JSON.stringify(receipt, null, 2));
  syncDirectory(join(backup, 'attachments')); syncDirectory(backup); syncDirectory(directory);
  return backup;
}
export function readSnapshot(backup) {
  const receipt = JSON.parse(readFileSync(join(backup, 'snapshot.json')));
  const files = new Map(receipt.files.map(file => {
    const bytes = file.missing ? null : readFileSync(join(backup, file.name));
    if (bytes && digest(bytes) !== file.sha256) throw new Error(`BACKUP_CHANGED: ${file.name}`);
    return [file.name, bytes];
  }));
  return { receipt, files };
}

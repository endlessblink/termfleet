import { constants, openSync, closeSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, lstatSync, realpathSync, fsyncSync, fstatSync, linkSync, unlinkSync } from 'node:fs';
import { wholeBotJson } from '../../bridge/bot-stores.mjs';
import { tmpdir } from 'node:os';
import { join, resolve, sep, isAbsolute, dirname } from 'node:path';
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
function privateDirectory(path) {
  const real = realpathSync(path), stat = lstatSync(path);
  if (real !== resolve(path) || !stat.isDirectory() || (stat.mode & 0o777) !== 0o700 ||
      typeof process.getuid !== 'function' || stat.uid !== process.getuid()) throw new Error('PRIVATE_IMPORT_PARENT_REQUIRED');
  return { path: real, dev: stat.dev, ino: stat.ino, uid: stat.uid };
}
export function workspace({ parent } = {}) {
  const identity = parent === undefined ? null : privateDirectory(parent);
  const base = identity?.path ?? tmpdir();
  // Linux sockaddr_un is limited to 107 path bytes; include the runner's longest socket.
  if (Buffer.byteLength(join(base, 'termcontrol-import-XXXXXX', 'runner-control.sock')) > 107) throw new Error('PRIVATE_IMPORT_PATH_TOO_LONG');
  const directory = mkdtempSync(join(base, 'termcontrol-import-'));
  const marker = identity ? { purpose: 'S1.6-private-import', version: 2, parent: identity, workspace: privateDirectory(directory) }
    : { purpose: 'S1.6-private-import', version: 1 };
  save(join(directory, 'private-import.json'), JSON.stringify(marker));
  syncDirectory(directory); syncDirectory(dirname(directory));
  return directory;
}
export function privateWorkspace(directory) {
  try {
    const identity = privateDirectory(directory), real = identity.path;
    const markerPath = join(real, 'private-import.json'), markerStat = lstatSync(markerPath);
    if (!markerStat.isFile() || markerStat.uid !== process.getuid() || (markerStat.mode & 0o077)) throw new Error('invalid marker');
    const marker = JSON.parse(read(markerPath, true));
    if (!real.split(sep).at(-1).startsWith('termcontrol-import-') || marker.purpose !== 'S1.6-private-import') throw new Error('invalid workspace');
    if (marker.version === 1) {
      if (!real.startsWith(realpathSync(tmpdir()) + sep)) throw new Error('temporary workspace required');
    } else if (marker.version === 2) {
      const parent = privateDirectory(dirname(real));
      for (const key of ['path','dev','ino','uid']) {
        if (marker.parent?.[key] !== parent[key] || marker.workspace?.[key] !== identity[key]) throw new Error('workspace identity changed');
      }
    } else throw new Error('unknown workspace marker');
    return real;
  } catch {
    throw new Error('PRIVATE_IMPORT_WORKSPACE_REQUIRED');
  }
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
    // S2.24: a bot's state has separate stores; the snapshot keeps it as the one whole bot.json it always was.
    // The guarded read still decides whether the file may be read at all.
    const source = ([name, path, required]) => { const raw = read(path, required); return name === 'bot.json' && raw !== null ? wholeBotJson(botDirectory) : raw; };
    const first = sources.map(source);
    const second = sources.map(source);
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

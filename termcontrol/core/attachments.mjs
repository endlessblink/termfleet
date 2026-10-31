import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, openSync, writeFileSync, fsyncSync, closeSync, linkSync, unlinkSync, readFileSync, fstatSync, constants } from 'node:fs';
import { join } from 'node:path';

export function storeAttachment(directory, payload) {
  let bytes;
  if (typeof payload.file === 'string') {
    const input = openSync(payload.file, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(input);
      if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw new Error('attachment must be a regular file no larger than 32 MiB');
      bytes = readFileSync(input);
      if (bytes.length > 32 * 1024 * 1024) throw new Error('attachment grew beyond 32 MiB');
    } finally { closeSync(input); }
  } else {
    if (typeof payload.data !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload.data)) throw new Error('attachment requires base64 data or shared local file');
    bytes = Buffer.from(payload.data, 'base64');
  }
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== payload.digest) throw new Error('attachment checksum mismatch');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const location = join(directory, digest);
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  const fd = openSync(temporary, 'wx', 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  try {
    try { linkSync(temporary, location); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (createHash('sha256').update(readFileSync(location)).digest('hex') !== digest) throw new Error('stored attachment is corrupt');
    }
    const dir = openSync(directory, 'r');
    try { fsyncSync(dir); } finally { closeSync(dir); }
  } finally { unlinkSync(temporary); }
  return location;
}

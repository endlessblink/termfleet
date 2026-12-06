import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const validMobileAttempt = id => typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const pending = { status: 202, body: { pending: true, uncertain: true } };

export function mobileLaunchReceipts(directory) {
  const fileFor = (user, id) => path.join(directory, digest([user, id.toLowerCase()]) + '.json');
  const read = file => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  const write = (file, row) => {
    const fd = fs.openSync(file, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(row)); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
  };
  const flushDirectory = () => {
    const fd = fs.openSync(directory, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  };
  return {
    get(user, id) {
      const row = read(fileFor(user,id));
      return row ? row.result || pending : null;
    },
    reserve(user, id, payload) {
      fs.mkdirSync(directory, { recursive:true, mode:0o700 });
      const file = fileFor(user,id), fingerprint = digest(payload);
      try { write(file,{ fingerprint }); flushDirectory(); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const prior = read(file);
        if (prior?.fingerprint !== fingerprint) return { replay: {status:409,body:{error:'That launch attempt was reserved for a different request.'}} };
        return { replay: prior.result || pending };
      }
      return { settle(status, body) {
        const safeBody = { ...body };
        // The launcher may print arbitrary stderr or a path. Never retain it.
        if (safeBody.error && !safeBody.safeError) safeBody.error = 'The new agent could not be confirmed. Check your TermFleet map before starting another.';
        delete safeBody.safeError;
        const tmp = file + '.' + randomUUID() + '.tmp';
        try { write(tmp,{ fingerprint, result:{status,body:safeBody} }); fs.renameSync(tmp,file); flushDirectory(); }
        finally { fs.rmSync(tmp,{force:true}); }
      } };
    },
  };
}

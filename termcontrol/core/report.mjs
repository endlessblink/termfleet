import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { mkdirSync, openSync, writeFileSync, fsyncSync, closeSync, linkSync, unlinkSync, readFileSync } from 'node:fs';
import { encode } from './envelope.mjs';

export const newId = () => randomUUID();

// Allocate and retain id + sequence before sending; retry with the same envelope.
export function report(directory, envelope, { budgetMs = 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { directory, envelope } });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error(`REPORT_SAVE_FAILED: budget exceeded; save uncertain, retry the SAME id ${envelope.id}`));
    }, budgetMs);
    const finish = (error, value) => { clearTimeout(timer); error ? reject(error) : resolve(value); };
    worker.once('message', result => finish(result.error ? new Error(`REPORT_SAVE_FAILED ${envelope.id}: ${result.error}`) : null, result));
    worker.once('error', error => finish(new Error(`REPORT_SAVE_FAILED ${envelope.id}: ${error.message}`)));
    worker.once('exit', code => { if (code !== 0) finish(new Error(`REPORT_SAVE_FAILED: reporter exit ${code}`)); });
  });
}

if (!isMainThread) {
  let temporary;
  try {
    const { directory, envelope } = workerData;
    if (!/^[0-9a-f-]{36}$/i.test(envelope.id)) throw new Error('id must be a preallocated UUID');
    const body = encode(envelope);
    if (Buffer.byteLength(body) > 65536) throw new Error('report exceeds 64 KiB');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    temporary = `${directory}/.${randomUUID()}.tmp`;
    const fd = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(fd, body); fsyncSync(fd); } finally { closeSync(fd); }
    const destination = `${directory}/${envelope.id}.json`;
    try { linkSync(temporary, destination); }
    catch (error) { if (error.code !== 'EEXIST' || readFileSync(destination, 'utf8') !== body) throw error; }
    unlinkSync(temporary); temporary = null;
    const dir = openSync(directory, 'r');
    try { fsyncSync(dir); } finally { closeSync(dir); }
    parentPort.postMessage({ saved: true, id: envelope.id });
  } catch (error) { parentPort.postMessage({ error: error.message }); }
  finally { if (temporary) { try { unlinkSync(temporary); } catch {} } }
}

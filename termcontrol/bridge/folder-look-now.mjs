// S2.164 (manager review, 7 Dec): a check on the bridge's thread that met a folder nobody had looked at yet got
// "not known" and acted as if the folder were not there (a pasted project folder was not bound; a fresh-start brief
// lost its git branch). Rule now: a first-touch question is answered at once by a thread of its own, and the bridge
// waits for it at most the same time limit as the helper. The bridge's thread still never touches a bot's folder.
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';

const WORKER = new URL('./folder-look-worker.mjs', import.meta.url);

/**
 * Returns lookNow(ops, limitMs) -> { answers } | { timedOut: true } | { slowStart: true }.
 * timedOut: the thread did not answer within limitMs (that drive is not answering); it is dropped and a fresh one
 * starts next time. slowStart: the thread could not even start within startMs (a busy computer): nothing is known.
 */
export function createLookNow({ startMs = 5000, worker: workerUrl = WORKER } = {}) {
  let worker = null, port = null, ready = null;
  const start = () => {
    const { port1, port2 } = new MessageChannel();
    ready = new Int32Array(new SharedArrayBuffer(4));
    worker = new Worker(workerUrl, { workerData: { port: port2, ready: ready.buffer }, transferList: [port2] });
    worker.unref();
    port = port1;
    port.unref?.();
    const mine = worker;
    worker.on('error', () => { if (worker === mine) worker = null; });
    worker.on('exit', () => { if (worker === mine) worker = null; });
  };
  const drop = () => { const w = worker; worker = null; port = null; try { w?.terminate().catch(() => {}); } catch { /* already gone */ } };
  return function lookNow(ops, limitMs) {
    if (!worker) start();
    if (Atomics.load(ready, 0) === 0 && Atomics.wait(ready, 0, 0, startMs) === 'timed-out') return { slowStart: true };
    const done = new Int32Array(new SharedArrayBuffer(4));
    worker.postMessage({ ops, done: done.buffer });
    if (Atomics.wait(done, 0, 0, limitMs) === 'timed-out') { drop(); return { timedOut: true }; }
    return { answers: receiveMessageOnPort(port)?.message ?? null };
  };
}

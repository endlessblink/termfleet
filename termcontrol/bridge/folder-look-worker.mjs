// The first-touch thread (S2.164, see folder-look-now.mjs): answers folder questions for the bridge on a thread
// of its own. If a drive does not answer, only this thread waits; the bridge gives up after its limit and starts a
// fresh thread next time.
import { parentPort, workerData } from 'node:worker_threads';
import { runOp } from './folder-ops.mjs';

const { port } = workerData;
parentPort.on('message', ({ ops, done }) => {
  let answers = null;
  try { answers = ops.map(runOp); } catch { /* answered as not known */ }
  port.postMessage(answers);
  const flag = new Int32Array(done);
  Atomics.store(flag, 0, 1);
  Atomics.notify(flag, 0);
});
const ready = new Int32Array(workerData.ready);
Atomics.store(ready, 0, 1);
Atomics.notify(ready, 0);

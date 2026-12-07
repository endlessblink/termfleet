// Test stand-in for folder-look-worker.mjs: starts like the real one, then never answers (a thread stuck on a hung
// drive). Used by folder-probe.test.mjs.
import { parentPort, workerData } from 'node:worker_threads';

parentPort.on('message', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); });
const ready = new Int32Array(workerData.ready);
Atomics.store(ready, 0, 1);
Atomics.notify(ready, 0);

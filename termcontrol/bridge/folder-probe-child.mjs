#!/usr/bin/env node
// The folder-probe helper (S2.164, see folder-probe.mjs): reads a JSON list of questions on stdin and prints the
// answers as a JSON list (the questions are in folder-ops.mjs). If a drive does not answer, this process waits; the
// bridge gives up after its time limit and kills it.
import { runOp } from './folder-ops.mjs';

// The first line says the helper is up, before any folder is touched: the bridge's time limit starts here, so a
// helper that is merely slow to start on a busy computer is never taken for a drive that does not answer.
process.stdout.write('ready\n');
let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  let ops = [];
  try { ops = JSON.parse(input); } catch { /* nothing asked */ }
  process.stdout.write(JSON.stringify(ops.map(runOp)));
});

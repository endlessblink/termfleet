#!/usr/bin/node
// Offline executable fixture: no provider/network/command execution.
import fs from 'node:fs';
import path from 'node:path';
const cfg = JSON.parse(fs.readFileSync(process.env.TF_PARENT_FIXTURE, 'utf8'));
let input = '';
for await (const chunk of process.stdin) input += chunk;
if (!input && process.argv.at(-1) !== '-') input = process.argv.at(-1) || '';
const invocation = { executable: path.basename(process.argv[1]), args: process.argv.slice(2), sawRequest: input.includes('R-1'), sawExactResult: input.includes('fixture-result:worker-turn'), sawDependentQuestion: input.includes('May I read the artifact now?') };
fs.appendFileSync(cfg.invocations, JSON.stringify(invocation) + '\n');
if (cfg.dependentQuestion && invocation.sawDependentQuestion) {
  console.log(JSON.stringify({ type: 'thread.started', thread_id: 'parent-existing-session' }));
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'The worker completion is received. The existing artifact-read approval remains unanswered; no dependent verification was performed.' } }));
  console.log(JSON.stringify({ type: 'turn.completed' }));
  process.exit(0);
}
if (fs.readFileSync(cfg.artifact, 'utf8') !== 'expected checked bytes\n') throw Error('Fixture verification failed');
const { record, loadLedger } = await import(cfg.requirementsModule);
const before = loadLedger({ dir: cfg.ledger }).items.get('R-1');
if (before?.source !== cfg.source || before.assigned.at(-1)?.delivery !== 'D-original') throw Error('Assignment binding changed');
record([{ e: 'status', id: 'R-1', at: Date.now(), status: 'answered', note: 'Independently read the fixture artifact and matched its exact expected bytes.', evidence: 'Fixture artifact exact-byte verification passed.', open: [] }], { dir: cfg.ledger });
console.log(JSON.stringify({ type: 'thread.started', thread_id: 'parent-existing-session' }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'The fixture artifact was independently read and its exact bytes matched the requested result.' } }));
console.log(JSON.stringify({ type: 'turn.completed' }));

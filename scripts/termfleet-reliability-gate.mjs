#!/usr/bin/env node
// Shared Claude/Codex command adapter. OpenCode imports the same decision function.
import fs from 'node:fs';
import path from 'node:path';
import { providerRepairDecision, repairScopeFile } from './lib/reliability-gate.mjs';
import { updateRepairEvidence } from './lib/reliability-intake.mjs';

let payload;
try { payload = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { process.stderr.write('Reliability gate: malformed event; no completion authority recorded.\n'); process.exit(0); }
if (process.argv.includes('--register')) {
  if (payload?.version !== 1 || payload.kind !== 'repair' || !payload.requestId || !payload.sessionId || !path.isAbsolute(payload.repo || '')) { process.stderr.write('A repair registration needs version, kind, requestId, sessionId and an absolute repository.\n'); process.exit(1); }
  if (payload.producer?.kind === 'termfleet-plan-cause') {
    const update = updateRepairEvidence(payload);
    if (!update.updated) { process.stderr.write(update.gap + '\n'); process.exit(1); }
    console.log(JSON.stringify({ registered: true, completion: 'unverified', requestIndexUpdated: true }));
    process.exit(0);
  }
  const file = repairScopeFile(payload.sessionId);
  let existing;
  try { existing=JSON.parse(fs.readFileSync(file,'utf8')); }
  catch(error) { if(error.code!=='ENOENT') { process.stderr.write('Existing repair admission is unreadable; registration cannot replace it.\n'); process.exit(1); } }
  if(existing?.producer?.kind==='termfleet-plan-cause' || existing?.registeredRequestIds) {
    process.stderr.write('Canonical repair admission cannot be replaced; update evidence using its existing cause and owner.\n');
    process.exit(1);
  }
  // Lifecycle verdicts are emitted only by canonical verified producers, never
  // accepted as evidence declarations in this registration interface.
  delete payload.lifecycle;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload), { mode: 0o600 });
  console.log(JSON.stringify({ registered: true, file, completion: 'unverified' }));
} else {
  const decision = providerRepairDecision(payload);
  if (!decision.allow) {
    const reason = `Repair completion is unverified: ${decision.gaps.join('; ')}. Investigation, progress and ordinary replies remain available.`;
    console.log(JSON.stringify({ decision: 'block', reason, hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
    process.stderr.write(reason + '\n');
    process.exitCode = 2;
  }
}

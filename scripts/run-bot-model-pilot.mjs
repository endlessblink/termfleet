#!/usr/bin/env node
// Explicit operator invocation only: fixed harmless task, fixed campaign and
// maximum two outbound requests. No flags, environment policy or auth output.
import { runAuthenticatedModelPilot } from './lib/bot-model-authenticated.mjs';

if (process.argv.length !== 2) {
  console.error('This fixed two-request pilot accepts no arguments.');
  process.exitCode = 2;
} else {
  const selection = { model: 'gpt-6.1-terra', effort: 'high' };
  const receipt = await runAuthenticatedModelPilot(selection);
  console.log(JSON.stringify({ selection, ...receipt }, null, 2));
  process.exitCode = receipt.status === 'passed' ? 0 : 1;
}

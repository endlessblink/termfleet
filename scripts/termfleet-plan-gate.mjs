#!/usr/bin/env node
// PreToolUse hook (Claude Code and Codex): a code change in the TermFleet repo must name its plan task first.
// Blocks with exit 2 (stderr goes back to the agent). Off switch: TERMFLEET_PLAN_GATE=off.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { exempt, targetFile, GATED_TOOL } from './termfleet-sure-gate.mjs';
import { planDecision } from './lib/plan-gate.mjs';

export function decide(payload) {
  if (process.env.TERMFLEET_PLAN_GATE === 'off') return { allow: true, why: 'off' };
  const tool = payload?.tool_name || payload?.toolName || '';
  if (!GATED_TOOL.test(tool)) return { allow: true, why: 'not a code change' };
  const file = targetFile(tool, payload?.tool_input || payload?.toolInput || {});
  if (!file || exempt(file)) return { allow: true, why: 'exempt file' };
  return planDecision(file, { where: payload?.worktree || payload?.cwd || process.cwd() });   // the task named in this agent's worktree (S2.123)
}

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  let payload = {};
  try { payload = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
  const result = decide(payload);
  if (!result.allow) { process.stderr.write(result.message + '\n'); process.exit(2); }
  process.exit(0);
}

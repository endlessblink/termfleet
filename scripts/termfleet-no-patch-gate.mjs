#!/usr/bin/env node
// Claude Code / Codex hook, two modes (Noam 1 Nov 2026: "we established this and you should have been stopped by a gate for suggesting a patch").
//   --pre   PreToolUse: a code change in the TermFleet repo needs the root cause recorded for the active plan task.
//   --stop  Stop: the final message may not call the work a patch / stopgap / workaround / safety net / "for now".
// Off switch: TERMFLEET_NO_PATCH=off.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stopGuard } from './lib/stop-loop-guard.mjs';
import path from 'node:path';
import { exempt, targetFile, GATED_TOOL } from './termfleet-sure-gate.mjs';
import { REPO, readActive, ACTIVE_MAX_AGE_MS } from './lib/plan-gate.mjs';
import { causeDecision, patchTalk } from './lib/no-patch.mjs';
import { lastAssistantText } from './termfleet-no-trial-gate.mjs';

export function decidePre(payload, { active = readActive({ where: payload?.worktree || payload?.cwd || process.cwd() }), now = Date.now(), repo = REPO } = {}) {
  if (process.env.TERMFLEET_NO_PATCH === 'off') return { allow: true, why: 'off' };
  const tool = payload?.tool_name || payload?.toolName || '';
  if (!GATED_TOOL.test(tool)) return { allow: true, why: 'not a code change' };
  const file = targetFile(tool, payload?.tool_input || payload?.toolInput || {});
  if (!file || exempt(file) || !path.resolve(file).startsWith(repo + path.sep)) return { allow: true, why: 'not repo code' };
  if (!active) return { allow: true, why: 'the plan gate handles a missing task' };
  return causeDecision({ activeTask: active.id, now });
}

export function decideStop({ text, active = readActive(), now = Date.now() }) {
  if (process.env.TERMFLEET_NO_PATCH === 'off') return { ok: true };
  if (!active || now - active.at > ACTIVE_MAX_AGE_MS) return { ok: true };
  const hit = patchTalk(text);
  return hit ? { ok: false, message: `No-patch gate: your final message calls the work "${hit}". Noam: "so I want only fundamental fixes", "no patches ever". Find the rule that produced the failure, change that rule, and report what is now true. If what you built really is only a stopgap, do not report it as the fix: build the real fix first.` } : { ok: true };
}

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  let payload = {}; try { payload = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
  if (process.argv.includes('--pre')) {
    const r = decidePre(payload);
    if (!r.allow) { process.stderr.write(r.message + '\n'); process.exit(2); }
  } else {
    let transcript = ''; try { transcript = readFileSync(payload.transcript_path, 'utf8'); } catch { process.exit(0); }
    const r = decideStop({ text: lastAssistantText(transcript), active: readActive({ where: payload.worktree || payload.cwd || process.cwd() }) });
    if (!r.ok && stopGuard({ session: payload.session_id, gate: 'no-patch-gate', reason: r.message }).block) { process.stderr.write(r.message + '\n'); process.exit(2); }
  }
}

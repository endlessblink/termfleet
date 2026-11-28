#!/usr/bin/env node
// Stop hook (Claude Code), D90: Noam 31 Oct: "No trial! Only production!" and "The gate should force you to not be able to
// suggest any test or trial", judged "on actual content". The planner's final message may not offer a trial, a day of
// use, or ask Noam to try/test/click something. Only sessions working a plan task are checked. Off: TERMFLEET_NO_TRIAL=off.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readActive, ACTIVE_MAX_AGE_MS } from './lib/plan-gate.mjs';

export const FORBIDDEN = [
  /\btrials?\b/i,
  /\b(day|days|week) of (real )?use\b/i,
  /\b(you|noam)\s+(can|could|should|may|might|need to|have to|must)\s+(now\s+)?(try|test|press|tap|click|open|start)\b/i,
  /\b(please|go ahead and)\s+(try|test|press|tap|click)\b/i,
  /\b(try|test) (it|this|that) (out|yourself|on your)/i,
  /\bpress\s+start\b/i,
  /\bwhen you(?:'re| are) ready\b/i,
];

export function lastAssistantText(transcript) {
  const lines = String(transcript || '').split('\n').filter(Boolean).reverse();
  for (const line of lines) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.type !== 'assistant') continue;
    const c = o.message?.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';
    if (text.trim()) return text;
  }
  return '';
}

export function decide({ text, active = readActive(), now = Date.now() }) {
  if (process.env.TERMFLEET_NO_TRIAL === 'off') return { ok: true };
  if (!active || now - active.at > ACTIVE_MAX_AGE_MS) return { ok: true };
  const hit = FORBIDDEN.find((re) => re.test(text || ''));
  return hit ? { ok: false, message: `No-trial gate (D90): your final message offers a test, a trial, or asks Noam to try/click something (matched ${hit}). He said: "No trial! Only production!" Ship it to production, check it yourself with small checks (node scripts/small-checks.mjs) and the scorecard, and report only what is now true. Rewrite the message.` } : { ok: true };
}

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  let payload = {}; try { payload = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
  let transcript = ''; try { transcript = readFileSync(payload.transcript_path, 'utf8'); } catch { process.exit(0); }
  const r = decide({ text: lastAssistantText(transcript), active: readActive({ where: payload.worktree || payload.cwd || process.cwd() }) });
  if (!r.ok) { process.stderr.write(r.message + '\n'); process.exit(2); }
}

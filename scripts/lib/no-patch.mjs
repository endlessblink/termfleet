// No-patch gate (Noam 1 Nov 2026: "so I want only fundamental fixes", "no patches ever", "you should have been stopped by a gate
// for suggesting a patch"). Two mechanical checks:
//  1. Before any code change in the repo the agent records the CAUSE: the rule that produced the failure and the rule it now changes.
//  2. A final message may not describe the work as a patch, stopgap, workaround, band-aid, safety net or "for now".
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const CAUSE_FILE = process.env.TERMFLEET_CAUSE_FILE || path.join(homedir(), '.local/share/termfleet/plan-cause.json');
export const CAUSE_MAX_AGE_MS = 2 * 60 * 60_000;

// Words that describe a change as a symptom-level patch. Negations ("not a patch", "no patches") are removed first.
const PATCH = /\b(patch(es|ed|ing)?|stop-?gaps?|work-?arounds?|band-?aids?|safety nets?|quick fix(es)?|hack(s|ed)?|for now|temporary fix|until slice \d)\b/i;
const NEGATED = /\b(not|no|never|isn't|aren't|without|won't be|instead of|rather than)[\s-]+(a\s+|an\s+|any\s+|more\s+)?(patch(es)?|stop-?gaps?|work-?arounds?|band-?aids?|safety nets?|quick fix(es)?|hacks?)\b/gi;

export function patchTalk(text) {
  const cleaned = String(text || '').replace(NEGATED, ' ');
  const m = PATCH.exec(cleaned);
  return m ? m[0] : null;
}

export function readCause(file = CAUSE_FILE) {
  try { const c = JSON.parse(readFileSync(file, 'utf8')); return c && typeof c.task === 'string' && Number.isFinite(c.at) ? c : null; } catch { return null; }
}

export function setCause({ task, rule, change, test = null }, { file = CAUSE_FILE, now = Date.now() } = {}) {
  const r = String(rule || '').trim(), c = String(change || '').trim();
  if (!task) return { ok: false, error: 'Name the plan task first: node scripts/termfleet-plan.mjs <id>.' };
  if (r.length < 30) return { ok: false, error: 'Say which RULE or assumption produced the failure (at least a full sentence), not the symptom you saw.' };
  if (c.length < 30) return { ok: false, error: 'Say which rule this change replaces (at least a full sentence).' };
  const talk = patchTalk(`${r} ${c}`);
  if (talk) return { ok: false, error: `"${talk}" describes a patch. Name the root cause and change the rule that produced it (Noam: only fundamental fixes, no patches ever).` };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ task, rule: r, change: c, ...(test ? { test } : {}), at: now }));
  return { ok: true };
}

export function causeDecision({ activeTask, now = Date.now(), file = CAUSE_FILE }) {
  const c = readCause(file);
  const how = 'Record the root cause first: node scripts/termfleet-plan.mjs cause "<the rule or assumption that produced the failure>" "<the rule this change replaces>"';
  if (!c || c.task !== activeTask) return { allow: false, message: `No-patch gate: no root cause is recorded for ${activeTask}. ${how}` };
  if (now - c.at > CAUSE_MAX_AGE_MS) return { allow: false, message: `No-patch gate: the recorded cause for ${activeTask} is over 2 hours old; confirm it again. ${how}` };
  return { allow: true, why: `cause recorded for ${activeTask}` };
}

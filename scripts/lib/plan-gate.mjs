// Plan gate. Noam 2026-10-31: "Is an open spec not forcing you to follow it? Should we build something that
// will force you to follow it?" A written plan is only text; this makes it binding. Before any code file in
// the TermFleet repo is changed, the agent must have named the plan task it is working on, and that task must
// be open in the plan's current slice (D80: only Slice 1 may be built) or be an exception Noam approved.
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const REPO = process.env.TERMFLEET_PLAN_REPO || '/media/endlessblink/data/my-projects/ai-development/devops/termfleet';
export const PLAN_DIR = process.env.TERMFLEET_PLAN_DIR || path.join(REPO, 'openspec/changes/rebuild-termcontrol-message-core');
export const ACTIVE_FILE = process.env.TERMFLEET_PLAN_ACTIVE || path.join(homedir(), '.local/share/termfleet/plan-active.json');
export const ACTIVE_MAX_AGE_MS = 2 * 60 * 60_000;
const REQUESTS_DIR = process.env.TERMFLEET_REQUESTS_DIR
  || '/home/endlessblink/home-data/app-data/sync/Dropbox/OBSIDIAN_SYNCED/MAIN VULT/TermFleet/Requests';

const LEDGER = process.env.TERMFLEET_LEDGER || path.join(homedir(), '.local/share/termfleet/requirements/ledger.jsonl');
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

/** Open tasks of the slice that may be built now: lines "- [ ] S1.4 ..." under the Slice 1 heading. */
export function openTasks(planDir = PLAN_DIR) {
  const text = read(path.join(planDir, 'tasks.md'));
  const out = [];
  for (const slice of ['1', '2']) { // D89: Slice 2 opened on Noam's word
    const start = text.search(new RegExp(`^## Slice ${slice}\\b`, 'm'));
    if (start < 0) continue;
    const rest = text.slice(start + 1);
    const next = rest.search(/^## /m);
    const section = next < 0 ? rest : rest.slice(0, next);
    for (const m of section.matchAll(new RegExp(`^- \\[ \\] (S${slice}\\.\\d+)\\b(.*)$`, 'gm'))) out.push({ id: m[1], text: m[2].trim().slice(0, 140) });
  }
  return out;
}

/** Exceptions: "- E-3: what (Noam R-20965)". Only Noam's own request ids make an exception. */
export function exceptions(planDir = PLAN_DIR) {
  return [...read(path.join(planDir, 'exceptions.md')).matchAll(/^- (E-\d+): (.*?) \(Noam (R-\d+)\)\s*$/gm)].map((m) => ({ id: m[1], text: m[2].trim().slice(0, 140), request: m[3] }));
}

export const known = (id, planDir = PLAN_DIR) => openTasks(planDir).find((t) => t.id === id) || exceptions(planDir).find((e) => e.id === id) || null;

export function readActive(file = ACTIVE_FILE) {
  try { const a = JSON.parse(readFileSync(file, 'utf8')); return a && typeof a.id === 'string' && Number.isFinite(a.at) ? a : null; } catch { return null; }
}

export function setActive(id, { activeFile = ACTIVE_FILE, planDir = PLAN_DIR, now = Date.now() } = {}) {
  const task = known(id, planDir);
  if (!task) return { ok: false, error: `${id} is not an open Slice 1 task or an approved exception.` };
  mkdirSync(path.dirname(activeFile), { recursive: true });
  writeFileSync(activeFile, JSON.stringify({ id, at: now, text: task.text }));
  return { ok: true, task };
}

/** An exception exists only for a request Noam really wrote (the request note must exist). */
export function addException(text, request, { planDir = PLAN_DIR, requestsDir = REQUESTS_DIR, ledger = LEDGER } = {}) {
  if (!/^R-\d+$/.test(request || '')) return { ok: false, error: 'An exception needs Noam\'s request id (--req R-12345).' };
  let found = false;
  try { found = readdirSync(requestsDir).some((f) => f.startsWith(`${request} - `) || f === `${request}.md`); } catch { /* unreadable */ }
  if (!found) { try { found = read(ledger).includes(`"id":"${request}"`); } catch { /* unreadable */ } }
  if (!found) return { ok: false, error: `${request} is not one of Noam's recorded requests.` };
  const file = path.join(planDir, 'exceptions.md');
  const current = read(file);
  const n = Math.max(0, ...[...current.matchAll(/^- E-(\d+):/gm)].map((m) => Number(m[1]))) + 1;
  const header = current || '# Approved exceptions to the plan\n\nOnly work Noam himself asked for outside the open Slice 1 tasks. Each line names his request.\n\n';
  writeFileSync(file, `${header}${header.endsWith('\n') ? '' : '\n'}- E-${n}: ${String(text).replace(/\s+/g, ' ').trim().slice(0, 140)} (Noam ${request})\n`);
  return { ok: true, id: `E-${n}` };
}

/** Decide for one code change. `file` is an absolute path; anything outside the repo is not this plan's business. */
export function planDecision(file, { now = Date.now(), planDir = PLAN_DIR, activeFile = ACTIVE_FILE, repo = REPO } = {}) {
  if (!file || !path.resolve(file).startsWith(repo + path.sep)) return { allow: true, why: 'outside the TermFleet repo' };
  const active = readActive(activeFile);
  const tasks = openTasks(planDir);
  const list = [...tasks.map((t) => `${t.id} ${t.text}`), ...exceptions(planDir).map((e) => `${e.id} ${e.text}`)].slice(0, 12).join('\n  ');
  const finished = !tasks.length && !exceptions(planDir).length;
  if (finished) return { allow: false, message: 'Plan gate: Slice 1 has no open tasks left. That is a planned stop: tell Noam it is done, get his OK on the real-use check, and open the next slice in tasks.md (OpenSpec update) before building anything more. Work he asks for outside the plan: node scripts/termfleet-plan.mjs exception "<what>" --req R-<his request id>.' };
  const how = `Name the plan task this change belongs to: node scripts/termfleet-plan.mjs <id>\nOpen now:\n  ${list || '(no open Slice 1 tasks)'}\nWork Noam asked for that is not in the plan needs an exception first: node scripts/termfleet-plan.mjs exception "<what>" --req R-<his request id>. Read openspec/changes/rebuild-termcontrol-message-core/decisions.md and tasks.md; do not build later slices (D80).`;
  if (!active) return { allow: false, message: `Plan gate: no plan task is named for this work. ${how}` };
  if (now - active.at > ACTIVE_MAX_AGE_MS) return { allow: false, message: `Plan gate: your task ${active.id} was named over 2 hours ago; confirm it again. ${how}` };
  if (!known(active.id, planDir)) return { allow: false, message: `Plan gate: ${active.id} is no longer an open Slice 1 task (finished or not in the plan). ${how}` };
  return { allow: true, why: `plan task ${active.id}` };
}

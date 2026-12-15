// Plan gate. Noam 2026-10-31: "Is an open spec not forcing you to follow it? Should we build something that
// will force you to follow it?" A written plan is only text; this makes it binding. Before any code file in
// the TermFleet repo is changed, the agent must have named the plan task it is working on, and that task must
// be open in the plan's current slice (D80: only Slice 1 may be built) or be an exception Noam approved.
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { mainRepo } from './main-repo.mjs';
import { VAULT_REQUESTS } from '../../termcontrol/bridge/request-docs.mjs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
// The hooks and released commands share the installed board implementation.
// Missing installation fails closed when board state is needed; legacy file fixtures need none.
const installedBoard = await import(pathToFileURL(path.join(homedir(), '.local/share/master-plan/board/board.mjs')).href).catch(() => null);
const boardCode = () => { if (!installedBoard) throw Error('Installed project board is unavailable'); return installedBoard; };
const openBoard = options => boardCode().openBoard(options);
const worktreeOf = where => boardCode().worktreeOf(where);

export const REPO = process.env.TERMFLEET_PLAN_REPO || mainRepo();
export const PLAN_DIR = process.env.TERMFLEET_PLAN_DIR || path.join(REPO, 'openspec/changes/rebuild-termcontrol-message-core');
export const ACTIVE_FILE = process.env.TERMFLEET_PLAN_ACTIVE || path.join(homedir(), '.local/share/termfleet/plan-active.json');
export const ACTIVE_MAX_AGE_MS = 2 * 60 * 60_000;
const REQUESTS_DIR = process.env.TERMFLEET_REQUESTS_DIR
  || VAULT_REQUESTS; // one place for where the request notes live

const LEDGER = process.env.TERMFLEET_LEDGER || path.join(homedir(), '.local/share/termfleet/requirements/ledger.jsonl');
export const PLAN_DB = process.env.PLAN_DOOR_DB || path.join(homedir(), '.local/share/termfleet/plan-tasks.db');
const PLAN_REL = 'openspec/changes/rebuild-termcontrol-message-core';
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

// S2.123 phase 4 (28 Nov): the gate no longer reads a checkout's working files, which any agent's stash, checkout or reset can change
// for everyone (18:05: a stash took E-21..E-27 and every gate refused approved work). Exceptions and the named task live on the
// project's board (git's shared folder, see tools/master-plan-board); open tasks come from the plan database. A caller that passes its
// own planDir or activeFile (the fixture tests) still gets the plain files, unchanged.
const legacy = (o) => Boolean(o) && (o.planDir !== undefined || o.activeFile !== undefined);
const withBoard = (repo, fn) => { const b = openBoard({ cwd: repo }); try { return fn(b); } finally { b.close(); } };
const EXCEPTION_LINE = /^- (E-\d+): (.*?) \(Noam (R-\d+)\)\s*$/gm;
const parseExceptions = (text) => [...text.matchAll(EXCEPTION_LINE)].map((m) => ({ id: m[1], text: m[2].trim().slice(0, 140), request: m[3] }));
/** Exceptions committed in the repo (never the working file): imported to the board once each, so older branches' lines still count. */
const committedExceptions = (repo) => {
  const r = spawnSync('git', ['-C', repo, 'show', `HEAD:${PLAN_REL}/exceptions.md`], { encoding: 'utf8' });
  return r.status === 0 ? parseExceptions(r.stdout) : [];
};
function boardExceptions(repo) {
  return withBoard(repo, (b) => {
    const have = new Set(b.records('exception').map((r) => r.key));
    for (const e of committedExceptions(repo)) if (!have.has(e.id)) b.setRecord('exception', e.id, { text: e.text, request: e.request }, { by: 'committed exceptions.md' });
    return b.records('exception').map((r) => ({ id: r.key, text: r.value.text, request: r.value.request }))
      .sort((a, c) => Number(a.id.slice(2)) - Number(c.id.slice(2)));
  });
}
const require = createRequire(import.meta.url);
/** Open Slice 1 and 2 tasks from the plan database (its task rows), never from a checkout's tasks.md. */
function databaseTasks(planDb) {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(planDb, { readOnly: true });
    try {
      return db.prepare("SELECT task_id, done, section, raw FROM plan_lines WHERE kind='task' ORDER BY pos").all()
        .filter((r) => !r.done && /^Slice [12]\b/.test(r.section || '') && /^S[12]\.\d+$/.test(r.task_id || ''))
        .map((r) => ({ id: r.task_id, text: String(r.raw).replace(/^- \[.\] \S+\s*/, '').trim().slice(0, 140) }));
    } finally { db.close(); }
  } catch { return []; }
}
const activeKey = (where) => worktreeOf(where) || path.resolve(where);

/** Open tasks of the slice that may be built now: lines "- [ ] S1.4 ..." under the Slice 1 heading. */
export function openTasks(planDir, { planDb = PLAN_DB } = {}) {
  if (planDir === undefined) return databaseTasks(planDb);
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
export function exceptions(planDir, { repo = REPO } = {}) {
  if (planDir === undefined) { try { return boardExceptions(repo); } catch { return []; } }
  return parseExceptions(read(path.join(planDir, 'exceptions.md')));
}

export const known = (id, planDir, options = {}) => openTasks(planDir, options).find((t) => t.id === id) || exceptions(planDir, options).find((e) => e.id === id) || null;

/** The task named in the worktree `where` is in (board). A string argument is the old single file (fixture tests). */
export function readActive(fileOrOptions) {
  if (typeof fileOrOptions === 'string') {
    try { const a = JSON.parse(readFileSync(fileOrOptions, 'utf8')); return a && typeof a.id === 'string' && Number.isFinite(a.at) ? a : null; } catch { return null; }
  }
  const { where = process.cwd(), repo = REPO } = fileOrOptions || {};
  try {
    const a = withBoard(repo, (b) => b.record('active', activeKey(where)));
    return a && typeof a.id === 'string' && Number.isFinite(a.at) ? a : null;
  } catch { return null; }
}

export function setActive(id, options = {}) {
  const { activeFile = ACTIVE_FILE, planDir = PLAN_DIR, now = Date.now(), where = process.cwd(), repo = REPO } = options;
  const task = legacy(options) ? known(id, planDir) : known(id, undefined, options);
  if (!task) return { ok: false, error: `${id} is not an open Slice 1 task or an approved exception.` };
  if (legacy(options)) {
    mkdirSync(path.dirname(activeFile), { recursive: true });
    writeFileSync(activeFile, JSON.stringify({ id, at: now, text: task.text }));
  } else withBoard(repo, (b) => b.setRecord('active', activeKey(where), { id, at: now, text: task.text }, { now }));
  return { ok: true, task };
}

/** An exception exists only for a request Noam really wrote (the request note must exist). */
export function addException(text, request, options = {}) {
  const { planDir = PLAN_DIR, requestsDir = REQUESTS_DIR, ledger = LEDGER, repo = REPO } = options;
  if (!/^R-\d+$/.test(request || '')) return { ok: false, error: 'An exception needs Noam\'s request id (--req R-12345).' };
  let found = false;
  try { found = readdirSync(requestsDir).some((f) => f.startsWith(`${request} - `) || f === `${request}.md`); } catch { /* unreadable */ }
  if (!found) { try { found = read(ledger).includes(`"id":"${request}"`); } catch { /* unreadable */ } }
  if (!found) return { ok: false, error: `${request} is not one of Noam's recorded requests.` };
  if (!legacy(options)) {
    // On the board: no working file is written, so nothing is left uncommitted for a stash to take.
    const all = exceptions(undefined, options);
    const id = `E-${Math.max(0, ...all.map((e) => Number(e.id.slice(2)))) + 1}`;
    withBoard(repo, (b) => b.setRecord('exception', id, { text: String(text).replace(/\s+/g, ' ').trim().slice(0, 140), request }, { by: 'termfleet-plan exception' }));
    return { ok: true, id };
  }
  const file = path.join(planDir, 'exceptions.md');
  const current = read(file);
  const n = Math.max(0, ...[...current.matchAll(/^- E-(\d+):/gm)].map((m) => Number(m[1]))) + 1;
  const header = current || '# Approved exceptions to the plan\n\nOnly work Noam himself asked for outside the open Slice 1 tasks. Each line names his request.\n\n';
  writeFileSync(file, `${header}${header.endsWith('\n') ? '' : '\n'}- E-${n}: ${String(text).replace(/\s+/g, ' ').trim().slice(0, 140)} (Noam ${request})\n`);
  return { ok: true, id: `E-${n}` };
}

/** Decide for one code change. `file` is an absolute path; anything outside the repo is not this plan's business. */
export function planDecision(file, options = {}) {
  const { now = Date.now(), repo = REPO } = options;
  const old = legacy(options), planDir = old ? (options.planDir ?? PLAN_DIR) : undefined;
  if (!file || !path.resolve(file).startsWith(repo + path.sep)) return { allow: true, why: 'outside the TermFleet repo' };
  const active = old ? readActive(options.activeFile ?? ACTIVE_FILE) : readActive({ where: options.where || file, repo });
  const tasks = openTasks(planDir, options);
  const excepted = exceptions(planDir, options);
  const list = [...tasks.map((t) => `${t.id} ${t.text}`), ...excepted.map((e) => `${e.id} ${e.text}`)].slice(0, 12).join('\n  ');
  const finished = !tasks.length && !excepted.length;
  if (finished) return { allow: false, message: 'Plan gate: Slice 1 has no open tasks left. That is a planned stop: tell Noam it is done, get his OK on the real-use check, and open the next slice in tasks.md (OpenSpec update) before building anything more. Work he asks for outside the plan: node scripts/termfleet-plan.mjs exception "<what>" --req R-<his request id>.' };
  const how = `Name the plan task this change belongs to: node scripts/termfleet-plan.mjs <id>\nOpen now:\n  ${list || '(no open Slice 1 tasks)'}\nWork Noam asked for that is not in the plan needs an exception first: node scripts/termfleet-plan.mjs exception "<what>" --req R-<his request id>. Read openspec/changes/rebuild-termcontrol-message-core/decisions.md and tasks.md; do not build later slices (D80).`;
  if (!active) return { allow: false, message: `Plan gate: no plan task is named for this work. ${how}` };
  if (now - active.at > ACTIVE_MAX_AGE_MS) return { allow: false, message: `Plan gate: your task ${active.id} was named over 2 hours ago; confirm it again. ${how}` };
  if (!known(active.id, planDir, options)) return { allow: false, message: `Plan gate: ${active.id} is no longer an open Slice 1 task (finished or not in the plan). ${how}` };
  return { allow: true, why: `plan task ${active.id}` };
}

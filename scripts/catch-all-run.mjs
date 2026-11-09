#!/usr/bin/env node
// S2.81: one command runs the whole Catch-all lane and prints one plain PASS/FAIL list that names the first failing step.
//   npm run lane:catch-all
// Read-only apart from running tests: it never touches a terminal or a chat.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildFindings } from '../termcontrol/bridge/catch-all-sweep.mjs';
import { checkTooling } from '../termcontrol/bridge/tooling-health.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

const nodeTest = (...files) => () => {
  const run = spawnSync(process.execPath, ['--test', ...files.map((f) => path.join(repo, f))], { cwd: repo, encoding: 'utf8', timeout: 300_000 });
  const failed = (run.stdout.match(/^not ok .*/gm) || []).slice(0, 3).join('; ');
  return run.status === 0 ? { ok: true } : { ok: false, detail: failed || run.stderr.slice(0, 200) || 'tests did not finish' };
};

export const STEPS = [
  { name: 'coverage matrix', run: () => (fs.existsSync(path.join(repo, 'docs/audits/catch-all-coverage-matrix.md')) ? { ok: true } : { ok: false, detail: 'the coverage matrix document is missing' }) },
  { name: 'replay gate', run: nodeTest('termcontrol/test/replay-gate.test.mjs', 'termcontrol/test/final-message-needs-noam.test.mjs', 'termcontrol/test/unknown-connection-question-card.test.mjs') },
  { name: 'cross-surface scenarios', run: nodeTest('termcontrol/test/cross-surface-matrix.test.mjs', 'termcontrol/test/codex-open-question-reads-waiting.test.mjs') },
  { name: 'unasked-terminal audit', run: () => { const a = readJson(path.join(cfg, 'unasked-terminals.json')); return !a ? { ok: false, detail: 'the audit file has not been written yet' } : a.count ? { ok: false, detail: `${a.count} terminal(s) nobody asked for or that died` } : { ok: true }; } },
  { name: 'status audit', run: () => { const a = readJson(path.join(cfg, 'status-truth.json')); return !a ? { ok: false, detail: 'the audit file has not been written yet' } : (a.violations || []).length ? { ok: false, detail: `${a.violations.length} pane(s) whose status disagrees with reality` } : { ok: true }; } },
  { name: 'tooling self-check', run: () => { const p = checkTooling({ repo }); return p.length ? { ok: false, detail: p.map((x) => x.text).join(' ') } : { ok: true }; } },
  { name: 'real-chat scorecard', run: () => {
    const since = new Date(Date.now() - 6 * 3_600_000); const stamp = new Date(since.getTime() - since.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    const run = spawnSync('python3', [path.join(repo, 'scripts/real-use-scorecard.py'), '--since', stamp], { encoding: 'utf8', timeout: 120_000 });
    if (run.status !== 0) return { ok: false, detail: 'the scorecard did not run' };
    const found = buildFindings({ scorecardText: run.stdout });
    return found.clear ? { ok: true } : { ok: false, detail: found.lines.join(' ') };
  } },
];

/** Pure. One plain list; the first failing step is named. */
export function report(results) {
  const lines = results.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok || !r.detail ? '' : ` — ${r.detail}`}`);
  const first = results.find((r) => !r.ok);
  const ok = !first;
  lines.push('', ok ? 'Everything passed.' : `First failing step: ${first.name}.`);
  return { text: lines.join('\n'), ok, firstFailing: first?.name ?? null };
}

/** Pure. One plan task per failing step, skipping steps already filed (by name). */
export function failuresToFile(results, filed = []) {
  return results.filter((r) => !r.ok && !filed.includes(r.name)).map((r) => ({ name: r.name, text: `LANE Catch-all path; Catch-all lane failure: ${r.name}. ${r.detail || 'no detail'} (filed by lane:catch-all ${new Date().toISOString().slice(0, 10)}).` }));
}

/** Files each new failure through the plan door, then renders. Remembers what it filed so it never files twice. */
function fileFailures(results) {
  const stateFile = path.join(cfg, 'catch-all-filed.json');
  const filed = readJson(stateFile)?.filed || [];
  const todo = failuresToFile(results, filed);
  for (const t of todo) {
    const r = spawnSync(process.execPath, ['scripts/plan-door.mjs', 'add', '--section', 'Slice 2 — all bots on the new base, small turns, true usage (opened 31 Oct by D89)', '--prefix', 'S2', t.text], { cwd: repo, encoding: 'utf8' });
    if (r.status !== 0) { console.log(`Could not file "${t.name}": ${(r.stderr || r.stdout).trim().slice(0, 160)}`); continue; }
    filed.push(t.name); console.log(`Filed as a plan task: ${t.name}`);
  }
  if (todo.length) { spawnSync(process.execPath, ['scripts/plan-door.mjs', 'render'], { cwd: repo }); fs.mkdirSync(cfg, { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify({ filed })); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const results = STEPS.map((step) => { let r; try { r = step.run(); } catch (error) { r = { ok: false, detail: error.message }; } return { name: step.name, ...r }; });
  const out = report(results);
  console.log(out.text);
  if (process.argv.includes('--file-failures')) fileFailures(results);
  process.exit(out.ok ? 0 : 1);
}

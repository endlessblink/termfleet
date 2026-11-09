// S2.78: one timed sweep that gathers the real-chat scorecard and every audit into a plain "what I found" list,
// so failures reach Noam without him stumbling on them. Read-only: it reports, it never fixes or closes anything.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { checkTooling } from './tooling-health.mjs';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Pure. Turns the scorecard text and the audit files into plain sentences. */
export function buildFindings({ scorecardText = '', unasked = {}, truth = {}, loops = [], tooling = [] } = {}) {
  const lines = [];
  const classes = [];
  const hit = /Things Noam would have hit:\s*(\d+)\s*\(([^)]*)\)/.exec(scorecardText);
  if (hit && Number(hit[1]) > 0) {
    const parts = hit[2].split(',').map((p) => p.trim()).filter((p) => !/\b0$/.test(p));
    lines.push(`${plural(Number(hit[1]), 'thing', 'things')} in your real chats you would have hit: ${parts.join(', ')}.`);
    for (const p of parts) classes.push(`chat:${p.replace(/\s*\d+$/, '')}`);
  }
  const terminals = (unasked.findings || []).length;
  if (terminals) {
    lines.push(`${plural(terminals, 'terminal nobody asked for or that has died, not closed', 'terminals nobody asked for or that have died, not closed')}.`);
    classes.push('unasked-terminals');
  }
  const wrong = (truth.violations || []).length;
  if (wrong) {
    lines.push(`${plural(wrong, 'terminal whose status disagrees with what it is really doing', 'terminals whose status disagrees with what they are really doing')}.`);
    classes.push('status-mismatch');
  }
  if (loops.length) {
    lines.push(`${plural(loops.length, 'stop check', 'stop checks')} blocked the same turn over and over and gave up (${[...new Set(loops.map((l) => l.gate))].join(', ')}).`);
    classes.push('stop-loop');
  }
  for (const t of tooling) { lines.push(t.text); classes.push(t.kind); }
  const clear = lines.length === 0;
  if (clear) lines.push('Nothing found in your real chats or terminals since the last sweep.');
  return { lines, classes, clear };
}

/** Classes in `now` that were not in `before`. */
export const newClasses = (now = [], before = []) => now.filter((c) => !before.includes(c));

/** Escapes recorded by the stop-loop guard (scripts/lib/stop-loop-guard.mjs) since `since`. */
function readEscapes(file, since) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((row) => row.at >= since); } catch { return []; }
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };

/** Runs the read-only scorecard for the last `hours`, builds the findings, writes `file`, returns { found, fresh }. */
export function runSweep({ repo, cfgDir, file, hours = 6, now = Date.now(), run = execFile }) {
  const since = new Date(now - hours * 3_600_000);
  const stamp = new Date(since.getTime() - since.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  return new Promise((resolve) => {
    run('python3', [path.join(repo, 'scripts', 'real-use-scorecard.py'), '--since', stamp], { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      const found = buildFindings({
        scorecardText: error ? '' : String(stdout),
        unasked: readJson(path.join(cfgDir, 'unasked-terminals.json')),
        truth: readJson(path.join(cfgDir, 'status-truth.json')),
        loops: readEscapes(path.join(cfgDir, 'stop-loop-escapes.jsonl'), now - hours * 3_600_000),
      });
      const before = readJson(file).classes || [];
      const fresh = newClasses(found.classes, before);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(`${file}.tmp`, JSON.stringify({ at: now, ...found, scorecardRan: !error }));
        fs.renameSync(`${file}.tmp`, file);
      } catch { /* a missing file never stops the bridge */ }
      resolve({ found, fresh });
    });
  });
}

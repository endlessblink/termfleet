#!/usr/bin/env node
// Inventory of every entry in the repo MASTER_PLAN.md (S2.34): id, title, date, status words, size. Read-only; the review decisions come after, from this list.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lines = fs.readFileSync(path.join(repo, 'MASTER_PLAN.md'), 'utf8').split('\n');
const entries = [];
let cur = null;
lines.forEach((line, i) => {
  const m = /^(#{2,4}) (.+)$/.exec(line);
  if (m) {
    if (cur) { cur.end = i; entries.push(cur); }
    const head = m[2];
    const id = (/\b((?:TC|TF|BUG|FEATURE|TASK|INQUIRY|S\d)-?[\w.]*\d)\b/.exec(head) || [])[1] || null;
    const date = (/\b(20\d\d-\d\d-\d\d)\b/.exec(head) || [])[1] || null;
    const paren = [...head.matchAll(/\(([A-Z_ ,/-]{3,40})\)/g)].map((x) => x[1]).join(' ');
    cur = { line: i + 1, level: m[1].length, id, date, status: (paren || (/\b(DONE|BUILT|VERIFYING|IN_PROGRESS|TODO|BLOCKED|OBSOLETE|REVIEW|PLANNED|DROPPED)\b/.exec(head) || [])[1] || '').trim(), title: head.slice(0, 140) };
  }
});
if (cur) { cur.end = lines.length; entries.push(cur); }
const statuses = {};
for (const e of entries) { const k = e.status || '(none)'; statuses[k] = (statuses[k] || 0) + 1; }
const withId = entries.filter((e) => e.id), dated = entries.filter((e) => e.date);
const out = { total: entries.length, withTaskId: withId.length, dated: dated.length, statuses, entries };
fs.writeFileSync(path.join(repo, 'docs/plan-review/inventory.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ total: out.total, withTaskId: out.withTaskId, dated: out.dated, statuses }));

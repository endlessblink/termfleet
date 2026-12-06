#!/usr/bin/env node
// Prints a short text view of a usable run's result.json (default docs/usable/latest/result.json): every journey,
// every pass rule, every failed press, and the screen checks grouped by rule. Use: node scripts/usable/summary.mjs [file]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const file = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'usable', 'latest', 'result.json');
const r = JSON.parse(fs.readFileSync(file, 'utf8'));
console.log(r.topLine);
for (const x of r.results) {
  console.log(`${x.id} ${x.verdict} ${x.seconds ?? ''}s ${x.cannot ? '- ' + x.cannot.slice(0, 120) : ''}`);
  for (const e of x.expects) console.log(`   ${e.ok ? 'ok ' : 'BAD'} ${e.text.slice(0, 160)}`);
  for (const p of x.pressed || []) if (!p.ok) console.log(`   PRESS ${p.name}: ${String(p.problem).slice(0, 160)}`);
}
const by = {};
for (const f of r.screenFailures) (by[f.rule] ||= []).push(`${f.journey}: ${f.text}`);
for (const [k, v] of Object.entries(by)) { console.log(`\n## ${k} ${v.length}`); for (const t of [...new Set(v)].slice(0, 14)) console.log('  -', t.slice(0, 220)); }

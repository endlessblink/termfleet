#!/usr/bin/env node
// Compares several results of `npm run usable` (result.json files): which journeys changed verdict, which pass
// rules and screen checks changed between runs. A difference means the run (or the product) is not steady there.
// Use: node scripts/usable/compare.mjs runA/result.json runB/result.json [runC/result.json ...]
import fs from 'node:fs';
const runs = process.argv.slice(2).map((f) => ({ f, r: JSON.parse(fs.readFileSync(f, 'utf8')) }));
if (runs.length < 2) { console.error('give two or more result.json files'); process.exit(2); }
console.log(runs.map((x, i) => `run ${i + 1}: ${x.r.topLine}`).join('\n'));
const ids = [...new Set(runs.flatMap((x) => x.r.results.map((j) => j.id)))];
let steady = 0;
const unsteady = [];
for (const id of ids) {
  const per = runs.map((x) => x.r.results.find((j) => j.id === id));
  const verdicts = per.map((j) => j?.verdict || 'missing');
  const bad = per.map((j) => new Set((j?.expects || []).filter((e) => !e.ok).map((e) => e.text.replace(/\d+/g, '#'))));
  const rules = per.map((j) => new Set((j?.universal || []).map((u) => u.rule)));
  const same = new Set(verdicts).size === 1
    && bad.every((s) => s.size === bad[0].size && [...s].every((t) => bad[0].has(t)))
    && rules.every((s) => s.size === rules[0].size && [...s].every((t) => rules[0].has(t)));
  if (same) { steady++; continue; }
  const lines = [`${id} ${per.find(Boolean)?.title || ''}: ${verdicts.join(' / ')}`];
  const allBad = new Set(bad.flatMap((s) => [...s]));
  for (const t of allBad) { const where = bad.map((s, i) => (s.has(t) ? i + 1 : null)).filter(Boolean); if (where.length !== runs.length) lines.push(`   only in run ${where.join(',')}: ${t.slice(0, 150)}`); }
  const allRules = new Set(rules.flatMap((s) => [...s]));
  for (const t of allRules) { const where = rules.map((s, i) => (s.has(t) ? i + 1 : null)).filter(Boolean); if (where.length !== runs.length) lines.push(`   screen check "${t}" only in run ${where.join(',')}`); }
  unsteady.push(lines.join('\n'));
}
console.log(`\n${steady} of ${ids.length} journeys gave the same result in every run.`);
if (unsteady.length) console.log(`\nDifferent between runs:\n${unsteady.join('\n')}`);

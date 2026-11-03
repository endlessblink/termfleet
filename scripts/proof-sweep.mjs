#!/usr/bin/env node
// node scripts/proof-sweep.mjs [--days 1]
// For each built item that has a real-use signal (docs/plan-review/proof-signals.json), reads the scorecard over
// the last N days and says: CLEAN (enough real replies, signal at zero), NOT CLEAN, or NOT ENOUGH DATA.
// Items with no signal are listed so they are not forgotten. It only reports; closing an item stays a plan-door step.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const apply = process.argv.includes('--apply');
const days = Number(process.argv[process.argv.indexOf('--days') + 1]) || 1;
const cfg = JSON.parse(fs.readFileSync(new URL('../docs/plan-review/proof-signals.json', import.meta.url), 'utf8'));
const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 16);
const out = execFileSync('node', [new URL('./real-reply-quality.mjs', import.meta.url).pathname, '--since', since], { encoding: 'utf8' });
const lines = out.split('\n');
const head = lines[0].split('\t');
const total = lines.find((l) => l.startsWith('TOTAL'))?.split('\t');
if (!total) { console.error('no TOTAL row in scorecard output'); process.exit(2); }
const col = (n) => Number(total[head.indexOf(n)]);
const replies = col('replies');
const failing = new Set();
for (const [id, cols] of Object.entries(cfg.signals)) {
  const vals = cols.map((c) => `${c}=${col(c)}`).join(' ');
  const bad = cols.some((c) => col(c) > 0);
  const verdict = replies < cfg.minReplies ? 'NOT ENOUGH DATA' : bad ? 'NOT CLEAN' : 'CLEAN';
  if (verdict === 'NOT CLEAN') failing.add(id);
  console.log(`${id}\t${verdict}\t${vals}\t(${replies} real replies, last ${days}d)`);
}
const plan = fs.readFileSync(new URL('../MASTER_PLAN.md', import.meta.url), 'utf8');
const noSignal = [...plan.matchAll(/^\| (\S+) \| Carried[^|]*\|[^|]*\| Review \|/gm)].map((m) => m[1]).filter((id) => !(id in cfg.signals));
console.log(`\nIn Review with no real-use signal yet: ${noSignal.length}\n${noSignal.join(' ')}`);

// Phone use (S2.37): controls tapped on the phone, from the bridge's local phone-usage.jsonl.
try {
  const file = (process.env.TC_CONFIG_DIR || `${process.env.HOME}/.config/termcontrol`) + '/phone-usage.jsonl';
  const cut = Date.now() - days * 86400_000;
  const counts = {};
  for (const l of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) { const e = JSON.parse(l); if (e.at >= cut) counts[e.control] = (counts[e.control] || 0) + 1; }
  console.log(`\nPhone taps, last ${days}d: ` + (Object.keys(counts).length ? Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${k} ${v}`).join(', ') : 'none yet'));
} catch { console.log('\nPhone taps: none recorded yet'); }

// Archived (proven) items come back if their signal fails again.
if (apply) {
  const { reopenFailing } = await import('./lib/proven-items.mjs');
  const file = new URL('../docs/plan-review/carried.json', import.meta.url).pathname;
  const carried = JSON.parse(fs.readFileSync(file, 'utf8'));
  const back = reopenFailing(carried, failing);
  if (back.length) { fs.writeFileSync(file, JSON.stringify(carried, null, 2)); execFileSync('node', [new URL('./plan-door.mjs', import.meta.url).pathname, 'render'], { stdio: 'inherit' }); }
  console.log(back.length ? `Brought back: ${back.map((c) => c.id).join(' ')}` : 'Nothing to bring back.');
}

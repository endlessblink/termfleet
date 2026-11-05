#!/usr/bin/env node
// node scripts/proof-sweep.mjs [--days 1]
// For each built item that has a real-use signal (docs/plan-review/proof-signals.json), reads the scorecard over
// the last N days and says: CLEAN (enough real replies, signal at zero), NOT CLEAN, or NOT ENOUGH DATA.
// Items with no signal are listed so they are not forgotten. It only reports; closing an item stays a plan-door step.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { assessProofSignals, proofWindowDays } from './lib/proven-signals.mjs';
import {mutateCarried} from './lib/carried-store.mjs';
const apply = process.argv.includes('--apply');
let days;
try { days = proofWindowDays(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exit(2); }
const cfg = JSON.parse(fs.readFileSync(new URL('../docs/plan-review/proof-signals.json', import.meta.url), 'utf8'));
const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 16);
const out = execFileSync('node', [new URL('./real-reply-quality.mjs', import.meta.url).pathname, '--since', since], { encoding: 'utf8' });
const assessment = assessProofSignals(out, cfg);
const failing = new Set(assessment.failing);
for (const item of assessment.items) {
  const values = Object.entries(item.counts || {}).map(([name, value]) => `${name}=${value}`).join(' ');
  console.log(`${item.id}\t${item.verdict}\t${values || item.reason}\t(${item.replies ?? 'unknown'} real replies, last ${days}d)`);
}
if (!assessment.valid) { console.error(`Proof sweep unverified: ${assessment.reason}. Nothing changed.`); process.exit(2); }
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
  const back = mutateCarried(file,carried=>{
    const reopened=reopenFailing(carried,failing);
    return {changed:reopened.length>0,value:reopened};
  });
  if (back.length) execFileSync('node', [new URL('./plan-door.mjs', import.meta.url).pathname, 'render'], { stdio: 'inherit' });
  console.log(back.length ? `Brought back: ${back.map((c) => c.id).join(' ')}` : 'Nothing to bring back.');
}

#!/usr/bin/env node
// node scripts/scan-cleaner.mjs [--min-minutes 10]            lists old disk-scan processes (read-only)
// node scripts/scan-cleaner.mjs --stop <pid> [<pid>...] --yes   stops ONLY the pids named, and only if they are still scans (S2.28)
// It never stops anything by itself: the caller must show Noam the list and get his yes first.
import { execFileSync } from 'node:child_process';

const SCANNERS = /^(?:du|find|gdu|dust|ncdu|dua|ncdu2|tree|fd|duf|rg|ripgrep)$/;
const WIDE = /(?:^|\s)(?:\/|~|\/home(?:\/[^\s/]+)?\/?|\/media(?:\/[^\s/]+)?\/?|\/mnt\/?)(?:\s|$)/;

/** Pure: parse `ps -eo pid,etimes,rss,comm,args` text into the scan processes older than minMinutes. */
export function findScans(psText, { minMinutes = 10, self = process.pid } = {}) {
  const out = [];
  for (const line of String(psText).split('\n').slice(1)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const [, pid, secs, rss, comm, args] = m;
    if (Number(pid) === self || !SCANNERS.test(comm)) continue;
    if (Number(secs) < minMinutes * 60) continue;
    if (/^(?:rg|ripgrep|fd|tree)$/.test(comm) && !WIDE.test(args)) continue;   // a search inside a project is normal
    if (/claude|codex|lean-ctx/.test(args) && comm !== 'du' && comm !== 'find') continue;
    out.push({ pid: Number(pid), minutes: Math.round(Number(secs) / 60), rssMb: Math.round(Number(rss) / 1024), command: args.slice(0, 120) });
  }
  return out;
}

const ps = () => execFileSync('ps', ['-eo', 'pid,etimes,rss,comm,args', '--sort=-etimes'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const minMinutes = Number(arg('--min-minutes')) || 10;
  if (process.argv.includes('--stop')) {
    if (!process.argv.includes('--yes')) { console.error('Refused: stopping needs --yes after Noam has said yes to this exact list.'); process.exit(2); }
    const pids = process.argv.slice(process.argv.indexOf('--stop') + 1).filter((x) => /^\d+$/.test(x)).map(Number);
    const live = new Map(findScans(ps(), { minMinutes: 0 }).map((s) => [s.pid, s]));
    for (const pid of pids) {
      if (!live.has(pid)) { console.log(`${pid}: not a running scan any more, left alone`); continue; }
      try { process.kill(pid, 'SIGTERM'); console.log(`${pid}: stopped (${live.get(pid).command})`); } catch (e) { console.log(`${pid}: could not stop (${e.code})`); }
    }
  } else {
    const scans = findScans(ps(), { minMinutes });
    if (!scans.length) console.log(`No disk scan has been running for ${minMinutes}+ minutes.`);
    for (const s of scans) console.log(`${s.pid}\t${s.minutes} min\t${s.rssMb} MB\t${s.command}`);
  }
}

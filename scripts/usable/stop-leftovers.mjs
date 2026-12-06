#!/usr/bin/env node
// Stops anything an interrupted `npm run usable` left running. It only ever touches processes whose environment
// carries USABLE_WORLD or USABLE_SANDBOX=1 (set by the run itself), and their children (the headless browser
// clears its children's environment, so those are found through their parent). His own processes never qualify.
// Prints what it stopped. Use: node scripts/usable/stop-leftovers.mjs [--dry]
import fs from 'node:fs';
const dry = process.argv.includes('--dry');
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const procs = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid).map((p) => {
  const stat = read(`/proc/${p}/stat`);
  const ppid = Number((stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) || 0);
  return { pid: Number(p), ppid, env: read(`/proc/${p}/environ`), cmd: read(`/proc/${p}/cmdline`).split('\0').join(' ').slice(0, 120) };
});
const ours = new Set(procs.filter((p) => p.env.split('\0').some((v) => v.startsWith('USABLE_WORLD=') || v === 'USABLE_SANDBOX=1')).map((p) => p.pid));
for (let grew = true; grew;) { grew = false; for (const p of procs) if (!ours.has(p.pid) && ours.has(p.ppid)) { ours.add(p.pid); grew = true; } }
const stopped = procs.filter((p) => ours.has(p.pid));
if (!dry) for (const p of stopped) { try { process.kill(p.pid, 'SIGKILL'); } catch {} }
console.log(stopped.length ? `${dry ? 'would stop' : 'stopped'} ${stopped.length}:\n${stopped.map((p) => `${p.pid} ${p.cmd}`).join('\n')}` : 'nothing of the usable run is running');

// Preload for the moved-bot guard only: every repeating timer of the bridge slower than 2 s runs every 2 s, and the bridge's own
// start-up delays are shortened too. It records which intervals were asked for, so the guard can show that none was skipped.
import fs from 'node:fs';

const log = process.env.TC_FAST_TIMERS_LOG, every = globalThis.setInterval, once = globalThis.setTimeout, count = new Map();
const note = () => { try { fs.writeFileSync(log, JSON.stringify(Object.fromEntries(count))); } catch { /* the guard then fails on the missing log */ } };
globalThis.setInterval = (action, ms, ...rest) => {
  if (!(ms > 2000)) return every(action, ms, ...rest);
  const key = `${ms}:${(new Error().stack || '').split('\n').slice(2).find((l) => /server\.mjs|automation-pause/.test(l)) ? 'bridge' : 'other'}`;
  if (!count.has(key)) count.set(key, 0);
  return every((...args) => { count.set(key, count.get(key) + 1); note(); return action(...args); }, 2000, ...rest);
};
globalThis.setTimeout = (action, ms, ...rest) => once(action, ms > 30_000 && /server\.mjs/.test((new Error().stack || '').split('\n')[2] || '') ? 1500 : ms, ...rest);

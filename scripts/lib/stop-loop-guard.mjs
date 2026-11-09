// S2.82: a Stop gate must not loop. A gate may block the same turn with the same reason a few times; after that it lets the
// turn end and records that it looped (read by the timed sweep), so a demand that cannot be met stops burning tokens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_IDENTICAL_BLOCKS = 3;
const STALE_MS = 10 * 60_000;

const defaultDir = () => process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');

/** Returns { block, escaped }. `block` is false when the gate should let the turn end. Never throws. */
export function stopGuard({ session, gate, reason, now = Date.now(), dir = defaultDir() }) {
  try {
    const file = path.join(dir, 'stop-loop-state.json');
    let state = {};
    try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { state = {}; }
    const key = `${session || 'unknown'}|${gate}`;
    const prior = state[key];
    const same = prior && prior.reason === reason && now - prior.at <= STALE_MS;
    const count = same ? prior.count + 1 : 1;
    if (count > MAX_IDENTICAL_BLOCKS) {
      delete state[key];
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, 'stop-loop-escapes.jsonl'), `${JSON.stringify({ at: now, session: session || null, gate, reason: String(reason).slice(0, 200), blocks: count - 1 })}\n`);
      fs.writeFileSync(file, JSON.stringify(state));
      return { block: false, escaped: true };
    }
    state[key] = { reason, count, at: now };
    for (const [k, v] of Object.entries(state)) if (now - v.at > STALE_MS) delete state[k];
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
    return { block: true, escaped: false };
  } catch {
    return { block: true, escaped: false };
  }
}

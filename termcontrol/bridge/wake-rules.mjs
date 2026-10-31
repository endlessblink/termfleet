import fs from 'node:fs';
import path from 'node:path';

/**
 * S2.4 (D5, D8, D51): what wakes a bot is a list, not scattered code. One row per kind of event; `wakes: false`
 * means it is only shown to Noam and costs no tokens. Noam can change a row in `wake-rules.json` (next to the bots);
 * every change is logged in `wake-rules.log`. A kind that is not in the list wakes nothing: no hidden timers.
 * Hourly reminders and timer wakes have no row, so they cannot exist.
 */
export const DEFAULT_RULES = {
  'helper-received': { wakes: false, d5: 1 },
  'helper-step': { wakes: false, d5: 2 },
  'helper-asks': { wakes: true, d5: 3, note: 'the bot may answer routine questions' },
  'helper-quiet': { wakes: true, d5: 4, note: 'check on it' },
  'helper-crashed': { wakes: true, d5: 5 },
  'helper-limit': { wakes: true, d5: 6, note: 'move the work to the backup' },
  'helper-finished': { wakes: true, d5: 7, note: 'report the result' },
  'helper-no-proof': { wakes: true, d5: 8, note: 'send it back' },
  'helper-wrong-way': { wakes: true, d5: 9 },
  'helper-duplicate': { wakes: false, d5: 10 },
  'bot-turn-failed': { wakes: false, d5: 11 },
  'idle-open-requests': { wakes: false, d5: 12, note: 'no hourly reminders' },
  'noam-message': { wakes: true, d5: 13 },
  'noam-routine': { wakes: true, d5: 14 },
  'message-late': { wakes: true, d5: 15 },
  'self-check': { wakes: true, note: 'the bot checks its own claim before ending a turn' },
  'code-landed': { wakes: true, note: 'merge watcher' },
  'helper-close': { wakes: true, note: 'a finished helper can be closed' },
};

export function validateRules(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return 'rules must be an object';
  for (const [kind, row] of Object.entries(rules)) {
    if (!/^[a-z0-9-]{2,40}$/.test(kind)) return `bad kind name: ${kind}`;
    if (!row || typeof row.wakes !== 'boolean') return `${kind}: wakes must be true or false`;
  }
  return null;
}

export function createWakeRules({ dir, now = Date.now } = {}) {
  const file = path.join(dir, 'wake-rules.json');
  const log = path.join(dir, 'wake-rules.log');
  const load = () => {
    try { const saved = JSON.parse(fs.readFileSync(file, 'utf8')); const bad = validateRules(saved); if (!bad) return { ...DEFAULT_RULES, ...saved }; }
    catch { /* no file or unreadable: the defaults stand */ }
    return { ...DEFAULT_RULES };
  };
  return {
    rules: load,
    /** Unknown kinds wake nothing. A call with no kind at all is a code path not yet moved onto the list: it still wakes. */
    wakes: (kind) => (kind == null ? true : load()[kind]?.wakes === true),
    set(kind, wakes, who = 'noam') {
      let current = {}; try { current = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new file */ }
      const next = { ...current, [kind]: { ...(DEFAULT_RULES[kind] || {}), wakes } };
      const bad = validateRules(next); if (bad) return { error: bad };
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(next, null, 1));
      fs.appendFileSync(log, `${new Date(now()).toISOString()} ${who} ${kind} wakes=${wakes}\n`);
      return { ok: true };
    },
  };
}

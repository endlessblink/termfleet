/**
 * S2.3 (D86, D70): Noam is told once when a plan reaches 80% in a window, and once when it reaches 85% (new work on
 * it is held until the window renews). "Once" is per provider, window and reset time, so a renewal starts fresh.
 * Reads the same readings the meter shows; never calls a provider.
 */
const NAMES = { claude: 'Claude', codex: 'GPT' };
const WINDOW = { fiveHour: '5-hour', weekly: 'weekly' };
const at = (ms) => new Date(ms).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });

export function usageAlerts(usage, sent = {}, { biggestUser = null } = {}) {
  const who = biggestUser ? ` Biggest user this week: ${biggestUser}.` : '';
  const notes = []; const next = { ...sent };
  for (const p of usage?.providers || []) {
    if (!p.known) continue;
    for (const w of p.windows || []) {
      if (w.renewed || w.resetsAt == null) continue;
      const used = 100 - w.remainingPercent;
      for (const [level, text] of [[85, `${NAMES[p.id] || p.label} ${WINDOW[w.kind] || w.kind} use is at ${used}%. New ${NAMES[p.id] || p.label} work is held until it renews ${at(w.resetsAt)}; the other model stays available.${who}`], [80, `${NAMES[p.id] || p.label} ${WINDOW[w.kind] || w.kind} use is at ${used}%. It renews ${at(w.resetsAt)}; the other model is available if you want to move work.${who}`]]) {
        if (used < level) continue;
        const key = `${p.id}:${w.kind}:${level}:${w.resetsAt}`;
        // 85 covers 80: one note per window is enough once it is past both lines.
        const covered = level === 80 && next[`${p.id}:${w.kind}:85:${w.resetsAt}`];
        if (!next[key] && !covered) { next[key] = true; notes.push({ title: level === 85 ? 'Usage limit near' : 'Usage at 80%', body: text, url: '/' }); }
        break;
      }
    }
  }
  // forget windows that already renewed
  for (const key of Object.keys(next)) { const reset = Number(key.split(':')[3]); if (reset && reset < Date.now() - 86400000) delete next[key]; }
  return { notes, state: next };
}

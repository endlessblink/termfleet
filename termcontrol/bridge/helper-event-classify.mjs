// S2.24 (4-lite): read-only. Sorts helper events that sit in observed/pending into
// "held on purpose" (stale parent, closeability record) and "possibly lost" (a completion whose parent still matches).
import { HELD_BY_DESIGN } from './unwoken-note.mjs';

export function classifyHelperEvent(event) {
  if (!['observed', 'pending'].includes(event?.state)) return 'settled';
  if (event.identity?.kind && event.identity.kind !== 'completion') return 'held-by-design';
  const failed = event.wakeVerdict?.failed;
  if (failed && HELD_BY_DESIGN.has(failed)) return 'held-by-design';
  return 'possibly-lost';
}

export function classifyBot(bot) {
  const out = { 'held-by-design': [], 'possibly-lost': [] };
  for (const [key, event] of Object.entries(bot?.helperEvents || {})) {
    const kind = classifyHelperEvent(event);
    if (kind !== 'settled') out[kind].push({ id: key.slice(0, 10), failed: event.wakeVerdict?.failed ?? null, since: event.at ?? null });
  }
  return out;
}

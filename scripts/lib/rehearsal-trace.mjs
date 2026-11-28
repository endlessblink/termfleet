// The shape of Noam's real traffic, read-only, for the real-use rehearsal (scripts/real-use-rehearsal.mjs).
// Only times, kinds and counts leave his records: never his words. A message becomes { at, kind }, its turn { dur, question, fresh },
// a helper it started { after, runs, blips } and a bridge restart a time. Nothing here writes anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Which recorded real turn a background turn of the replay plays (S1.7, manager 26 Nov): always one of the same kind. A note the
 * replay raised for a real turn it did not cause carries that turn's mark and plays exactly it; any other background turn plays the
 * unused real turn of its own kind nearest in time, within an hour. A turn never takes a real turn of another kind, so the same saved
 * trace gives the same starts on every version, however many background turns that version makes.
 */
export const WAKE_MARK = /\[rehearsal wake (\d+)\]/;
export function pickWake({ wakes = [], used, kind, words = '', now, at = (w) => w.at, within = 60 * 60_000, raised = new Set() }) {
  const marked = WAKE_MARK.exec(words);
  if (marked) { const w = wakes[Number(marked[1])]; if (w && w.kind === kind && !used.has(w)) { used.add(w); return w; } return null; }
  let best = null;
  for (const w of wakes) { if (w.kind !== kind || used.has(w) || raised.has(w)) continue; /* a raised one waits for its own note */ const d = Math.abs(at(w) - now); if (d <= within && (!best || d < best.d)) best = { w, d }; }
  if (best) used.add(best.w);
  return best?.w || null;
}

export function chatRows(folder) {
  const db = path.join(folder, 'record', 'record.sqlite');
  if (fs.existsSync(db)) {
    const d = new DatabaseSync(db, { readOnly: true });
    try { return d.prepare('select payload from entries order by ordinal').all().map((x) => JSON.parse(x.payload)).filter((p) => p.line).map((p) => JSON.parse(p.line)); }
    finally { d.close(); }
  }
  try { return fs.readFileSync(path.join(folder, 'chat.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  catch { return []; }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isTick = (r) => r.role === 'event' && /· running \d+ min$/.test(String(r.text || ''));
// What a reply claims, by shape only: "Done:" lines (the bridge checks such a claim with a turn of its own) and a question card.
// `says`: which of the bridge's own reply checks the real reply set off (a promised hand-off, an unproven "fixed", waiting with no card),
// judged by the caller with the bridge's functions; only the names are kept.
const shape = (reply, says) => ({ says: says ? says(String(reply.text || '')) : [], question: Boolean(reply.question) });
// Which of his requests a helper was for (ids only), and whether that request is old: captured more than 12 h before the turn.
const reqsOf = (h) => [...new Set(String(h.text || '').match(/\bR-\d+\b/g) || [])];
/** A turn no message of his started: what the bridge had just put in front of the bot. */
function trigger(rows, start) {
  const before = rows.filter((r) => r.at <= start && r.at > start - 120_000 && r.role !== 'activity' && !(r.role === 'start-request' && r.entry === 'waiting')).at(-1);
  if (!before) return 'chained';
  if (before.role === 'helper-recovery' || /^Automatic helper recovery/.test(String(before.text || ''))) return 'recovery';
  if (before.role === 'event' && (before.system === 'finished' || before.helperCompletionId || before.helperEventId || /has finished|ended turn|turn ended/.test(String(before.text || '')))) return 'helper-finished';
  return 'chained';
}

/** One bot's traffic since `since`, as shapes. `settings` is its saved state (provider, active, fallback). */
export function botTrace(folder, settings, since, restarts = [], captured = new Map(), assigned = new Map(), says = null) {
  const rows = chatRows(folder).filter((r) => Number(r.at) > 0).sort((a, b) => a.at - b.at);
  const fresh = (() => { try { return fs.readFileSync(path.join(folder, 'fresh-start.log'), 'utf8').split('\n').map((l) => Date.parse(l.split(' ')[0])).filter(Number.isFinite); } catch { return []; } })();
  const replies = rows.filter((r) => r.role === 'bot' && !r.side);
  // A hand-off row starts a helper when it is the first for its terminal; a later one sends that helper more work.
  const firstFor = new Map(); for (const h of rows) if (h.role === 'handoff' && h.pane && !firstFor.has(h.pane)) firstFor.set(h.pane, h);
  const isStart = (h) => firstFor.get(h.pane) === h || h.to === 'a new terminal agent';
  const events = [];
  for (const r of rows) {
    if (Number(r.at) < since) continue;
    if (r.role === 'operator' && !r.deleted) {
      const routine = r.origin === 'system' || r.origin === 'routine' || String(r.sendId || '').startsWith('auto-');
      const reply = replies.find((x) => x.at > r.at);
      const start = reply ? Number(reply.answered) || r.at : r.at;
      // A restart that came while this turn ran cut it: kept as its point in the turn (a restart while nothing ran cuts nothing).
      const cut = reply ? restarts.find((t) => t > start && t < reply.at) : null;
      const turn = reply ? { dur: clamp(reply.at - start, 5_000, 20 * 60_000), question: Boolean(reply.question), fresh: fresh.some((t) => t >= start - 3_000 && t <= start + 5_000), ...(cut ? { cut: cut - start } : {}) } : null;
      // Helpers that turn started, when they ended, and every time after that the old system saw the terminal "working" again.
      const helpers = !reply ? [] : helpersIn(start, reply);
      events.push({ at: r.at, kind: routine ? 'routine' : r.answerTo ? 'answer' : 'owner', turn: turn && { ...turn, ...shape(reply, says) }, helpers, sends: reply ? sendsIn(start, reply) : [], ...(reply ? { start } : {}) });
    } else if (r.role === 'note' && /^Stopped/.test(String(r.text || ''))) events.push({ at: r.at, kind: 'stop' });
  }
  // Turns no message of his started (a helper finished, a recovery, the bridge's own check of a reply): replayed by kind, in order.
  const own = new Set(events.map((e) => e.start).filter(Boolean)), wakes = [];
  for (const reply of replies) {
    const start = Number(reply.answered); if (!start || start < since || own.has(start)) continue;
    wakes.push({ at: start, kind: trigger(rows, start), dur: clamp(reply.at - start, 5_000, 20 * 60_000), ...shape(reply, says), helpers: helpersIn(start, reply), sends: sendsIn(start, reply) });
  }
  // Sends that reached the helper leave a hand-off row; sends that were refused or lost leave only their delivery entry, which says so.
  function sendsIn(start, reply) {
    const reached = rows.filter((h) => h.role === 'handoff' && h.pane && h.at >= start && h.at <= reply.at && !isStart(h)).map((h) => ({ h, outcome: 'received' }));
    const failed = rows.filter((d) => d.role === 'start-request' && d.entry === 'delivery' && d.kind === 'send' && d.pane && d.at >= start && d.at <= reply.at && ['refused', 'lost'].includes(d.state)).map((d) => ({ h: d, outcome: d.state }));
    return [...reached, ...failed].sort((a, b) => a.h.at - b.h.at).map(({ h, outcome }) => {
      const reqs = [...new Set([...reqsOf(h), ...(assigned.get(h.pane) || [])])];
      return { after: clamp(h.at - start, 0, 20 * 60_000), pane: h.pane, reqs, outcome, old: reqs.length > 0 && reqs.every((id) => (captured.get(id) ?? Infinity) < start - 12 * 3_600_000) };
    });
  }
  function helpersIn(start, reply) {
    return rows.filter((h) => h.role === 'handoff' && h.pane && h.at >= start && h.at <= reply.at && isStart(h)).map((h) => {
        const done = rows.find((e) => e.at > h.at && e.pane === h.pane && (e.system === 'finished' || e.helperCompletionId));
        const ended = done ? done.at : null;
        const blips = ended ? rows.filter((e) => e.at > ended + 60_000 && (String(e.text || '').includes(h.pane) || (isTick(e) && rows.some((w) => Math.abs(w.at - e.at) < 2_000 && String(w.text || '').includes(h.pane))))).map((e) => e.at - ended) : [];
        const reqs = [...new Set([...reqsOf(h), ...(assigned.get(h.pane) || [])])];
        return { pane: h.pane, after: clamp(h.at - start, 0, 20 * 60_000), runs: ended ? clamp(ended - h.at, 30_000, 6 * 3_600_000) : null, blips: [...new Set(blips.map((b) => Math.round(b / 1000) * 1000))],
          reqs, old: reqs.length > 0 && reqs.every((id) => (captured.get(id) ?? Infinity) < start - 12 * 3_600_000) };
      });
  }
  for (const e of events) delete e.start;
  return { wakes, provider: settings.provider || null, active: settings.active || settings.provider || null, fallback: settings.fallback ?? null, record: fs.existsSync(path.join(folder, 'record', 'record.sqlite')), events };
}

/** Every bot, plus the bridge restarts (one per promoted release) in the same window. */
export async function realTrace({ botsDir, releasesDir, ledgerFile = null, days = 28, readState, says = null }) {
  const since = Date.now() - days * 864e5, bots = [];
  const restarts = (() => { try { return fs.readdirSync(releasesDir).filter((n) => n.startsWith('unify-')).map((n) => fs.statSync(path.join(releasesDir, n)).mtimeMs).filter((t) => t >= since).sort((a, b) => a - b); } catch { return []; } })();
  // When each of his requests was captured (ids and times only), from the requirements ledger.
  const captured = new Map(), assigned = new Map(), findings = new Set();
  try { for (const l of fs.readFileSync(ledgerFile, 'utf8').split('\n')) { if (!l) continue; let r; try { r = JSON.parse(l); } catch { continue; } if (r.e === 'capture' && r.id && !captured.has(r.id)) captured.set(r.id, Number(r.at)); if (r.e === 'assign' && r.id && r.pane) assigned.set(r.pane, [...(assigned.get(r.pane) || []), r.id]); if (r.e === 'status' && r.id && r.evidence) findings.add(r.id); } } catch { /* no ledger */ }
  const plans = (() => { try { return JSON.parse(fs.readFileSync(path.join(botsDir, 'provider-state.json'), 'utf8')).bots || {}; } catch { return {}; } })();
  for (const id of fs.readdirSync(botsDir).filter((x) => /^[0-9a-f]{12}$/.test(x)).sort()) {
    let settings; try { settings = { ...readState(path.join(botsDir, id)), ...(plans[id] || {}) }; } catch { continue; }
    bots.push({ id, ...botTrace(path.join(botsDir, id), settings, since, restarts, captured, assigned, says) });
  }
  return { since, days, restarts, bots, findings: [...findings] };
}

// The shape of Noam's real traffic, read-only, for the real-use rehearsal (scripts/real-use-rehearsal.mjs).
// Only times, kinds and counts leave his records: never his words. A message becomes { at, kind }, its turn { dur, question, fresh },
// a helper it started { after, runs, blips } and a bridge restart a time. Nothing here writes anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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

/** One bot's traffic since `since`, as shapes. `settings` is its saved state (provider, active, fallback). */
export function botTrace(folder, settings, since, restarts = []) {
  const rows = chatRows(folder).filter((r) => Number(r.at) > 0).sort((a, b) => a.at - b.at);
  const fresh = (() => { try { return fs.readFileSync(path.join(folder, 'fresh-start.log'), 'utf8').split('\n').map((l) => Date.parse(l.split(' ')[0])).filter(Number.isFinite); } catch { return []; } })();
  const replies = rows.filter((r) => r.role === 'bot' && !r.side);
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
      const helpers = !reply ? [] : rows.filter((h) => h.role === 'handoff' && h.pane && h.at >= start && h.at <= reply.at).map((h) => {
        const done = rows.find((e) => e.at > h.at && e.pane === h.pane && (e.system === 'finished' || e.helperCompletionId));
        const ended = done ? done.at : null;
        const blips = ended ? rows.filter((e) => e.at > ended + 60_000 && (String(e.text || '').includes(h.pane) || (isTick(e) && rows.some((w) => Math.abs(w.at - e.at) < 2_000 && String(w.text || '').includes(h.pane))))).map((e) => e.at - ended) : [];
        return { after: clamp(h.at - start, 0, 20 * 60_000), runs: ended ? clamp(ended - h.at, 30_000, 6 * 3_600_000) : null, blips: [...new Set(blips.map((b) => Math.round(b / 1000) * 1000))] };
      });
      events.push({ at: r.at, kind: routine ? 'routine' : r.answerTo ? 'answer' : 'owner', turn, helpers });
    } else if (r.role === 'note' && /^Stopped/.test(String(r.text || ''))) events.push({ at: r.at, kind: 'stop' });
  }
  return { provider: settings.provider || null, active: settings.active || settings.provider || null, fallback: settings.fallback ?? null, record: fs.existsSync(path.join(folder, 'record', 'record.sqlite')), events };
}

/** Every bot, plus the bridge restarts (one per promoted release) in the same window. */
export async function realTrace({ botsDir, releasesDir, days = 28, readState }) {
  const since = Date.now() - days * 864e5, bots = [];
  const restarts = (() => { try { return fs.readdirSync(releasesDir).filter((n) => n.startsWith('unify-')).map((n) => fs.statSync(path.join(releasesDir, n)).mtimeMs).filter((t) => t >= since).sort((a, b) => a - b); } catch { return []; } })();
  const plans = (() => { try { return JSON.parse(fs.readFileSync(path.join(botsDir, 'provider-state.json'), 'utf8')).bots || {}; } catch { return {}; } })();
  for (const id of fs.readdirSync(botsDir).filter((x) => /^[0-9a-f]{12}$/.test(x)).sort()) {
    let settings; try { settings = { ...readState(path.join(botsDir, id)), ...(plans[id] || {}) }; } catch { continue; }
    bots.push({ id, ...botTrace(path.join(botsDir, id), settings, since, restarts) });
  }
  return { since, days, restarts, bots };
}

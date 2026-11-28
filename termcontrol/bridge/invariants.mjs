import { stateOf } from './orchestrate.mjs';
import { followActive } from './follows.mjs';
import { replyProblem } from './reply-contract.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const M = 60_000;
/**
 * The system tells Noam when it breaks (structural plan step 0a, S2.18). Runs on a plain timer OUTSIDE the automatic-actions barrier,
 * so a pause can never silence it; read-only, one notice per violation, reset when the violation clears.
 */
export function invariantSweep({ bots, panes = [], automatic, now = Date.now(), startedAt = 0, state, notify }) {
  const fired = (state.fired ||= new Set());
  // E-27 (R-36387): the first sweep after a start only learns what is already true; a fact that held before the start is never news.
  const baseline = Boolean(startedAt) && !state.swept;
  state.swept = true;
  const raise = (key, note) => { if (fired.has(key)) return; fired.add(key); if (baseline) return; try { notify({ force: true, ...note }); } catch { /* an alert never blocks the sweep */ } };
  const known = (key) => { if (baseline) fired.add(key); };   // true now, but its own clock has not run out: still not news later
  const clear = (key) => fired.delete(key);

  // 1. Automatic actions paused: every finished row, wake, progress tick and reminder stops with it (found 2 Nov: 17 hours, silent).
  if (automatic?.paused) {
    known('paused');
    state.pausedSince ??= now;
    if (now - state.pausedSince >= 2 * M) raise('paused', { title: 'TermControl: automatic actions are paused', body: `Nothing updates you while this lasts. Cause: ${automatic.status?.().reason || 'unknown'}.`, url: '/' });
  } else { state.pausedSince = null; clear('paused'); }

  // The bridge and the outside watcher watch each other (scripts/health-watcher.mjs): this side writes its heartbeat and notices a silent watcher.
  if (state.heartbeatDir !== null) {
    const hdir = state.heartbeatDir || path.join(os.homedir(), '.config', 'termcontrol', 'health');
    try {
      fs.mkdirSync(hdir, { recursive: true }); fs.writeFileSync(path.join(hdir, 'bridge-heartbeat.json'), JSON.stringify({ at: now,
        helperLinks: { version: 1, observedAt: now, paused: automatic?.paused, draining: automatic?.draining } }));
      const w = JSON.parse(fs.readFileSync(path.join(hdir, 'watcher-heartbeat.json'), 'utf8'));
      if (now - Number(w.at) > 5 * M) raise('watcher-silent', { title: 'TermControl: the outside health watcher stopped', body: 'Nothing is checking the bridge from outside any more.', url: '/' }); else clear('watcher-silent');
    } catch { /* no watcher heartbeat yet: the timer is not installed */ }
  }
  const idle = (state.idleSince ||= {});
  for (const summary of bots.list?.() || []) {
    const b = bots.read?.(summary.id) || summary;
    const msgs = bots.messages?.(b.id) || [];
    const url = `/#bot:${b.id}`;
    // 2. An agent the bot follows is idle with no finish row since it started: Noam was told nothing.
    for (const h of bots.helpers?.(b.id) || []) {
      if (!h?.paneId || !followActive(h, { bots, id: b.id, now }) || !h.followed) continue;
      const key = `finished:${b.id}:${h.paneId}`;
      const pane = panes.find((p) => p.id === h.paneId);
      const rowSince = msgs.some((m) => m.pane === h.paneId && m.system && Number(m.at) > Number(h.at));
      if (pane && stateOf(pane) === 'idle' && !rowSince) {
        known(key);
        idle[key] ??= now;
        if (now - idle[key] >= 3 * M) raise(key, { title: `${b.name}: an agent finished and you were not told`, body: 'Its finish has not reached your chat.', url });
      } else { delete idle[key]; clear(key); }
    }
    // 3. (Removed, E-27.) An idle order is not news: the order watchdog in bot-events.mjs wakes the bot, tells him once (stored), and
    //    ends the order. This in-memory duplicate re-sent a weeks-old order after every restart.
    // 4. A reply that promises a check time (a promise with no timer behind it).
    const last = [...msgs].reverse().find((m) => m.role === 'bot');
    // 5. A control tag the parsers missed would show raw in his chat; nothing used to say so (2,407 real replies checked 2 Nov: none had leaked).
    if (last && now - Number(last.at) < 10 * M && /\[(?:done-when|\/done-when|order-done|met:\s*\d|done:\s*R-|question|\/question|access)\b/i.test(String(last.text || ''))) raise(`tag:${b.id}:${last.id || last.at}`, { title: `${b.name}: a control tag leaked into a reply`, body: 'An unparsed control tag is showing in the chat.', url });
    if (last && now - Number(last.at) < 10 * M && replyProblem('', String(last.text || ''))?.kind === 'promise') raise(`promise:${b.id}:${last.id || last.at}`, { title: `${b.name}: a reply promised a check time`, body: String(last.text || '').slice(0, 160), url });
  }
}

/** The bridge's invariant timer (moved whole out of server.mjs): a plain timer that keeps running while automatic actions are
 * paused. Its own start time is the baseline (E-27): what was already true when it started is never news. */
export function startInvariantSweep({ bots, currentPanes, automatic, every = 60_000 }) {
  const state = {}, startedAt = Date.now();
  const timer = setInterval(async () => {
    try { invariantSweep({ bots, panes: (await currentPanes()).panes, automatic, now: Date.now(), startedAt, state, notify: (note) => bots.notify?.(note) }); }
    catch (error) { console.error('[invariants]', error.message); }
  }, every);
  timer.unref?.();
  return timer;
}

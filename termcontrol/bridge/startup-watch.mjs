/**
 * Startup watch (S2.106). Noam 12 Nov 2026 (R-27298): "we need to make sure it never gets stuck for any
 * reason relaiably." That day 13 of 15 agent terminals had sat on a startup screen for up to two days.
 *
 * A terminal whose agent never began has no status of its own: no hook has run and no conversation
 * exists. What it waits on is only on its screen, and until now only the start command and the bot
 * helper watch ever looked there. A terminal started any other way (a service, the app, a bare
 * spawn) was looked at by nobody.
 *
 * Every agent terminal that has not begun is watched here:
 *  - a startup question the rules already allow answering (delivery.mjs trustDecision) is answered;
 *  - any other numbered startup menu becomes a real card for Noam (asks.mjs pendingAsk);
 *  - a terminal still not begun after two minutes is written down once, with what its screen shows,
 *    so the cause can be read later instead of being lost when the terminal is closed.
 */
import { trustDecision } from './delivery.mjs';
import { screenPromptAsk, screenTail } from './asks.mjs';

const AGENTS = ['codex', 'claude'];

/** An agent terminal that is running but whose agent has not begun: no conversation of its own yet. */
export function notBegun(pane) {
  return Boolean(pane) && AGENTS.includes(pane.provider) && !pane.sessionId && pane.sleeping !== true
    && pane.alive === true && pane.turn !== 'working' && pane.producing !== true;
}

export function createStartupWatch({ currentPanes, readScreen, answer, decide = trustDecision, record = () => {}, now = Date.now, stallMs = 120_000 }) {
  const seen = new Map(); // pane id -> { since, answered, reported }
  let running = false;
  return async function watchStartups() {
    if (running) return [];
    running = true;
    const out = [];
    try {
      const { panes = [], daemon } = await currentPanes();
      if (daemon === false) return out; // the terminals cannot be read now; forget nothing
      const live = new Set();
      for (const pane of panes) {
        if (!notBegun(pane)) continue;
        live.add(pane.id);
        const row = seen.get(pane.id) || { since: now(), answered: 0, reported: false };
        seen.set(pane.id, row);
        let screen = '';
        try { screen = String(await readScreen(pane) || ''); } catch { continue; }
        if (!screen.trim()) continue;
        const base = { pane: pane.id, project: pane.project || null, provider: pane.provider };
        let decision = null;
        try { decision = decide(screen, { cwd: pane.cwd || null }); } catch { decision = null; }
        const menu = screenPromptAsk(pane, screen);
        // Only a numbered choice of the menu that is on screen now, and at most twice per terminal.
        if (typeof decision?.press === 'string' && menu?.options.some((o) => o.key === decision.press) && row.answered < 2) {
          row.answered += 1;
          let result;
          try { result = await answer(pane, menu, decision.press); } catch (error) { result = { error: String(error?.message || error) }; }
          const entry = { at: now(), ...base, action: 'answered', ok: !result?.error, choice: decision.press, note: decision.note || null, ...(result?.error ? { error: result.error } : {}) };
          record(entry); out.push(entry);
          continue;
        }
        if (!row.reported && now() - row.since >= stallMs) {
          row.reported = true;
          const entry = { at: now(), ...base, action: 'not-started', waitedMs: now() - row.since,
            waitingFor: decision?.error || menu ? 'noam' : 'unknown', reason: decision?.error || (menu ? menu.title : null), screen: screenTail(screen, 8) };
          record(entry); out.push(entry);
        }
      }
      for (const id of [...seen.keys()]) if (!live.has(id)) seen.delete(id);
    } finally { running = false; }
    return out;
  };
}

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
import { screenPromptAsk, screenTail, startupCard } from './asks.mjs';
import { markStartupStall, clearStartupStall } from './startup-stall.mjs';
import { refusalWords } from './agent-input.mjs';

const AGENTS = ['codex', 'claude'];
const cardOf = (ask) => ask ? { id: ask.id, title: ask.title, detail: ask.detail || null, options: ask.options.map((o) => ({ key: o.key, label: o.label })) } : null;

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
        // A screen that cannot be read or is blank is never answered, but still reaches its card at the stall mark (TF-231).
        try { screen = String(await readScreen(pane) || ''); } catch { screen = ''; }
        const base = { pane: pane.id, project: pane.project || null, provider: pane.provider };
        let decision = null;
        if (screen.trim()) { try { decision = decide(screen, { cwd: pane.cwd || null }); } catch { decision = null; } }
        const menu = screen.trim() ? screenPromptAsk(pane, screen) : null;
        // Only a numbered choice of the menu that is on screen now, and at most twice per terminal.
        // TF-231: an answer the input gate refused (nothing was typed) is not retried into the same refusal; any failed
        // answer becomes the card, with its reason.
        if (typeof decision?.press === 'string' && menu?.options.some((o) => o.key === decision.press) && row.answered < 2 && !row.notSent) {
          row.answered += 1;
          let result;
          try { result = await answer(pane, menu, decision.press); } catch (error) { result = { error: String(error?.message || error), reason: error?.reason || null }; }
          const entry = { at: now(), ...base, action: 'answered', ok: !result?.error, choice: decision.press, note: decision.note || null, ...(result?.error ? { error: result.error } : {}) };
          if (result?.error) {
            row.refused = refusalWords(result.reason) || result.error;
            row.notSent = result.notSent === true;
            markStartupStall(pane.id, { since: row.since, refused: row.refused });
            entry.card = cardOf(startupCard(pane, screen));
          }
          record(entry); out.push(entry);
          continue;
        }
        // D88: by the end of the stall window the terminal has its card (what it asks, its folder, Stop), whatever its screen.
        if (!row.reported && now() - row.since >= stallMs) {
          row.reported = true;
          markStartupStall(pane.id, { since: row.since, refused: row.refused || null });
          const entry = { at: now(), ...base, action: 'not-started', waitedMs: now() - row.since,
            waitingFor: decision?.error || menu ? 'noam' : 'unknown', reason: row.refused || decision?.error || (menu ? menu.title : null), screen: screenTail(screen, 8),
            card: cardOf(startupCard(pane, screen)) };
          record(entry); out.push(entry);
        }
      }
      for (const id of [...seen.keys()]) if (!live.has(id)) { seen.delete(id); clearStartupStall(id); }
    } finally { running = false; }
    return out;
  };
}

/**
 * The phone's tabs, the same on every screen (Noam, 11 Dec 2026: Watchpost is a tab beside bots and terminals, "למה זה לא כאן?").
 * Bots and terminals stay the list's own tabs; Watchpost and the new bots are pages of their own, opened by address.
 */
export const BOTS_PAGE = '/app/bots/';
export const WATCHPOST_PAGE = '/app/watchpost/index.html';
export const FACTORY_PAGE = '/app/factory/index.html';
export const tabIcons = {
  bots: '<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v4M5 8h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM2 14h2M20 14h2M9 13v2M15 13v2"/></svg>',
  terminals: '<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17l6-6-6-6M12 19h8"/></svg>',
  factory: '<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20V10l5 3v-3l5 3v-3l5 3V5h3v15zM7 17h2M12 17h2M17 17h1"/></svg>',
  watchpost: '<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};

/** The factory tab (Noam, 12 Dec 2026: the factory gets a tab of its own); its number is the decisions waiting for him. */
export function factoryTabHtml(summary, { ui }) {
  const n = summary?.pending || 0;
  return `<button type="button" data-factory-tab aria-label="${ui('Factory', 'מפעל')}${n ? ui(`, ${n} decisions waiting for you`, n === 1 ? ', החלטה אחת מחכה לך' : `, ${n} החלטות מחכות לך`) : ''}">${tabIcons.factory}<span class="tab-label">${ui('Factory', 'מפעל')}</span>${n ? `<span class="mobile-pending-count">${n > 99 ? '99+' : n}</span>` : ''}</button>`;
}

/** The Watchpost tab; empty where Watchpost is not set up on the computer. */
export function watchpostTabHtml(summary, { ui }) {
  if (!summary?.setUp) return '';
  const n = summary.pending;
  return `<button type="button" data-watchpost aria-label="Watchpost${n ? ui(`, ${n} decisions waiting for you`, `, ${n} החלטות מחכות לך`) : ''}">${tabIcons.watchpost}<span class="tab-label" dir="ltr">Watchpost</span>${n ? `<span class="mobile-pending-count">${n > 99 ? '99+' : n}</span>` : ''}</button>`;
}

let newBots = null, reading = null;
/** The new bots' own page, when the computer runs them: { waiting } or null. Never waits; onChange when it differs. */
export function newBotsNow(onChange = () => {}, fetchImpl = fetch) {
  const before = JSON.stringify(newBots);
  reading ||= (async () => {
    try {
      const response = await fetchImpl(`${BOTS_PAGE}api/agents`, { signal: AbortSignal.timeout(8000) });
      if (response.ok) { const { agents } = await response.json(); if (Array.isArray(agents)) newBots = { count: agents.length, waiting: agents.filter((a) => a.status?.kind === 'needs-you').length }; }
      else if (response.status === 404) newBots = null;
    } catch { /* keep the last answer */ }
  })().finally(() => { reading = null; if (JSON.stringify(newBots) !== before) onChange(); });
  return newBots;
}

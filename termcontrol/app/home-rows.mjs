import { factoryRowHtml, factorySummaryNow } from './factory-view.mjs';

/**
 * The two rows above the bots on the phone's list: the factory, and Watchpost (Noam, 10 Dec 2026, R-89445).
 * Watchpost opens /app/watchpost/index.html, the approved panel built from src/phone-watchpost. Its row is shown only
 * where Watchpost is set up on the computer, with the number of decisions waiting for him.
 */
export function watchpostRowHtml(summary, { ui, esc }) {
  if (!summary?.base) return '';
  const n = summary.pending;
  const line = n == null ? ui('Not answering right now', 'לא עונה כרגע') : n === 1 ? ui('1 decision waiting for you', 'החלטה אחת מחכה לך') : n ? ui(`${n} decisions waiting for you`, `${n} החלטות מחכות לך`) : ui('Nothing waiting', 'אין החלטות ממתינות');
  return `<button type="button" class="room-row watchpost-row" data-watchpost data-key="watchpost"><span class="room-icon" aria-hidden="true">✓</span><span class="room-copy"><span class="room-name"><bdi>Watchpost</bdi></span><span class="room-last" dir="auto">${esc(line)}</span></span>${n ? `<span class="attention-count">${n}</span>` : ''}</button>`;
}

let watchpost = null, refreshing = null;
async function readWatchpost(fetchImpl) {
  try {
    const response = await fetchImpl('/api/watchpost/request', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'GET', path: '/api/decisions?state=pending' }), signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return;
    const reply = await response.json();
    watchpost = { base: reply.base || '', pending: reply.status === 200 ? Number(JSON.parse(reply.body).pending) || 0 : null };
  } catch { /* keep the last answer */ }
}

/** Never waits: the kept counts at once, a refresh in the background, onChange when they differ. */
export function homeRowsNow(onChange = () => {}, fetchImpl = fetch) {
  const before = JSON.stringify(watchpost);
  refreshing ||= readWatchpost(fetchImpl).finally(() => { refreshing = null; if (JSON.stringify(watchpost) !== before) onChange(); });
  return { factory: factorySummaryNow(onChange, fetchImpl), watchpost };
}

export const homeRowsHtml = (rows, tools) => factoryRowHtml(rows.factory, tools) + watchpostRowHtml(rows.watchpost, tools);

export function wireHomeRows(container, { openFactory }) {
  container.querySelectorAll('[data-factory]').forEach((el) => { el.onclick = () => { history.pushState({ factory: true }, '', '#factory'); openFactory(); }; });
  container.querySelectorAll('[data-watchpost]').forEach((el) => { el.onclick = () => location.assign('/app/watchpost/index.html'); });
}

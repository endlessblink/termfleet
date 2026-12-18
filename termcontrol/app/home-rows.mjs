import { factorySummaryNow } from './factory-view.mjs';
import { FACTORY_PAGE } from './phone-nav.mjs';

/**
 * What sits above the bots: nothing, unless the factory has a decision for him (Noam, 11 Dec 2026: the factory "takes up
 * a lot of space in the interface and is not supposed to"). Watchpost is a tab now, see phone-nav.mjs.
 */

let watchpost = null, refreshing = null;
// Both counters belong to one list. Whichever finishes second must notify
// the current render, even if the first counter already replaced the view.
let currentListener = () => {};
const notify = () => currentListener();
async function readWatchpost(fetchImpl) {
  try {
    const response = await fetchImpl('/api/watchpost/summary', { signal: AbortSignal.timeout(10000) });
    if (response.ok) { const { setUp, pending } = await response.json(); watchpost = { setUp: setUp === true, pending: pending ?? null }; }
  } catch { /* keep the last answer */ }
}

/** Never waits: the kept counts at once, a refresh in the background, onChange when they differ. */
export function homeRowsNow(onChange = () => {}, fetchImpl = fetch) {
  currentListener = onChange;
  const before = JSON.stringify(watchpost);
  refreshing ||= readWatchpost(fetchImpl).finally(() => { refreshing = null; if (JSON.stringify(watchpost) !== before) notify(); });
  return { factory: factorySummaryNow(notify, fetchImpl), watchpost };
}

// The factory has its own tab now (Noam, 12 Dec 2026), so nothing of it sits in the bots list.
export const homeRowsHtml = () => '';

export function wireHomeRows(container, { openFactory }) {
  container.querySelectorAll('[data-factory]').forEach((el) => { el.onclick = () => { history.pushState({ factory: true }, '', '#factory'); openFactory(); }; });
  container.querySelectorAll('[data-factory-tab]').forEach((el) => { el.onclick = () => location.assign(FACTORY_PAGE); });
  container.querySelectorAll('[data-watchpost]').forEach((el) => { el.onclick = () => location.assign('/app/watchpost/index.html'); });
}

// Search is only over visible conversation text, not shell scrollback or tool records.
export const TERMINAL_SEARCH_MAX_PANES = 12;
export const TERMINAL_SEARCH_MAX_BYTES_PER_PANE = 256 * 1024;
export const TERMINAL_SEARCH_MAX_EVENTS = 80;
export const TERMINAL_SEARCH_MAX_RESULTS = 20;

const MAX_TEXT = 8192;
const EXCERPT_WIDTH = 240;
const fold = (text) => text.normalize('NFC').toLowerCase();

export function terminalSearchQuery(text) {
  return typeof text === 'string' ? fold(text.slice(0, 200)).trim() : '';
}

export function terminalMessageHits({ paneId, events, query }) {
  const hits = [];
  if (!query || typeof paneId !== 'string' || !paneId || !Array.isArray(events)) return hits;
  for (let i = events.length - 1, start = Math.max(0, events.length - TERMINAL_SEARCH_MAX_EVENTS);
       i >= start && hits.length < TERMINAL_SEARCH_MAX_RESULTS; i--) {
    const item = events[i];
    if ((item?.kind !== 'user' && item?.kind !== 'assistant') || typeof item.text !== 'string') continue;
    const text = item.text.slice(0, MAX_TEXT).normalize('NFC').replace(/\s+/gu, ' ').trim();
    const match = fold(text).indexOf(query);
    if (match < 0) continue;
    const offset = Math.max(0, match - 32);
    const snippet = (offset ? '…' : '') + text.slice(offset, offset + EXCERPT_WIDTH) +
      (offset + EXCERPT_WIDTH < text.length ? '…' : '');
    hits.push({ kind: 'terminal', paneId, role: item.kind, at: typeof item.at === 'string' ? item.at : null, snippet });
  }
  return hits;
}

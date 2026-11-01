// The right panel of a bot's chat, as designed in docs/design/chat-mockups-v2/1-thread.html (Noam's chosen direction, D105):
// REQUESTS grouped by topic with a live state per request, and the AGENTS working for this bot. Pure: rows in, HTML out.
// The rows come from projectWork() and activeTerminals() in work-dashboard.mjs, so the data and its checks are unchanged.
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SHOW_PER_TOPIC = 5;
const urgency = (tone, row) => ({ waiting: 0, working: 1, ready: 2 })[tone(row.status)] ?? 3;
const stateOf = (tone) => ({ waiting: 'wait', working: 'work', ready: 'ok' })[tone] || 'idle';

/** One request line: a state dot, the words, and one short state line (what it needs from Noam or what is happening). */
export function requestLine(row, tone) {
  const state = stateOf(tone(row.status));
  return `<li class="wp-req wp-${state}" data-work-kind="${esc(row.bucket)}"><span class="wp-dot" aria-hidden="true"></span><div><p dir="auto">${esc(row.title)}</p><span class="wp-state">${esc(row.status)}</span>${
    row.ownerAction ? `<a class="wp-open" href="${esc(row.ownerAction.link)}" target="_blank" rel="noopener noreferrer">פתיחת התוצאה</a>` : ''
  }</div></li>`;
}

/** Requests grouped by topic. Open work and owner steps show directly; finished and context items fold into one line each. */
export function requestsHtml(rows, tone) {
  const shown = rows.filter((r) => r.bucket === 'owner' || r.bucket === 'open' || r.bucket === 'machine');
  const folded = rows.filter((r) => r.bucket === 'context' || r.bucket === 'history');
  const groups = new Map();
  for (const row of shown) { if (!groups.has(row.category)) groups.set(row.category, []); groups.get(row.category).push(row); }
  const topics = [...groups].map(([name, items]) => {
    const ordered = [...items].sort((a, b) => urgency(tone, a) - urgency(tone, b));
    const more = ordered.slice(SHOW_PER_TOPIC);
    return `<div class="wp-topic"><p class="wp-topic-name"><span dir="auto">${esc(name)}</span><span>${items.length}</span></p><ul>${ordered.slice(0, SHOW_PER_TOPIC).map((r) => requestLine(r, tone)).join('')}</ul>${more.length ? `<details class="wp-more"><summary>עוד ${more.length}</summary><ul>${more.map((r) => requestLine(r, tone)).join('')}</ul></details>` : ''}</div>`;
  }).join('');
  const done = folded.length ? `<details class="wp-done"><summary>הושלם ומידע · ${folded.length}</summary><ul>${folded.map((r) => requestLine(r, tone)).join('')}</ul></details>` : '';
  return topics || done ? topics + done : '<p class="work-empty">אין בקשות פתוחות כרגע.</p>';
}

/** Agents (terminals) working for this bot: name, what it last did, and a way to open it. */
export function agentsHtml(rows, tone) {
  if (!rows.length) return '<p class="work-empty">אין סוכנים שעובדים כרגע.</p>';
  return rows.map((r) => {
    const state = stateOf(tone(r.status));
    return `<div class="wp-agent wp-${state}"><div class="wp-agent-top"><span class="wp-dot" aria-hidden="true"></span><b dir="auto">${esc(r.name || r.title)}</b><span class="wp-state">${esc(r.status)}</span></div><p class="wp-meta" dir="auto">${esc(r.update)}</p><div class="wp-actions"><a href="#${encodeURIComponent(r.id)}">פתיחת הטרמינל</a></div></div>`;
  }).join('');
}

export const panelCss = `
#work-dashboard .wp-topic{margin:0 0 16px}
#work-dashboard .wp-topic-name{display:flex;justify-content:space-between;font-size:13px;color:var(--dim);margin:0 4px 6px}
#work-dashboard .wp-topic ul,#work-dashboard .wp-done ul{list-style:none;margin:0;padding:0}
#work-dashboard .wp-req{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:var(--surface);margin:0 0 6px}
#work-dashboard .wp-req p{margin:0;font-size:14px;line-height:1.5}
#work-dashboard .wp-state{display:block;font-size:12px;color:var(--dim)}
#work-dashboard .wp-dot{width:8px;height:8px;border-radius:50%;margin-top:7px;flex:none;background:var(--idle)}
#work-dashboard .wp-work .wp-dot{background:var(--working)}
#work-dashboard .wp-ok .wp-dot{background:#7fb89a}
#work-dashboard .wp-wait{background:#2b2017}
#work-dashboard .wp-wait .wp-dot{background:var(--waiting)}
#work-dashboard .wp-open{font-size:12.5px}
#work-dashboard .wp-more ul{list-style:none;margin:0;padding:0}
#work-dashboard .wp-more summary,#work-dashboard .wp-done summary{font-size:13px;color:var(--dim);padding:8px 4px;cursor:pointer}
#work-dashboard .wp-agent{border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin:0 0 8px;background:var(--surface)}
#work-dashboard .wp-agent-top{display:flex;gap:8px;align-items:center}
#work-dashboard .wp-agent-top .wp-dot{margin-top:0}
#work-dashboard .wp-agent b{font-weight:500;font-size:14px}
#work-dashboard .wp-agent .wp-state{margin-inline-start:auto}
#work-dashboard .wp-meta{margin:6px 0 0;font-size:12.5px;color:var(--dim)}
#work-dashboard .wp-actions{display:flex;gap:8px;margin-top:10px}
#work-dashboard .wp-actions a{padding:4px 12px;border-radius:999px;background:var(--bg);font-size:12.5px;text-decoration:none;color:var(--text)}
@media (prefers-reduced-motion:no-preference){#work-dashboard .wp-work .wp-dot{animation:wp-pulse 2.2s ease-in-out infinite}@keyframes wp-pulse{50%{opacity:.45}}}
`;

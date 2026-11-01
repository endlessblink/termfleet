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
  return `<li class="wp-req wp-${state}" data-work-kind="${esc(row.bucket)}" data-ids="${esc((row.details || []).map((d) => d.id).filter(Boolean).join(','))}"><span class="wp-dot" aria-hidden="true"></span><div><p dir="auto">${esc(row.title)}</p><span class="wp-state">${esc(row.status)}</span>${
    row.ownerAction ? `<a class="wp-open" href="${esc(row.ownerAction.link)}" target="_blank" rel="noopener noreferrer">פתיחת התוצאה</a>` : ''
  }<div class="wp-acts"><button type="button" data-wp-ask>בקשו מהבוט לטפל</button><button type="button" data-wp-clear>ניקוי</button></div></div></li>`;
}

/** Three lanes as in the chosen design (D105, 1c): NEEDS YOU, IN PROGRESS, DONE TODAY. Within a lane the most recent order of the data is kept. */
export function requestsHtml(rows, tone) {
  const live = rows.filter((r) => r.bucket === 'owner' || r.bucket === 'open' || r.bucket === 'machine');
  const closed = rows.filter((r) => r.bucket === 'context' || r.bucket === 'history');
  const need = live.filter((r) => tone(r.status) === 'waiting' || r.bucket === 'owner');
  const going = live.filter((r) => !need.includes(r));
  const lane = (cls, title, items) => items.length ? `<div class="wp-lane ${cls}"><p class="wp-lane-title"><span>${title}</span><span>${items.length}</span></p><ul>${items.slice(0, SHOW_PER_TOPIC).map((r) => requestLine(r, tone)).join('')}</ul>${items.length > SHOW_PER_TOPIC ? `<details class="wp-more"><summary>עוד ${items.length - SHOW_PER_TOPIC}</summary><ul>${items.slice(SHOW_PER_TOPIC).map((r) => requestLine(r, tone)).join('')}</ul></details>` : ''}</div>` : '';
  const html = lane('need', 'נדרש ממך', need) + lane('going', 'בעבודה', going) + lane('done', 'הושלם', closed);
  return html || '<p class="work-empty">אין בקשות פתוחות כרגע.</p>';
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
#work-dashboard .wp-lane{margin:0 0 18px}
#work-dashboard .wp-lane-title{display:flex;justify-content:space-between;font-size:12.5px;color:var(--dim);margin:0 4px 6px}
#work-dashboard .wp-lane.need .wp-lane-title{color:#f0c490}
#work-dashboard .wp-lane ul{list-style:none;margin:0;padding:0}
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
#work-dashboard .wp-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
#work-dashboard .wp-req>div{min-width:0;flex:1}
#work-dashboard .wp-req p{overflow-wrap:anywhere}
#work-dashboard .wp-acts button{min-height:30px;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--muted);font:inherit;font-size:12.5px;cursor:pointer;white-space:normal}
#work-dashboard .wp-acts button:hover{color:var(--text);background:var(--surface-2)}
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

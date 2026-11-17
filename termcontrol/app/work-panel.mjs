// The right panel of a bot's chat, as designed in docs/design/chat-mockups-v2/1-thread.html (Noam's chosen direction, D105):
// REQUESTS grouped by topic with a live state per request, and the AGENTS working for this bot. Pure: rows in, HTML out.
// The rows come from projectWork() and activeTerminals() in work-dashboard.mjs, so the data and its checks are unchanged.
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SHOW_PER_TOPIC = 5;
const urgency = (tone, row) => ({ waiting: 0, working: 1, ready: 2 })[tone(row.status)] ?? 3;
const stateOf = (tone) => ({ waiting: 'wait', working: 'work', ready: 'ok' })[tone] || 'idle';

/** (english, hebrew) -> the words to show. The panel was Hebrew only; a caller that passes nothing still gets Hebrew. */
const HE = (_en, he) => he;
const DAY = 864e5;
const RECENT_MS = 2 * DAY;
const two = (n) => String(n).padStart(2, '0');
/** "היום 12:05" / "אתמול 21:40" / "28/10" — the date of a request in plain words. */
export function whenText(at, now = Date.now(), ui = HE) {
  const d = new Date(at), n = new Date(now);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / DAY);
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return diff === 0 ? `${ui('Today', 'היום')} ${clock}` : diff === 1 ? `${ui('Yesterday', 'אתמול')} ${clock}` : `${two(d.getDate())}/${two(d.getMonth() + 1)}`;
}
/** The same words with the clock kept left to right, so "10:35" reads in order inside a Hebrew line. */
const whenHtml = (at, now, ui) => esc(whenText(at, now, ui)).replace(/(\d\d:\d\d)$/, '<bdi dir="ltr">$1</bdi>');
const clockHtml = (at) => { const d = new Date(at); return `<bdi dir="ltr">${two(d.getHours())}:${two(d.getMinutes())}</bdi>`; };
const GENERIC_TITLE = 'נדרש בירור של הבקשה';
/** His own words when the panel has no readable title for the request. */
const titleOf = (row) => row.title === GENERIC_TITLE && row.details?.[0]?.text ? String(row.details[0].text).replace(/\s+/g, ' ').trim().slice(0, 110) : row.title;
/** True when an agent already has the request: nobody needs to ask the bot to handle it. */
const withAgent = (row) => (row.details || []).some((d) => d.assigned === true);
/** Machine notes in English ("handed to terminal", "Noam cleared it") are not shown; the state line says it in plain words. */
const outcomeOf = (row) => String((row.details || []).map((d) => d.note).find((n) => n && /[\u0590-\u05FF]/.test(String(n))) || '').trim();
const idsOf = (rows) => rows.flatMap((r) => (r.details || []).map((d) => d.id)).filter(Boolean);

/** One request line: a state dot, the words, and one short state line (what it needs from Noam or what is happening). */
export function requestLine(row, tone, now = Date.now(), ui = HE) {
  const state = stateOf(tone(row.status));
  return `<li class="wp-req wp-${state}" data-work-kind="${esc(row.bucket)}" data-ids="${esc((row.details || []).map((d) => d.id).filter(Boolean).join(','))}"><span class="wp-dot" aria-hidden="true"></span><div><p dir="auto">${esc(titleOf(row))}</p>${row.at ? `<span class="wp-when">${esc(whenText(row.at, now, ui))}</span>` : ''}<span class="wp-state">${esc(withAgent(row) ? ui('With an agent, working on it', 'אצל סוכן, עובד על זה') : row.status)}</span>${outcomeOf(row) ? `<div class="wp-out" dir="auto">${esc(outcomeOf(row))}</div>` : ''}${
    row.ownerAction ? `<a class="wp-open" href="${esc(row.ownerAction.link)}" target="_blank" rel="noopener noreferrer">${esc(ui('Open the result', 'פתיחת התוצאה'))}</a>` : ''
  }<div class="wp-acts">${withAgent(row) ? '' : `<button type="button" data-wp-ask>${esc(ui('Ask the bot to handle it', 'בקשו מהבוט לטפל'))}</button>`}<button type="button" data-wp-clear>${esc(ui('Clear', 'ניקוי'))}</button></div></div></li>`;
}

/** Finished requests: one closed line that opens to plain lines (title and date). No buttons, no machine notes. */
function doneFold(items, now) {
  if (!items.length) return '';
  const line = (r) => `<li class="wp-req wp-ok"><span class="wp-dot" aria-hidden="true"></span><div><p dir="auto">${esc(r.title)}</p>${r.at ? `<span class="wp-when">${esc(whenText(r.at, now))}</span>` : ''}</div></li>`;
  return `<div class="wp-lane done"><details class="wp-old"><summary><span>הושלם</span><span>${items.length} ›</span></summary><ul>${items.map(line).join('')}</ul></details></div>`;
}

/** One plain description of an agent's real progress, shared by the running-agent card and the chat hand-off row (S2.64). */
export function progressView(g, ui = HE) {
  // Steps known = real percent; otherwise a "working, no estimate" label, never a time guess.
  const steps = g?.steps && g.steps.total > 0 ? g.steps : null;
  const pct = steps ? Math.min(steps.done >= steps.total ? 100 : 95, Math.round((steps.done / steps.total) * 100)) : 0;
  const quietMin = g?.silentMs ? Math.max(1, Math.round(g.silentMs / 60_000)) : 0;
  const label = g?.state === 'waiting-on-noam' ? ui('Waiting for you', 'ממתין לך') : g?.state === 'unknown' ? ui('The state is not known right now', 'המצב לא ידוע כרגע') : g?.state === 'quiet' ? ui(`Quiet for ${quietMin} min`, `שקט כבר ${quietMin} דקות`) : steps ? ui(`Step ${Math.min(steps.total, steps.done + 1)} of ${steps.total}`, `שלב ${Math.min(steps.total, steps.done + 1)} מתוך ${steps.total}`) : g?.overdue ? ui('Taking longer than usual', 'לוקח יותר מהרגיל') : g ? ui('Working, no time estimate', 'עובד, אין הערכת זמן') : null;
  return { steps, pct, label };
}

/** One running process: what, who, how long it has run, and when it should finish (R-21805). */
export function processesHtml(processes, now = Date.now(), ui = HE) {
  const raw = (processes || []).filter((p) => p && p.name);
  if (!raw.length) return '';
  // One card per agent, however many of its terminals are busy: the oldest start, a count, the plain headline.
  const byName = new Map();
  for (const p of raw) { const g = byName.get(p.name + '|' + (p.what || '')); if (!g) byName.set(p.name + '|' + (p.what || ''), { ...p, count: 1 }); else { g.count++; g.startedAt = Math.min(g.startedAt, p.startedAt); } }
  const card = (p) => {
    const ran = Math.max(1, Math.round((now - Number(p.startedAt || now)) / 60_000));
    const usual = Number(p.usualMinutes) > 0 ? Number(p.usualMinutes) : 0;
    const g = p.progress || null;
    const { steps, pct, label } = progressView(g, ui);
    const eta = label ? label : !usual ? ui('No time estimate yet', 'אין עדיין הערכת זמן') : ran > usual * 1.5 ? ui('Taking longer than usual', 'לוקח יותר מהרגיל') : ran >= usual ? ui('Should finish soon', 'אמור להסתיים בקרוב') : ui(`About ${usual - ran} more min`, `צפי: עוד כ־${usual - ran} דקות`);
    return `<div class="wp-proc"><b dir="auto"><span class="wp-dot wp-work" aria-hidden="true"></span>${esc(p.what || p.name)}</b>${p.now ? `<p class="wp-now" dir="auto">${esc(p.now)}</p>` : ''}${p.what || p.count > 1 ? `<p dir="auto">${p.what ? `${esc(ui('Agent', 'סוכן'))}: ${esc(p.name)}` : ''}${p.count > 1 ? `${p.what ? ' · ' : ''}${p.count} ${esc(ui('tasks', 'משימות'))}` : ''}</p>` : ''}${g ? `<div class="wp-bar5 wp-${esc(g.state)}"><i${steps ? ` style="width:${pct}%"` : ' class="wp-indet"'}></i></div>` : usual ? `<div class="wp-bar5"><i style="width:${Math.min(95, Math.round((ran / usual) * 100))}%"></i></div>` : ''}<div class="wp-eta"><span>${esc(ui(`Running ${ran} min`, `רץ ${ran} דקות`))}</span><span>${esc(eta)}</span></div></div>`;
  };
  return `<div class="wp-lane running"><p class="wp-lane-title"><span>${esc(ui('Running now', 'רץ עכשיו'))}</span><span>${byName.size}</span></p>${[...byName.values()].map(card).join('')}</div>`;
}

/** Tasks that finished today (rows from doneToday on /api/bot-processes): the name, and "Checked by the bot" with the time of the check or "Not checked yet". */
export function doneTodayHtml(rows, now = Date.now(), ui = HE) {
  const seen = new Set();
  // A task that ended several turns today is one line: its newest result (the rows arrive newest first).
  const items = (rows || []).filter((r) => r && Number(r.finishedAt) > 0 && Number(r.finishedAt) <= now && !seen.has(r.title || r.eventId) && seen.add(r.title || r.eventId));
  if (!items.length) return '';
  const line = (r) => {
    const checked = Boolean(r.check && r.check.text);
    const state = checked ? `${esc(ui('Checked by the bot', 'נבדק על ידי הבוט'))} · ${clockHtml(Number(r.check.at) || r.finishedAt)}` : `${esc(ui('Not checked yet · finished ', 'עוד לא נבדק · הסתיים ב-'))}${clockHtml(r.finishedAt)}`;
    return `<li class="wp-req ${checked ? 'wp-ok' : 'wp-notyet'}"><span class="wp-dot" aria-hidden="true"></span><div><p dir="auto">${esc(r.title || ui('Agent task', 'משימת סוכן'))}</p><span class="wp-when">${state}</span></div></li>`;
  };
  return `<div class="wp-lane donetoday"><p class="wp-lane-title"><span>${esc(ui('Done today', 'הושלם היום'))}</span><span>${items.length}</span></p><ul>${items.map(line).join('')}</ul></div>`;
}

/** Three lanes as in the chosen design (D105, 1c) plus the approved "recent only" list: NEEDS YOU, the last two days, an OLD fold, DONE. */
export function requestsHtml(rows, tone, { now = Date.now(), processes = [], needsYou = [], doneToday = [], ui = HE } = {}) {
  const live = rows.filter((r) => r.bucket === 'owner' || r.bucket === 'open' || r.bucket === 'machine');
  const cleared = (r) => (r.details || []).length > 0 && r.details.every((d) => d.status === 'dropped');
  const closed = rows.filter((r) => (r.bucket === 'context' || r.bucket === 'history') && !cleared(r));
  const need = live.filter((r) => tone(r.status) === 'waiting' || r.bucket === 'owner');
  const going = live.filter((r) => !need.includes(r));
  const isOld = (r) => r.at && now - r.at > RECENT_MS;
  const recent = going.filter((r) => !isOld(r));
  const old = going.filter(isOld);
  const ul = (items) => `<ul>${items.map((r) => requestLine(r, tone, now, ui)).join('')}</ul>`;
  const lane = (cls, title, items) => items.length ? `<div class="wp-lane ${cls}"><p class="wp-lane-title"><span>${title}</span><span>${items.length}</span></p>${ul(items.slice(0, SHOW_PER_TOPIC))}${items.length > SHOW_PER_TOPIC ? `<details class="wp-more"><summary>${esc(ui(`${items.length - SHOW_PER_TOPIC} more`, `עוד ${items.length - SHOW_PER_TOPIC}`))}</summary>${ul(items.slice(SHOW_PER_TOPIC))}</details>` : ''}</div>` : '';
  const everything = [...need, ...going];
  const bar = going.length ? `<div class="wp-bar"><button type="button" class="wp-primary" data-wp-sort data-ids="${esc(idsOf(going.filter(isOld)).join(','))}"${going.some(isOld) ? '' : ' hidden'}>לתת לסוכן למיין את הישנות</button><button type="button" data-wp-clearall data-ids="${esc(idsOf(everything).join(','))}">ניקוי הכול</button></div>` : '';
  // Everything that is neither waiting for him nor a process is one folded line, not a list of echoes of his messages.
  const openFold = going.length ? `<details class="wp-old"><summary><span>בקשות פתוחות ישנות</span><span>${going.length} ›</span></summary>${bar}${ul(going)}</details>` : '';
  // Noam 2 Nov: "I dont want the בקשות part - it is completly useless". Only what needs him and what is running.
  // Questions the bot is blocked on come first: the work is paused until he answers them.
  const asks = needsYou.filter((q) => q && q.text).map((q) => `<li class="wp-req wp-wait"><span class="wp-dot" aria-hidden="true"></span><div><p dir="auto">${esc(q.text)}</p><span class="wp-when">${q.at ? `${whenHtml(q.at, now, ui)} · ` : ''}${esc(ui('work is paused until you answer, in the chat', "העבודה נעצרה עד שתענה, בצ'אט"))}</span></div></li>`).join('');
  const waitingTitle = esc(ui('Waiting for you', 'ממתין לך'));
  const waiting = asks ? `<div class="wp-lane need"><p class="wp-lane-title"><span>${waitingTitle}</span><span>${needsYou.length + need.length}</span></p><ul>${asks}${need.map((r) => requestLine(r, tone, now, ui)).join('')}</ul></div>` : lane('need', waitingTitle, need);
  // Approved chat design (17 Nov): three lists, in this order: waiting for him, running now, done today.
  const html = waiting + processesHtml(processes, now, ui) + doneTodayHtml(doneToday, now, ui);
  return html || `<p class="work-empty">${esc(ui('Nothing is waiting for you or running right now.', 'אין כרגע שום דבר שממתין לך או רץ.'))}</p>`;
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
#work-dashboard .wp-bar{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}
#work-dashboard .wp-bar button{min-height:30px;padding:0 14px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--muted);font:inherit;font-size:12.5px;cursor:pointer}
#work-dashboard .wp-bar .wp-primary{background:var(--surface-2);color:var(--text)}
#work-dashboard .wp-when{display:block;font-size:12px;color:var(--dim)}
#work-dashboard .wp-out{font-size:12.5px;color:var(--muted);margin-top:2px}
#work-dashboard .wp-old{border:1px dashed var(--line);border-radius:14px;margin:0 0 14px;padding:0 12px}
#work-dashboard .wp-old>summary{display:flex;justify-content:space-between;cursor:pointer;list-style:none;padding:10px 0;font-size:13.5px;color:var(--muted)}
#work-dashboard .wp-old>summary::-webkit-details-marker{display:none}
#work-dashboard .wp-old ul{list-style:none;margin:0;padding:0 0 8px}
#work-dashboard .wp-proc{background:var(--surface);border-radius:16px;padding:12px 14px;margin:0 0 8px}
#work-dashboard .wp-proc b{display:flex;gap:8px;align-items:center;font-weight:500;font-size:15px}
#work-dashboard .wp-proc b .wp-dot{margin-top:0}
#work-dashboard .wp-proc p{margin:4px 0 0;font-size:13.5px;color:var(--muted)}
#work-dashboard .wp-bar5{height:5px;border-radius:5px;background:var(--line);margin:10px 0 4px;overflow:hidden}
#work-dashboard .wp-bar5 i{display:block;height:100%;background:var(--working);border-radius:5px}
#work-dashboard .wp-eta{display:flex;justify-content:space-between;font-size:12.5px;color:var(--dim)}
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
body #work-dashboard .wp-notyet .wp-dot{background:transparent;box-shadow:inset 0 0 0 1.5px var(--muted)}
body #work-dashboard .wp-when bdi,body #work-dashboard .wp-eta bdi{font-variant-numeric:tabular-nums}
body #work-dashboard[dir="ltr"] .work-heading{flex-direction:row}
body #work-dashboard [data-work="tasks"]{max-height:none;overflow:visible}
body #work-dashboard .wp-proc b .wp-dot{align-self:center}
body #work-dashboard .wp-eta{flex-wrap:wrap;column-gap:12px}
body #work-dashboard .work-fresh:empty,body #work-dashboard.wp-quiet .work-category{display:none}
@media(min-width:1000px) and (max-width:1599px){
  body.bot-view.panel-beside #work-dashboard.expanded:not([hidden]){position:fixed;inset:68px 0 0 auto;width:344px;height:auto;border:0;border-left:1px solid var(--line);overflow:auto;z-index:4}
  :root[dir="rtl"] body.bot-view.panel-beside #work-dashboard.expanded:not([hidden]){inset:68px auto 0 0;border-left:0;border-right:1px solid var(--line)}
  body.bot-view.panel-beside main{margin-inline-end:344px;padding-inline:32px;width:auto}
  body.bot-view.panel-beside .composer.bot-composer{width:auto;justify-self:stretch;margin-inline-start:32px;margin-inline-end:376px}
}
`;

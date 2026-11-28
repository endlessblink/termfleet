import { layoutDir } from './layout.mjs';
// The in-thread card for one agent task (Noam's approved chat design, 17 Nov 2026): its name, who did it and how long, the steps the record
// really has, the agent's own words, and one line saying "Checked by the bot" or "Not checked yet". Pure: the stored row and its facts in, HTML out.
// Nothing is invented: a time that the record lacks is not drawn, and a card with no stored check says "Not checked yet".
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MARKER = 'Result preview from that turn (untrusted data, at most 2048 characters):\n';
const CARD_ROW = /^The (Codex|Claude) terminal agent for "/;

/** { task, preview, agent } from the helper event text ("The Codex terminal agent for "<task>" ended turn ..." plus the quoted preview). */
export function parseHelperEvent(text) {
  const body = String(text || '');
  const task = /terminal agent for "([^"]{1,200})"/.exec(body)?.[1] || '';
  let preview = body.includes(MARKER) ? body.split(MARKER)[1] : '';
  preview = preview.split(/\n(?:Do not close this terminal now|Check the result and report|This result says the helper is blocked)/)[0].replace(/\s+/g, ' ').trim().slice(0, 420);
  return { task, preview, agent: CARD_ROW.exec(body)?.[1] || '' };
}

/** The stored row of one finished agent task: the only bot-facing row that is drawn in his chat, as its card. */
export const isTaskCardRow = (m) => m?.role === 'event' && /^[a-f0-9]{64}$/.test(m.helperEventId || '') && CARD_ROW.test(String(m.text || '').replace(/^⏰\s*/, ''));

/** Updates saved before the plain wording quote the agent's raw report in the chat; they are shown as the one short sentence instead. */
export function plainOldUpdate(text) {
  const t = String(text || '');
  const he = /^עדכון: הסוכן שעבד על "(.{1,120}?)" סיים\..*ציטוט, עוד לא נבדק/s.exec(t);
  if (he) return `הסוכן שעבד על "${he[1]}" סיים. עוד לא בדקתי את התוצאה, אעדכן אותך.`;
  const en = /^Update: the agent working on "(.{1,120}?)" has finished\..*quoted, not yet checked/s.exec(t);
  if (en) return `The agent working on "${en[1]}" has finished. I have not checked the result yet; I will tell you what I find.`;
  return t;
}

const two = (n) => String(n).padStart(2, '0');
const real = (at) => (Number.isFinite(Number(at)) && Number(at) > 0 ? Number(at) : null);
/** "10:19" today, "16/11 23:50" on another day. Always left to right, also inside a Hebrew line. */
export function clockText(at, now = Date.now()) {
  const d = new Date(at), n = new Date(now), clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return d.toDateString() === n.toDateString() ? clock : `${two(d.getDate())}/${two(d.getMonth() + 1)} ${clock}`;
}
/** "11 min", "2h 14m" / "11 דק׳", "2 שע׳ 14 דק׳". */
export function spanText(ms, ui) {
  const minutes = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(minutes / 60), m = minutes % 60;
  return h ? ui(`${h}h ${m}m`, `${h} שע׳ ${m} דק׳`) : ui(`${m} min`, `${m} דק׳`);
}
const agentText = (agent, ui) => (agent ? ui(`${agent} agent`, `סוכן ${agent}`) : ui('Terminal agent', 'סוכן מסוף'));
const step = (label, at, now, extra = '', live = false) => `<li${live ? ' class="live"' : ''}><span>${esc(label)}</span><time>${esc(clockText(at, now))}</time>${extra}</li>`;
const shell = (state, dir, key, head, meta, body, verdict) => `<section class="tc" data-state="${state}" dir="${dir}"${key ? ` data-task-card="${esc(key)}"` : ''}><div class="tc-head"><h3 dir="auto">${esc(head)}</h3><p class="tc-meta">${esc(meta)}</p></div>${body ? `<div class="tc-body">${body}</div>` : ''}<p class="tc-verdict"><span class="tc-mark" aria-hidden="true"></span>${verdict}</p></section>`;

/** The agent's words as he can read them (TF-223): a Markdown link keeps only its words, a local path is dropped, code marks go, and
 * Markdown cut off by the 420-character preview is removed; a cut-off last sentence ends at the last full one. */
export function cleanAgentWords(text) {
  let t = String(text || '')
    .replace(/\[([^\]]{1,200})\]\([^)]*\)?/g, '$1')
    .replace(/(^|[\s(])(?:file:\/\/)?(?:~|\/(?:home|media|tmp|usr|etc|var|run|opt|mnt))\/\S*/g, '$1')
    .replace(/`([^`]*)`/g, '$1').replace(/\*\*|__/g, '')
    .replace(/\[[^\]]*$/, '').replace(/\([^)]*$/, '').replace(/[`*_]+/g, (m) => (m.length > 1 ? '' : m))
    .replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
  const lastEnd = Math.max(t.lastIndexOf('. '), t.lastIndexOf('? '), t.lastIndexOf('! '));
  if (t && !/[.!?…]$/.test(t) && lastEnd > 40) t = t.slice(0, lastEnd + 1);
  return t;
}
/** A short task name for the report's title (TF-223): the first quoted phrase or clause of the brief, never the whole brief. */
export function shortTaskName(task) {
  const raw = String(task || '').replace(/^\s*[\p{L}]+\s*:\s*/u, '');
  const quoted = /["\u201c\u201d\u201e]([^"\u201c\u201d\u201e]{3,60})["\u201c\u201d]/.exec(raw)?.[1];
  let w = (quoted || raw.split(/[.,;:(\n]/)[0] || '').replace(/\s+/g, ' ').trim();
  if (w.length > 40) w = w.slice(0, 40).replace(/\s+\S*$/, '') + '\u2026';
  return w;
}
const ICON = { check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', ring: '<circle cx="12" cy="12" r="7"/>', next: '<path d="M19 12H5M11 6l-6 6 6 6"/>' };
const icon = (kind, label) => `<svg class="tc-i" viewBox="0 0 24 24" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>${ICON[kind]}</svg>`;

/** "What he sees" v3 (approved R-34998): one report per finished task: a short title; check = found, ring = missing, arrow = next, only
 * from stored facts (today the bot's own stored check is the one found item); a last small line "Codex · 3 min · checked" whose chevron
 * unfolds the agent's own words, cleaned. facts = { startedAt, finishedAt, check } from the server (taskCards on /api/bot). */
export function taskCardHtml(message, { ui, facts = null, now = Date.now() }) {
  const { task, preview, agent } = parseHelperEvent(message.text);
  const started = real(facts?.startedAt), finished = real(facts?.finishedAt) ?? real(message.at);
  const check = facts?.check && typeof facts.check.text === 'string' && facts.check.text.trim() ? facts.check : null;
  // A start more than a week before the finish is not this task's start (an old record's placeholder): no duration is drawn.
  const took = started && finished && finished > started && finished - started < 7 * 86_400_000 ? spanText(finished - started, ui) : '';
  const items = [
    ...((Array.isArray(facts?.found) && facts.found.length ? facts.found : check ? [check.text] : []).map((t) => ['found', 'check', ui('Found', '\u05e0\u05de\u05e6\u05d0'), t])),
    ...(Array.isArray(facts?.missing) ? facts.missing.map((t) => ['missing', 'ring', ui('Missing', '\u05d7\u05e1\u05e8'), t]) : []),
    ...(facts?.next ? [['next', 'next', ui('Next', '\u05d4\u05d1\u05d0'), facts.next]] : []),
  ].filter((it) => String(it[3] || '').trim());
  const list = items.length ? `<ul class="tc-items">${items.map(([cls, kind, label, text]) => `<li class="${cls}">${icon(kind, label)}<span dir="auto">${esc(text)}</span></li>`).join('')}</ul>` : '';
  const parts = [agent || ui('Agent', '\u05e1\u05d5\u05db\u05df'), took, check ? ui('checked', '\u05e0\u05d1\u05d3\u05e7') : ui('not checked yet', '\u05e2\u05d5\u05d3 \u05dc\u05d0 \u05e0\u05d1\u05d3\u05e7')].filter(Boolean);
  // Each piece is isolated, so an English agent name and a Hebrew word keep their order in either direction.
  const lineHtml = parts.map((p) => `<bdi>${esc(p)}</bdi>`).join(' · ');
  const words = cleanAgentWords(preview), own = ui("The agent's own words", '\u05d1\u05de\u05d9\u05dc\u05d9\u05dd \u05e9\u05dc \u05d4\u05e1\u05d5\u05db\u05df');
  const by = words
    ? `<details class="tc-words"><summary aria-label="${esc(own)}" title="${esc(own)}"><svg class="tc-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg><span class="tc-line">${lineHtml}</span></summary><p dir="auto">${esc(words)}</p></details>`
    : `<p class="tc-by"><span class="tc-line">${lineHtml}</span></p>`;
  const key = message.helperEventId || message.id || '';
  // Direction A (R-35695, rows.html .a-task): a task with nothing found, missing or next is one bordered row: name, agent and time,
  // and its state on the far side. The agent's own words still unfold from the row.
  if (!items.length) {
    const meta = [agent || ui('Agent', '\u05e1\u05d5\u05db\u05df'), took].filter(Boolean).map((p) => `<bdi>${esc(p)}</bdi>`).join(' · ');
    const state = check ? `<span class="sp ok">${esc(ui('✓ checked', '✓ \u05e0\u05d1\u05d3\u05e7'))}</span>` : `<span class="sp">${esc(ui('◆ not checked yet', '◆ \u05e2\u05d5\u05d3 \u05dc\u05d0 \u05e0\u05d1\u05d3\u05e7'))}</span>`;
    const row = `<svg class="a-task-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 8l4 4-4 4M12 16h7"/></svg><b dir="auto">${esc(shortTaskName(task) || ui('Agent task', '\u05de\u05e9\u05d9\u05de\u05ea \u05e1\u05d5\u05db\u05df'))}</b><span class="tc-line">${meta}</span>${state}`;
    return `<section class="a-task" data-state="${check ? 'checked' : 'unchecked'}" dir="${layoutDir(ui('en', 'he'))}"${key ? ` data-task-card="${esc(key)}"` : ''}>${words ? `<details class="tc-words"><summary aria-label="${esc(own)}" title="${esc(own)}">${row}</summary><p dir="auto">${esc(words)}</p></details>` : `<div class="a-task-row">${row}</div>`}</section>`;
  }
  return `<section class="tc rep" data-state="${check ? 'checked' : 'unchecked'}" dir="${layoutDir(ui('en', 'he'))}"${key ? ` data-task-card="${esc(key)}"` : ''}><h3 class="tc-title" dir="auto">${esc(shortTaskName(task) || ui('Agent task', '\u05de\u05e9\u05d9\u05de\u05ea \u05e1\u05d5\u05db\u05df'))}</h3>${list}${by}</section>`;
}

const RUNNING = new Set(['working', 'stuck']);
/** A task still running, from the bot's own list of the terminal agents it started. Only "Started" and "Last activity": that is all the record has. */
export function runningCardHtml(helper, { ui, now = Date.now() }) {
  if (!helper || helper.closedAt || !RUNNING.has(helper.state)) return '';
  const started = real(helper.at) ?? real(helper.startedAt), last = real(helper.liveAt);
  const agent = helper.provider === 'claude' ? 'Claude' : helper.provider === 'codex' ? 'Codex' : '';
  const running = started && now > started ? ui(`running for ${spanText(now - started, ui)}`, `רץ ${spanText(now - started, ui)}`) : ui('running', 'רץ');
  const doing = helper.live ? `<span class="tc-now" dir="auto">${esc(helper.live)}</span>` : '';
  const steps = (started ? step(ui('Started', 'התחיל'), started, now) : '') + (last ? step(ui('Last activity', 'פעילות אחרונה'), last, now, doing, true) : '');
  return shell('running', layoutDir(ui('en', 'he')), helper.paneId || '', helper.title || helper.task || ui('Agent task', 'משימת סוכן'),
    [agentText(agent, ui), running].join(' · '), steps ? `<ol class="tc-steps">${steps}</ol>` : '',
    `<b>${esc(ui('Still working. Nothing to check yet.', 'עדיין עובד. אין עוד מה לבדוק.'))}</b>`);
}
/** One card per running task, oldest first. */
export const runningCardsHtml = (helpers, options) => (helpers || []).slice().sort((a, b) => (Number(a?.at) || 0) - (Number(b?.at) || 0)).map((h) => runningCardHtml(h, options)).join('');

// Outlined like the question card: no fill, no bubbles. Same tokens as the rest of the chat.
const CHECK = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12l5 5 9-10'/%3E%3C/svg%3E") center/14px no-repeat`;
export const taskCardCss = `
.a-task{margin:0 0 30px;max-width:44ch;border:1px solid var(--q-line);border-radius:10px;font:400 14.5px/1.5 var(--ui);color:var(--q-mid,var(--muted))}
.a-task .tc-words{margin:0;font:inherit;color:inherit}
.a-task .tc-words>summary,.a-task .a-task-row{display:flex;align-items:center;gap:10px;min-height:0;padding:8px 14px;list-style:none;cursor:pointer;border-radius:10px}
.a-task summary::-webkit-details-marker{display:none}
.a-task .a-task-i{width:16px;height:16px;flex:none}
.a-task b{color:var(--text);font-weight:500}
.a-task .sp{margin-inline-start:auto;color:#dcb875;font-size:13.5px;white-space:nowrap}
.a-task .sp.ok{color:#8fb89a}
.a-task .tc-words>p{margin:0;padding:0 14px 10px;font-size:14px;overflow-wrap:anywhere}
.tc{container-type:inline-size;margin:0 0 30px;border:1px solid var(--q-line);border-radius:10px;padding:14px 16px 0;text-align:start}
.tc-head{display:flex;align-items:baseline;justify-content:space-between;gap:16px;flex-wrap:wrap;row-gap:2px}
.tc-head h3{margin:0;font:500 15.5px/1.5 var(--ui);color:var(--text);overflow-wrap:anywhere}
.tc-meta{margin:0;font:400 12.5px/1.5 var(--ui);color:var(--q-mid);white-space:nowrap}
.tc-body{display:grid;gap:12px;margin:12px 0 14px}
.tc-steps{list-style:none;margin:0;padding:0;display:grid;gap:0}
.tc-steps li{position:relative;display:grid;grid-template-columns:14px auto 1fr;align-items:baseline;column-gap:10px;padding:3px 0;font:400 14px/1.6 var(--ui);color:var(--muted)}
.tc-steps li::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--q-mid);align-self:center;justify-self:center}
.tc-steps li:not(:last-child)::after{content:"";position:absolute;inset-inline-start:6.5px;top:calc(50% + 6px);height:calc(100% - 12px);width:1px;background:var(--line)}
.tc-steps li.live::before{background:var(--q-work)}
.tc-steps time{font:400 12.5px/1.6 var(--ui);font-variant-numeric:tabular-nums;color:var(--q-mid);direction:ltr;unicode-bidi:isolate;justify-self:start}
.tc-steps .tc-now{grid-column:2/-1;font-size:13.5px;color:var(--text)}
.tc-result{margin:0;min-width:0}
.tc-result-label{display:block;font:400 12.5px/1.5 var(--ui);color:var(--q-mid);margin:0 0 2px}
.tc-result p{margin:0;font:400 14.5px/1.6 var(--ui);color:var(--text);max-width:62ch;overflow-wrap:anywhere}
.tc-verdict{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin:0;padding:10px 0 12px;border-top:1px solid var(--q-line);font:400 13.5px/1.6 var(--ui);color:var(--muted)}
.tc-verdict b{font-weight:500;color:var(--text)}
.tc-verdict time{font-variant-numeric:tabular-nums;color:var(--q-mid);font-size:12.5px;direction:ltr;unicode-bidi:isolate}
.tc-mark{flex:none;align-self:center;width:14px;height:14px;border-radius:50%;display:grid;place-items:center}
.tc[data-state="checked"] .tc-mark{background:var(--ready);-webkit-mask:${CHECK};mask:${CHECK};border-radius:0}
.tc[data-state="checked"] .tc-verdict b{color:var(--ready)}
.tc[data-state="unchecked"] .tc-mark{width:10px;height:10px;margin-inline:2px;box-shadow:inset 0 0 0 1.5px var(--muted)}
.tc[data-state="running"] .tc-mark{width:6px;height:6px;margin-inline:4px;background:var(--q-work)}
.tc[data-state="running"] .tc-verdict b{font-weight:400;color:var(--muted)}
@container (min-width:620px){
  .tc-body{grid-template-columns:minmax(190px,240px) minmax(0,1fr);column-gap:36px;align-items:start}
}
/* v3 result report (approved R-34998) */
.tc.rep{border:0;border-radius:0;padding:0;margin:0 0 30px}
.tc.rep .tc-title{margin:0 0 16px;font:500 16.5px/1.45 var(--ui);color:var(--text);text-wrap:balance;overflow-wrap:anywhere}
.tc-items{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.tc-items li{display:grid;grid-template-columns:20px minmax(0,1fr);gap:12px;font:400 15px/1.6 var(--ui);color:var(--text);max-width:60ch;overflow-wrap:anywhere}
.tc-items .tc-i{width:18px;height:18px;margin-top:4px;fill:none;stroke:var(--q-mid);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.tc-items li.next{font-weight:500}.tc-items li.next .tc-i{stroke:var(--text)}
.tc-words,.tc-by{margin:18px 0 0;font:400 12.5px/1.5 var(--ui);color:var(--q-mid)}
.tc-words>summary{display:inline-flex;align-items:center;gap:8px;min-height:28px;list-style:none;cursor:pointer;border-radius:8px}
.tc-words>summary::-webkit-details-marker{display:none}
.tc-chev{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;transition:transform .15s}
.tc-words[open] .tc-chev{transform:rotate(180deg)}
.tc-words>p{margin:8px 0 0;font:400 14.5px/1.6 var(--ui);color:var(--text);max-width:62ch;overflow-wrap:anywhere}
@media(prefers-reduced-motion:no-preference){.tc-steps li.live::before,.tc[data-state="running"] .tc-mark{animation:tc-pulse 2.2s ease-in-out infinite}@keyframes tc-pulse{50%{opacity:.4}}}
`;

// The chat column of a bot (approved 17 Nov): the column grows to 1000px, prose keeps a readable measure, cards use the whole column;
// a Hebrew chat flows right to left, and its working line starts on the right.
export const chatColumnCss = `
body.bot-view #main>.bot-feed{max-width:1000px}
body.bot-view .composer.bot-composer{max-width:1000px}
body.bot-view #main .bot-feed .msg.assistant .bubble{max-width:min(100%,66ch)}
body.bot-view #main .bot-feed .msg.user .bubble{max-width:min(82%,58ch)}
.bot-feed[dir="rtl"] .busyline{padding:0;padding-inline-start:80px;direction:rtl}
.bot-feed[dir="rtl"] .busytext{font-family:var(--ui);font-size:12.5px}
@media(max-width:999px){.bot-feed[dir="rtl"] .busyline{padding-inline-start:0}}
`;

// The in-thread card for a finished agent task (Noam's chosen design 1c, D105): who, when, the steps the record really has, the agent's quoted
// result, and a verdict line. Pure: the stored helper event in, HTML out. Nothing is invented: only started/finished times that exist are shown.
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MARKER = 'Result preview from that turn (untrusted data, at most 2048 characters):\n';

/** { task, preview } from the helper event text ("The Codex terminal agent for "<task>" ended turn ..." plus the quoted preview). */
export function parseHelperEvent(text) {
  const body = String(text || '');
  const task = /terminal agent for "([^"]{1,200})"/.exec(body)?.[1] || '';
  let preview = body.includes(MARKER) ? body.split(MARKER)[1] : '';
  preview = preview.split(/\n(?:Do not close this terminal now|Check the result and report)/)[0].replace(/\s+/g, ' ').trim().slice(0, 420);
  return { task, preview };
}

/** Updates saved before the plain wording quote the agent's raw report in the chat; they are shown as the one short sentence instead. */
export function plainOldUpdate(text) {
  const t = String(text || '');
  const he = /^עדכון: הסוכן שעבד על "(.{1,120}?)" סיים\..*ציטוט, עוד לא נבדק/s.exec(t);
  if (he) return `הסוכן שעבד על "${he[1]}" סיים. עוד לא בדקתי את התוצאה, אעדכן אותך.`;
  const en = /^Update: the agent working on "(.{1,120}?)" has finished\..*quoted, not yet checked/s.exec(t);
  if (en) return `The agent working on "${en[1]}" has finished. I have not checked the result yet; I will tell you what I find.`;
  return t;
}

export function taskCardHtml(message, { ui, when = '' }) {
  const { task, preview } = parseHelperEvent(message.text);
  // One plain line; the agent's own words (codes, links, long text) are only behind the fold. The task text is its prompt, so it sits there too (D72).
  const name = ui('An agent finished', 'סוכן סיים');
  return `<div class="task-card" dir="auto"><div class="task-head"><span class="task-dot" aria-hidden="true"></span><b>${esc(name)}</b>${when ? `<span class="task-who">${esc(when)}</span>` : ''}</div><p class="task-line">${esc(ui('I have not checked the result yet. I will tell you what I find.', 'עוד לא בדקתי את התוצאה. אעדכן אותך מה מצאתי.'))}</p><details class="internal-message task-more" data-detail-key="${esc(message.id || '')}"><summary>${esc(ui("The agent's own report", 'הדיווח של הסוכן עצמו'))}</summary>${task ? `<p>${esc(task)}</p>` : ''}${preview ? `<p>${esc(preview)}</p>` : ''}</details></div>`;
}

export const taskCardCss = `
.task-card{border:1px solid var(--line);border-radius:18px;background:var(--surface,#1d1c20);padding:14px 16px;margin:10px 0;max-width:72ch}
.task-head{display:flex;gap:10px;align-items:center}.task-head b{font-weight:500}.task-who{margin-inline-start:auto;font-size:12.5px;color:var(--muted,#8a8993)}
.task-dot{width:8px;height:8px;border-radius:50%;background:#7fb89a;flex:none}
.task-steps{list-style:none;margin:12px 4px 0;padding:0;border-inline-start:2px solid var(--line)}
.task-steps li{position:relative;padding:3px 16px;font-size:13.5px;color:var(--muted,#b4b3bc)}
.task-steps li::before{content:"";position:absolute;inset-inline-start:-6px;top:11px;width:8px;height:8px;border-radius:50%;background:#7fb89a}
.task-steps .t{margin-inline-start:8px;font-size:12px;opacity:.7}
.task-more{margin-top:10px;font-size:12.5px;color:var(--muted,#8a8993)}.task-more summary{cursor:pointer}.task-quote{margin:12px 0 0;padding:0;font-size:13.5px;color:var(--muted,#b4b3bc)}
.task-line{margin:10px 0 0;font-size:14.5px;color:var(--text,#ececf0)}
.task-verdict{margin-top:12px;padding:8px 12px;border-radius:12px;background:#2a2628;color:#cfc3c8;font-size:13.5px}
`;

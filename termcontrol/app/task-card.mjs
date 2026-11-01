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

export function taskCardHtml(message, { ui, when = '' }) {
  const { task, preview } = parseHelperEvent(message.text);
  // The agent's task text is its prompt (long, sometimes private), so it is never the title: it sits under Details (D72).
  const name = ui('Agent task finished', 'משימת סוכן הסתיימה');
  const steps = [`<li class="done">${esc(ui('Agent finished its turn', 'הסוכן סיים את התור שלו'))}${when ? `<span class="t">${esc(when)}</span>` : ''}</li>`];
  return `<div class="task-card" dir="auto"><div class="task-head"><span class="task-dot" aria-hidden="true"></span><b>${esc(name)}</b><span class="task-who">${esc(ui('agent', 'סוכן'))}</span></div><ol class="task-steps">${steps.join('')}</ol>${
    preview ? `<blockquote class="task-quote">${esc(ui('The agent reported (quoted, not yet checked): ', 'הסוכן דיווח (ציטוט, עוד לא נבדק): '))}${esc(preview)}</blockquote>` : ''
  }<details class="internal-message task-more" data-detail-key="${esc(message.id || '')}"><summary>${esc(ui('Details', 'פרטים'))}</summary><p>${esc(task)}</p></details><div class="task-verdict">${esc(ui('Not checked yet. The bot checks it before saying it is fixed.', 'עוד לא נבדק. הבוט בודק לפני שהוא אומר שזה תוקן.'))}</div></div>`;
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
.task-verdict{margin-top:12px;padding:8px 12px;border-radius:12px;background:#2a2628;color:#cfc3c8;font-size:13.5px}
`;

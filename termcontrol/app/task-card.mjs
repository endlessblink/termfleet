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
  // Quiet reply (Noam's approved mockup, R-25060): who and when, the agent's own answer in plain view, the task it was given only behind the dots.
  const name = ui('Agent finished', 'סוכן סיים');
  const answer = preview || ui('The agent finished. Its result has not been checked yet.', 'הסוכן סיים. התוצאה עוד לא נבדקה.');
  return `<div class="task-card" dir="auto"><div class="task-who"><span>${esc(name)}</span>${when ? `<span>${esc(when)}</span>` : ''}</div><p class="task-line">${esc(answer)}</p>${task ? `<details class="internal-message task-more" data-detail-key="${esc(message.id || '')}"><summary aria-label="${esc(ui('The task it was given', 'המשימה שניתנה לו'))}">\u22EF</summary><p>${esc(task)}</p></details>` : ''}</div>`;
}

export const taskCardCss = `
.task-card{margin:14px 0;max-width:72ch;display:flex;flex-direction:column;gap:6px}
.task-who{display:flex;gap:10px;font-size:12.5px;color:var(--muted,#8d8b82)}
.task-line{margin:0;font-size:14.5px;color:var(--text,#e8e6df)}
.task-more{font-size:12.5px;color:var(--muted,#8d8b82)}.task-more summary{cursor:pointer;list-style:none;letter-spacing:.1em;width:max-content}.task-more summary::-webkit-details-marker{display:none}
.task-more p{margin:6px 0 0}
.task-card .task-more>summary{min-height:0;min-width:0;padding:2px 0}
`;

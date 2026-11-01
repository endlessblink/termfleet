// Approved mockup (D106, Noam 1 Nov: "ok, push to production"): runs of two or more lifecycle notes (closed schedules, bot archived, stopped...)
// become ONE quiet line "Housekeeping · N notes" that opens to the list, repeats merged with a count. Pure: messages in, messages/html out.
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNote = (m) => m && (m.role === 'system' || m.role === 'note') && typeof m.text === 'string' && m.text.trim();

export function foldHousekeeping(messages) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length >= 2) out.push({ id: `housekeeping-${run[0].id || run[0].at}`, role: 'housekeeping', at: run[run.length - 1].at, items: run });
    else out.push(...run);
    run = [];
  };
  for (const m of messages || []) { if (isNote(m)) run.push(m); else { flush(); out.push(m); } }
  flush();
  return out;
}

/** Same text merged with a count, in first-seen order. */
export function countedNotes(items) {
  const seen = new Map();
  for (const m of items) { const key = m.text.trim(); seen.set(key, (seen.get(key) || 0) + 1); }
  return [...seen].map(([text, n]) => ({ text, n }));
}

export function housekeepingHtml(m, { ui }) {
  const notes = countedNotes(m.items.map((x) => ({ ...x, text: plainNote(x.text, ui) })));
  const repeated = notes.filter((x) => x.n > 1).length;
  const title = `${ui('Housekeeping', 'סידור פנימי')} · ${m.items.length} ${ui('notes', 'הערות')}${repeated ? `, ${repeated} ${ui('repeated', 'חוזרות')}` : ''}`;
  return `<details class="housekeeping" data-detail-key="${esc(m.id)}" dir="auto"><summary>${esc(title)} ›</summary><ul>${notes.map((x) => `<li dir="auto">${esc(x.text)}${x.n > 1 ? ` <span class="hk-n">(${x.n}×)</span>` : ''}</li>`).join('')}</ul></details>`;
}

/** Runs of two or more small step rows (under five words, like "Checking something") fold into one row that opens; a sentence it said stays visible (R-21475). */
const PROGRESS = /^(?:goal|task|מטרה|משימה)\s*:|^(?:checking|reading|starting|waiting|handing|setting|looking|opening|בודק|ממתין|מעביר)\b/i;
const isStep = (m) => {
  if (!m || m.role !== 'activity' || typeof m.text !== 'string') return false;
  const t = m.text.replace(/^[↳\s]+/, '').trim();
  return Boolean(t) && (t.split(/\s+/).length < 5 || PROGRESS.test(t));
};
export function foldSteps(messages) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length >= 2) out.push({ id: `steps-${run[0].id || run[0].at}`, role: 'steps', at: run[run.length - 1].at, items: run });
    else out.push(...run);
    run = [];
  };
  for (const m of messages || []) { if (isStep(m)) run.push(m); else { flush(); out.push(m); } }
  flush();
  return out;
}

export function stepsHtml(m, { ui }) {
  const seen = new Map();
  for (const x of m.items) { const key = x.text.replace(/^[↳\s]+/, '').trim(); seen.set(key, (seen.get(key) || 0) + 1); }
  const lines = [...seen].map(([text, n]) => `<li dir="auto">${esc(text)}${n > 1 ? ` <span class="hk-n">×${n}</span>` : ''}</li>`).join('');
  return `<details class="housekeeping steps-fold" data-detail-key="${esc(m.id)}" dir="auto"><summary>${esc(`${ui('Worked', 'עבד')} · ${m.items.length} ${ui('steps', 'צעדים')}`)} ›</summary><ul>${lines}</ul></details>`;
}

/** A hand-off names its agent by a short name; a long phrase is the start of a prompt, not a name. */
export function agentLabel(name) {
  const t = String(name ?? '').replace(/\s+/g, ' ').trim();
  return t && t.length <= 32 && t.split(' ').length <= 4 ? t : 'a terminal agent';
}

/** Notes the team scripts write in English, shown short and in his language. */
export function plainNote(text, ui) {
  const m = /^Closed the "(.*)" terminal; its work was finished\.$/s.exec(String(text || ''));
  if (!m) return String(text ?? '');
  const name = agentLabel(m[1]), generic = name === 'a terminal agent';
  return ui(`Closed ${generic ? 'the terminal agent' : name}: its work was finished.`, `סגרתי את ${generic ? 'סוכן המסוף' : name}, העבודה שלו הסתיימה.`);
}

/** Narration as plain text: no markdown stars and no [done: ..] line. */
export const cleanNarration = (text) => String(text ?? '').replace(/\s*\[done:[^\]]*\]/gi, '').replace(/\*\*/g, '').trim();
const sig = (t) => cleanNarration(t).replace(/[\s\p{P}\p{S}]+/gu, '').slice(0, 24);

/** The bot's live narration is often the same sentence as its final reply: show it once (R-21697). */
export function dropEchoedNarration(messages) {
  const list = messages || [];
  const drop = new Set();
  list.forEach((m, i) => {
    if (m?.role !== 'bot' || !m.text) return;
    const reply = sig(m.text);
    if (reply.length < 8) return;
    for (let k = i - 1; k >= 0 && list[k]?.role === 'activity'; k--) {
      const said = sig(list[k].text);
      if (said.length >= 8 && (reply.startsWith(said.slice(0, 16)) || said.startsWith(reply.slice(0, 16)))) drop.add(k);
    }
  });
  return list.filter((_, i) => !drop.has(i));
}

export const housekeepingCss = `
.housekeeping{margin:14px 0;padding:10px 16px;border:1px solid var(--line);border-radius:14px;color:var(--muted,#b4b3bc);font-size:14px;line-height:1.5}
.housekeeping summary{cursor:pointer;list-style:none}.housekeeping summary::-webkit-details-marker{display:none}
.housekeeping:hover summary{color:var(--text)}
main .housekeeping>summary{min-height:0;min-width:0;padding:6px 0}
.housekeeping ul{list-style:none;margin:10px 0 0;padding:0;text-align:start}.housekeeping li{padding:3px 0}.hk-n{opacity:.7}
`;

// Approved mockup (D106, Noam 1 Nov: "ok, push to production"): runs of two or more lifecycle notes (closed schedules, bot archived, stopped...)
// become ONE quiet line "Housekeeping · N notes" that opens to the list, repeats merged with a count. Pure: messages in, messages/html out.
import { isTaskCardRow } from './task-card.mjs';
import { agentLabel, handoffLabel } from './handoff-view.mjs';
import { activityWords } from './system-words.mjs';
export { agentLabel } from './handoff-view.mjs';
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNote = (m) => m && (m.role === 'system' || m.role === 'note') && typeof m.text === 'string' && m.text.trim();

// Routine housekeeping the bot does by itself (closing a finished terminal) is not news: it is not shown.
// Noam 2026-11-08: "this is a jumbled mess, why do the agents need this?" - the closing note can carry the manager's own instructions after it, and the
// "agent finished" status note repeats what the task card above it says; both are bookkeeping, so neither is shown (any text after the first sentence included).
const ROUTINE_NOTE = /^Closed the "[\s\S]*?" terminal; its work was finished\.(?:\s[\s\S]*)?$/;
const BOOKKEEPING_NOTE = /^An agent finished its work, but I have not answered you about it yet/;
export const isBookkeepingNote = (m) => m?.role === 'note' && (ROUTINE_NOTE.test(String(m.text || '')) || BOOKKEEPING_NOTE.test(String(m.text || '')));

// S2.99 (Noam 10 Nov, decided by button on his pc-helper and Food-Fight screens): rows written for the bot ("NOT delivered: Your 4 messages
// to terminal terminal-76bb..."), and the small lines he does not use ("Message received", "Noam set X's job and rules"), never show in
// his chat. The record keeps every one of them; this only decides what is drawn.
const ACK_NOTE = /^(?:ההודעה התקבלה\.?|Message received\.?)$/;
const JOB_NOTE = /^Noam set [\s\S]{1,80}'s job and rules\.$/;
const BOT_ONLY_ROW = /^(?:⏰\s*)?(?:NOT delivered|NOT sent|Delivery unconfirmed|The (?:Codex|Claude) terminal agent for |The recorded snapshot for |The terminal agent you started |Your idle terminal |Checking idle helper )/;
// The short 'Agent · turn ended' row (the helper's own finish line, with its copyable report next to it) is for him and stays.
// Approved chat design (17 Nov): the stored row of ONE finished agent task is the exception, it is drawn as that task's card;
// the short finish line of the same task is then not drawn a second time under its card.
export function isNotForNoam(m) {
  if (isTaskCardRow(m)) return false;
  const text = String(m?.text || '').trim();
  if (m?.role === 'note' && ACK_NOTE.test(text)) return true;
  if ((m?.role === 'system' || m?.role === 'note') && JOB_NOTE.test(text)) return true;
  // 10 Nov 10:2x (Noam: "how is any of this any better?"): the same notice is also stored as a 'stuck' row (the one drawn with a warning sign).
  return ['event', 'handoff', 'helper-recovery', 'note', 'stuck'].includes(m?.role) && BOT_ONLY_ROW.test(text);
}

export function foldHousekeeping(messages) {
  const carded = new Set((messages || []).filter(isTaskCardRow).map((m) => m.helperEventId));
  messages = (messages || []).filter((m) => !isBookkeepingNote(m) && !isNotForNoam(m) && !(m?.system === 'finished' && carded.has(m.helperCompletionId)));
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

/** Noam 2026-11-08 ("still super noisey", picked: one quiet line): every internal record of a turn - narration, notes, hand-offs, held-reply notices -
 *  merges into ONE row that opens. A real message (his, or the bot's reply) ends the run. */
const INTERNAL_ROLES = new Set(['activity', 'handoff', 'steps', 'housekeeping']);
const isHeldNotice = (m) => m?.role === 'error' && /^Reply held: \[Reply contract\]/.test(String(m.text || ''));
export function foldWork(messages) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length) out.push({ id: `work-${run[0].id || run[0].at}`, role: 'steps', at: run[run.length - 1].at, items: run.flatMap((m) => (m.items ? m.items : [m])) });
    run = [];
  };
  for (const m of messages || []) { if (m && (INTERNAL_ROLES.has(m.role) || isHeldNotice(m))) run.push(m); else { flush(); out.push(m); } }
  flush();
  return out;
}

function stepLine(x, ui) {
  if (x.role === 'handoff') return handoffLabel(x, ui);
  if (isHeldNotice(x)) return ui('A reply was held back to be rewritten', 'תשובה נעצרה כדי שתיכתב מחדש');
  // S2.161: an activity step is worded by its kind in the chat's language (system-words.mjs), here as in the live working line.
  if (x.role === 'activity') return activityWords(String(x.text ?? ''), ui('en', 'he') === 'he');
  return plainNote(String(x.text ?? '').replace(/^[↳\s]+/, '').trim(), ui);
}

export function stepsHtml(m, { ui, live = null }) {
  const seen = new Map();
  for (const x of m.items) { const key = stepLine(x, ui); if (key) seen.set(key, (seen.get(key) || 0) + 1); }
  const lines = [...seen].map(([text, n]) => `<li dir="auto">${esc(text)}${n > 1 ? ` <span class="hk-n">×${n}</span>` : ''}</li>`).join('');
  if (live) {
    const t = Number(live.steps?.total) || 0, d = Number(live.steps?.done) || 0, pct = t > 0 ? Math.min(d >= t ? 100 : 95, Math.round((d / t) * 100)) : 0;
    const latestStep = [...seen.keys()].pop();
    const label = t > 0 ? ui(`Working on it · ${d} of ${t} steps`, `עובד על זה · ${d} מתוך ${t} צעדים`) : (latestStep || ui('Working on it', 'עובד על זה'));
    const bar = t > 0 ? `<span class="bot-progress" aria-hidden="true"><span style="transform:scaleX(${pct / 100})"></span></span>` : '<span class="bot-progress indet" aria-hidden="true"><span></span></span>';
    return `<details class="housekeeping steps-fold live" data-detail-key="${esc(m.id)}" dir="auto"><summary><i class="live-dot" aria-hidden="true"></i>${esc(label)} ›</summary><ul>${lines}</ul>${bar}</details>`;
  }
  return `<details class="housekeeping steps-fold" data-detail-key="${esc(m.id)}" dir="auto"><summary>${esc(`${ui('Worked', 'עבד')} · ${m.items.length} ${ui('steps', 'צעדים')}`)} ›</summary><ul>${lines}</ul></details>`;
}

/** Notes the team scripts write in English, shown short and in his language. */
export function plainNote(text, ui) {
  const m = /^Closed the "(.*)" terminal; its work was finished\.$/s.exec(String(text || ''));
  if (!m) return String(text ?? '');
  const name = agentLabel(m[1]), generic = name === 'a terminal agent';
  return ui(`Closed ${generic ? 'the terminal agent' : name}: its work was finished.`, `סגרתי את ${generic ? 'סוכן המסוף' : name}, העבודה שלו הסתיימה.`);
}

/** Narration as plain text: no markdown stars and no [done: ..] line. */
export const cleanNarration = (text) => String(text ?? '').replace(/\s*\[(?:done|checked):[^\]]*\]/gi, '').replace(/\*\*/g, '').trim();
const sig = (t) => cleanNarration(t).replace(/[\s\p{P}\p{S}]+/gu, '').slice(0, 24);

/** Narration (sentences of five words or more) is the bot's draft of its reply while it works. Once the turn has its final reply, the drafts are not shown (R-21697, R-21717). */
export function dropEchoedNarration(messages) {
  const list = messages || [];
  const drop = new Set();
  const isNarration = (m) => m?.role === 'activity' && cleanNarration(m.text).split(/\s+/).filter(Boolean).length >= 5;
  list.forEach((m, i) => {
    if (m?.role !== 'bot' || !String(m.text || '').trim() || m.duplicate) return;
    for (let k = i - 1; k >= 0 && list[k]?.role === 'activity'; k--) if (isNarration(list[k])) drop.add(k);
  });
  return list.filter((_, i) => !drop.has(i));
}

/** A process headline must read as a purpose: short, finished, not a forwarded message or a question (R-21835). */
export function isPlainPurpose(text, agentName = '') {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (agentName && t.toLowerCase() === String(agentName).replace(/\s+/g, ' ').trim().toLowerCase()) return false;
  if (t.length < 6 || t.length > 90) return false;
  if (/^(?:\[|Noam\b|Message from\b|The user\b|You are\b)/i.test(t)) return false;
  if (/[?]$/.test(t)) return false;
  return /[.!)\p{L}\p{N}"'”]$/u.test(t) && t.split(' ').length >= 2;
}

export const housekeepingCss = `
.housekeeping{margin:14px 0;padding:10px 16px;border:1px solid var(--line);border-radius:14px;color:var(--muted,#b4b3bc);font-size:14px;line-height:1.5}
.housekeeping summary{cursor:pointer;list-style:none}.housekeeping summary::-webkit-details-marker{display:none}
.housekeeping:hover summary{color:var(--text)}
.bot-activity.bot-narration{white-space:pre-line}
.rs-redicon{display:inline-block;width:10px;height:10px;border-radius:50%;background:#e5534b;flex:none;margin-inline-start:2px}
main .housekeeping>summary{min-height:0;min-width:0;padding:6px 0}
.housekeeping ul{list-style:none;margin:10px 0 0;padding:0;text-align:start}.housekeeping li{padding:3px 0}.hk-n{opacity:.7}
`;

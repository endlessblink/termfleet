import { layoutDir } from './layout.mjs';
// Direction A (his pick, 28 Nov: "מאשר כיוון א." R-35695; docs/design/coach-rows-2026-11-28/rows.html "שורות · כיוון א").
// One reader rule for every bot reply, old rows included: the labelled lines the bot already writes (About / על מה, Done / בוצע,
// Not done / לא בוצע, Try / לנסות, Next / הבא) become a title line and rows with a fixed status column. A reply with no such
// lines is not a report and is drawn as before. Nothing is hidden: every line of the reply stays, an unlabelled one as a plain row.

const LABELS = [
  ['title', /^(?:about|על מה)\s*[:：]\s*/i],
  ['fail', /^(?:not done|לא בוצע)\s*[:：]\s*/i],
  ['ok', /^(?:done|בוצע)\s*[:：]\s*/i],
  ['try', /^(?:try|לנסות)\s*[:：]\s*/i],
  ['next', /^(?:next|הבא)\s*[:：]\s*/i],
];
const WORDS = { ok: ['✓ Done', '✓ בוצע'], fail: ['▲ Not done', '▲ לא בוצע'], try: ['↗ Try', '↗ לנסות'], next: ['◆ Next', '◆ הבא'] };
const HEBREW = /[\u0590-\u05ff]/;

/** The report inside a bot reply, or null when the reply is not one. Rows keep the bot's own words in order. */
export function reportRows(text) {
  const src = String(text || '');
  if (/^ {0,3}(`{3,}|~{3,})/m.test(src)) return null;   // a reply with code keeps the rich text reader
  if (/^ {0,3}#{1,6}\s+\S/m.test(src)) return null;    // a structured reply with Markdown headings keeps the rich text reader
  const lines = src.replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  let title = null, labelled = 0, hebrew = false, plainCount = 0;
  const rows = [];
  for (const line of lines) {
    const hit = LABELS.find(([, re]) => re.test(line));
    if (!hit) { plainCount += 1; rows.push({ kind: 'plain', text: line }); continue; }
    const [kind, re] = hit, body = line.replace(re, '');
    hebrew = hebrew || HEBREW.test(line.slice(0, line.length - body.length));
    labelled += 1;
    if (kind === 'title' && title === null && !rows.length) title = body;
    else rows.push({ kind: kind === 'title' ? 'plain' : kind, text: body });
  }
  // Long multi-paragraph answers/audits keep full Markdown hierarchy instead of flattening into status rows.
  if (plainCount >= 3) return null;
  // A report: it opens with its subject line and has another label, or carries at least two status lines.
  if (!(title !== null && labelled >= 2) && rows.filter((r) => r.kind !== 'plain').length < 2) return null;
  return { title, dir: hebrew ? 'rtl' : 'ltr', rows };
}

const URL_RE = /https?:\/\/[^\s<>"']+/g;
const trimUrl = (u) => u.replace(/[.,;:!?…'"»״׳)\]]+$/, '');

/** Row text with each link on its own line in the data font with one copy button (rows.html .linkrow). */
export function rowTextHtml(text, { esc, inline, link }) {
  const src = String(text);
  let out = '', at = 0;
  for (const m of src.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    out += inline(src.slice(at, m.index).trimEnd()) + `<span class="linkrow">${link(url, esc(url))}</span>`;
    at = m.index + url.length;
  }
  return out + inline(src.slice(at));
}

export function reportHtml(report, { esc, inline, link }) {
  const ui = report.dir === 'rtl' ? (en, he) => he : (en) => en;
  const rows = report.rows.map((r) => `<li class="a-${r.kind}"><span class="st ${r.kind}">${r.kind === 'plain' ? '' : esc(ui(...WORDS[r.kind]))}</span><span dir="auto">${rowTextHtml(r.text, { esc, inline, link })}</span></li>`).join('');
  return `<div class="a-rep${report.dir === 'ltr' ? ' ltr' : ''}" dir="${report.dir}">${report.title !== null ? `<p class="a-title" dir="auto">${rowTextHtml(report.title, { esc, inline, link })}</p>` : ''}<ul class="a-rows">${rows}</ul></div>`;
}

// An instruction he did not write (a routine's, or one stored with origin "system" before routines had their own origin): a framed
// block with its full original text; commands and file paths are wrapped data-font chips, links get the link row.
const QUOTED = /'[^'\n]*'|"[^"\n]*"/y;
const isPath = (t) => /^['"]?(?:~\/|\/)[^\s'"]+['"]?$/.test(t);
const isCode = (t) => /[/'"^[\]{}|$<>=\\]/.test(t) || /^-{1,2}[a-z]/i.test(t);
const blank = (piece) => piece?.plain !== undefined && !piece.plain.trim();

function instructionTokens(line) {
  const tokens = [];
  let i = 0;
  while (i < line.length) {
    if (/\s/.test(line[i])) { const s = i; while (i < line.length && /\s/.test(line[i])) i++; tokens.push({ space: line.slice(s, i) }); continue; }
    QUOTED.lastIndex = i;
    const q = QUOTED.exec(line);
    if (q) { tokens.push({ word: q[0] }); i += q[0].length; continue; }
    const s = i; while (i < line.length && !/\s/.test(line[i])) i++;
    tokens.push({ word: line.slice(s, i) });
  }
  return tokens;
}

function pushTokens(paragraphs, line) {
  let para = paragraphs[paragraphs.length - 1], run = null;
  const closeRun = () => {
    if (!run) return;
    const tail = [];
    while (run.length && /^\s+$/.test(run[run.length - 1])) tail.unshift(run.pop());
    if (run.length) para.push({ chip: run.join('') });
    for (const s of tail) para.push({ plain: s });
    run = null;
  };
  for (const t of instructionTokens(line)) {
    if (t.space !== undefined) { if (run) run.push(t.space); else para.push({ plain: t.space }); continue; }
    const w = t.word;
    if (/^https?:\/\//.test(w)) { closeRun(); const url = trimUrl(w); para.push({ url }); if (w.length > url.length) para.push({ plain: w.slice(url.length) }); continue; }
    if (isPath(w)) { closeRun(); para.push({ chip: w }); continue; }
    if (isCode(w)) {
      if (!run) {
        run = [];
        // a command word right before its first flag belongs to the chip ("grep -c")
        const gap = para[para.length - 1], prev = para[para.length - 2];
        if (/^-/.test(w) && blank(gap) && /^[a-z][a-z0-9_-]{0,15}$/.test(prev?.plain || '')) { para.pop(); para.pop(); run.push(prev.plain, gap.plain); }
      }
      run.push(w); continue;
    }
    closeRun();
    // a lone stop right after a chip or a link is the sentence's end mark: as drawn, it is not set on a line of its own
    const last = para.filter((x) => !blank(x)).at(-1);
    if (/^[.,;:]+$/.test(w) && (last?.chip || last?.url)) { while (para.length && blank(para[para.length - 1])) para.pop(); continue; }
    // a sentence ends and the next starts with a capital or a Hebrew letter: a new paragraph, as drawn
    const before = para.filter((x) => !blank(x)).at(-1);
    if (before?.plain !== undefined && /[.!?]$/.test(before.plain) && /^[A-Z\u0590-\u05ff]/.test(w)) {
      while (para.length && blank(para[para.length - 1])) para.pop();
      paragraphs.push([]); para = paragraphs[paragraphs.length - 1];
    }
    para.push({ plain: w });
  }
  closeRun();
}

/** The pieces of an instruction (plain words, command/path chips, links), the same reading instructionHtml draws. */
function instructionParagraphs(text) {
  const paragraphs = [];
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    let line = raw.trim();
    if (!line) continue;
    const mark = /^[.,;:]+(?=\s|$)/.exec(line)?.[0];
    if (mark && paragraphs.length) { const prev = paragraphs[paragraphs.length - 1], end = prev.filter((x) => !blank(x)).at(-1); if (!end?.url && !end?.chip) prev.push({ plain: mark }); line = line.slice(mark.length).trim(); if (!line) continue; }
    paragraphs.push([]); pushTokens(paragraphs, line);
  }
  return paragraphs.filter((p) => p.length);
}

const DAY_HE = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'], DAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysText = (days, he) => {
  const d = [...new Set(days || [])].sort();
  if (d.length === 7) return he ? 'כל יום' : 'every day';
  return (he ? 'בימים ' : 'on ') + d.map((n) => (he ? DAY_HE : DAY_EN)[n]).join(he ? ', ' : ', ');
};
const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';

/**
 * A routine's message in the chat (reminder.html direction A, his pick R-36035; his words R-35998). Closed by default: one line
 * "תזכורת אוטומטית · <name> · <time>" and a chevron. Opened: fixed rows in the words the routine's creator stored (name, about,
 * does, how, why), the command and the file as chips beside "how it checks", the link, the reason, the original folded.
 * Nothing is invented: a routine with no stored words shows the time only, and opens to the original with the general labels.
 */
export function routineHtml(m, routine, { esc, link, he, clock, open = false }) {
  const t = (en, h) => (he ? h : en);
  const told = routine && ['about', 'does', 'how', 'why'].some((k) => routine[k]);
  const name = routine?.name ? ` · <b dir="auto">${esc(routine.name)}</b>` : '';
  const pieces = instructionParagraphs(m.text).flat();
  const chips = pieces.filter((x) => x.chip).map((x) => `<span class="chip" dir="ltr">${esc(x.chip)}</span>`).join(' ');
  const links = pieces.filter((x) => x.url).map((x) => `<span class="linkrow">${link(x.url, esc(x.url))}</span>`).join('');
  const row = (label, html) => (html ? `<dt>${esc(label)}</dt><dd>${html}</dd>` : '');
  const when = routine?.days ? `${daysText(routine.days, he)} ${t('at', 'ב-')}${esc(routine.time || '')}` : '';
  const body = told
    ? `<dl class="a-rout-kv">${row(t('What it is', 'מה זה'), `<span dir="auto">${esc(routine.about || '')}${when ? ` ${t(`Runs ${when}`, `רצה ${when}`)}` : ''}, ${t('not written by you.', 'לא נכתבה על ידך.')}</span>`)}`
      + row(t('What the bot is asked', 'מה הבוט מתבקש'), routine.does ? `<span dir="auto">${esc(routine.does)}</span>` : '')
      + row(t('How it checks', 'איך הוא בודק'), routine.how || chips ? `${routine.how ? `<span dir="auto">${esc(routine.how)}</span>` : ''}${chips ? `<span class="a-rout-chips">${chips}</span>` : ''}` : '')
      + row(t('The link it will send', 'הקישור שיישלח'), links)
      + row(t('Why', 'למה'), routine.why ? `<span dir="auto">${esc(routine.why)}</span>` : '')
      + `</dl><details class="orig"><summary>${esc(t('The original instruction, as sent to the bot', 'ההוראה המקורית כפי שנשלחה לבוט'))}</summary><div dir="ltr">${instructionHtml(m.text, { esc, link })}</div></details>`
    : `<p class="a-rout-note">${esc(t('An automatic instruction, not written by you.', 'הוראה אוטומטית, לא נכתבה על ידך.'))}</p>${instructionHtml(m.text, { esc, link })}`;
  const bodyId = `rout-${esc(m.id)}`;
  return `<div class="a-rout${open ? ' open' : ''}" data-mid="${esc(m.id)}" dir="${layoutDir(he ? 'he' : 'en')}"><button type="button" class="a-rout-h" aria-expanded="${open}" aria-controls="${bodyId}">${CLOCK}<span class="nm">${esc(t('Automatic reminder', 'תזכורת אוטומטית'))}${name}</span><bdi class="t">${esc(clock)}</bdi>${CHEVRON}</button><div class="a-rout-b" id="${bodyId}"${open ? '' : ' hidden'}>${body}</div></div>`;
}

export function instructionHtml(text, { esc, link }) {
  const paragraphs = [];
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    let line = raw.trim();
    if (!line) continue;
    // A line that starts with the end of the previous sentence (after a link) gives that mark back to it.
    const mark = /^[.,;:]+(?=\s|$)/.exec(line)?.[0];
    if (mark && paragraphs.length) { const prev = paragraphs[paragraphs.length - 1], end = prev.filter((x) => !blank(x)).at(-1); if (!end?.url && !end?.chip) prev.push({ plain: mark }); line = line.slice(mark.length).trim(); if (!line) continue; }
    paragraphs.push([]); pushTokens(paragraphs, line);
  }
  return paragraphs.filter((p) => p.length).map((p) => `<p dir="auto">${p.map((piece) => piece.url ? `<span class="linkrow">${link(piece.url, esc(piece.url))}</span>`
    : piece.chip ? `<span class="chip" dir="ltr">${esc(piece.chip)}</span>` : esc(piece.plain)).join('').trim()}</p>`).join('');
}

export const reportRowsCss = `
#main .bot-feed .a-rep{max-width:68ch;text-align:start}
#main .bot-feed .a-title{font-size:17px;font-weight:500;margin:0 0 12px}
#main .bot-feed .a-rows{list-style:none;margin:0;padding:0;display:grid;gap:10px}
#main .bot-feed .a-rows li{display:grid;grid-template-columns:96px 1fr;gap:14px;align-items:baseline;font-size:16px;margin:0}
#main .bot-feed .a-rep.ltr .a-rows li{grid-template-columns:110px 1fr}
#main .bot-feed .a-rows .st{font-size:14px;font-weight:500;white-space:nowrap}
#main .bot-feed .st.ok{color:#8fb89a}#main .bot-feed .st.fail{color:#d99090}#main .bot-feed .st.next{color:#dcb875}#main .bot-feed .st.try{color:var(--q-mid,var(--muted))}
#main .bot-feed .linkrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
#main .bot-feed .linkrow .msg-link{font-family:var(--mono);font-size:13.5px;direction:ltr;word-break:break-all;white-space:normal;overflow:visible;text-overflow:clip;max-width:100%;display:inline}
#main .bot-feed .linkrow .link-copy{width:28px;min-width:28px;height:28px;min-height:28px;border:1px solid var(--q-line,var(--line));border-radius:7px}
#main .bot-feed .chip{display:inline-block;font-family:var(--mono);font-size:.82em;background:var(--bg);border:1px solid var(--q-line,var(--line));border-radius:6px;padding:1px 7px;word-break:break-all;color:var(--q-mid,var(--muted))}
#main .bot-feed .a-rout{text-align:start;margin:0 0 22px;margin-inline-end:auto;max-width:62ch;width:100%;box-sizing:border-box;border:1px solid var(--q-line,var(--line));border-radius:12px;background:var(--surface-2,#1a1a1d);padding:12px 16px 14px}
#main .bot-feed .a-rout-h{display:flex;align-items:center;gap:8px;font-size:13.5px;color:var(--q-faint,var(--muted));margin:0 0 8px}
#main .bot-feed .a-rout-h svg{width:15px;height:15px;flex:none}
#main .bot-feed .a-rout-h .t{margin-inline-start:auto;white-space:nowrap}
#main .bot-feed .a-rout p{margin:0 0 8px;font-size:15px;color:var(--q-mid,var(--muted));overflow-wrap:anywhere}
#main .bot-feed .a-rout p:last-child{margin:0}
#main .bot-feed .a-rout{padding:0;background:none}
#main .bot-feed .a-rout-h{width:100%;margin:0;border:0;background:none;padding:9px 14px;font:inherit;font-size:14.5px;color:var(--q-mid,var(--muted));cursor:pointer;text-align:start;border-radius:12px}
#main .bot-feed .a-rout-h:hover{background:var(--surface-2,#1a1a1d)}
#main .bot-feed .a-rout-h .nm b{color:var(--text);font-weight:500}
#main .bot-feed .a-rout-h .t{font-size:13.5px;color:var(--q-faint,var(--muted))}
#main .bot-feed .a-rout-h .chev{transition:transform .15s ease}
#main .bot-feed .a-rout.open .a-rout-h{background:var(--surface-2,#1a1a1d);border-radius:12px 12px 0 0}
#main .bot-feed .a-rout.open .a-rout-h .chev{transform:rotate(180deg)}
#main .bot-feed .a-rout-b{border-top:1px solid var(--q-line,var(--line));background:var(--surface-2,#1a1a1d);border-radius:0 0 12px 12px;padding:14px 16px 16px}
#main .bot-feed .a-rout-kv{display:grid;grid-template-columns:120px 1fr;gap:10px 16px;margin:0;font-size:15.5px}
#main .bot-feed .a-rout-kv dt{color:var(--q-faint,var(--muted));font-size:13.5px;padding-top:2px}
#main .bot-feed .a-rout-kv dd{margin:0;overflow-wrap:anywhere}
#main .bot-feed .a-rout-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
#main .bot-feed .a-rout-note{font-size:13.5px;color:var(--q-faint,var(--muted))}
#main .bot-feed .a-rout .orig{margin-top:14px;border-top:1px solid var(--q-line,var(--line));padding-top:10px}
#main .bot-feed .a-rout .orig summary{font-size:13.5px;color:var(--q-faint,var(--muted));cursor:pointer}
#main .bot-feed .a-rout .orig div{text-align:left;margin-top:8px}
@media(max-width:640px){#main .bot-feed .a-rout-kv{grid-template-columns:1fr;gap:2px 0}#main .bot-feed .a-rout-kv dd{margin-bottom:10px}}
#main .bot-feed .msg>.bubble .a-rows{padding:0}
#main .bot-feed .msg>.bubble .a-rows li{margin:0;padding:0}
@media(max-width:640px){#main .bot-feed .a-rows li,#main .bot-feed .a-rep.ltr .a-rows li{grid-template-columns:1fr;gap:2px}}
`;

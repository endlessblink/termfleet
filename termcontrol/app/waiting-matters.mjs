// S2.161 design C (Noam's button, 7 Dec 2026 10:35; docs/design/system-notices-2026-12-06/after-c.html). Everything that waits
// for him in a bot chat is ONE list of matters, and this file is its only reader: the chat line above the message box, the
// one-at-a-time sheet, its "1 מתוך N" and the bots list (bots.summary().waitingCount) all count the same list.
// Group, then count: helpers waiting on the same question are one matter, his held messages are one matter, every ordinary
// bot question is one matter of its own. Order is the order of "הבא": helpers (they block work), his held messages, questions.
// Pure functions over saved chat rows: nothing here reads or writes the record, so what the bot is given never changes.

const words = (he, en, hb) => (he ? hb : en);
const plain = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const answeredBy = (m, rows) => ['answered', 'dismissed'].includes(m.questionResolution?.state)
  || rows.some((x) => x?.role === 'operator' && x.answerTo === m.id && x.deleted?.cancelled !== true);

/** A terminal's question still open for him, from the saved row alone (`done`: ids this screen already answered). */
export const liveAsk = (m, done = null) => m?.role === 'terminal-ask' && !m.settled && !m.terminalClosed && m.promptState !== 'unknown'
  && !m.repeated && !(done && done.has(m.id));
/** A bot question card (his held messages included) still open for him. */
export const openQuestion = (m, rows) => m?.role === 'bot' && Boolean(m.question) && !m.withdrawn && !m.duplicate && !m.repeated && !answeredBy(m, rows);
const isHeld = (m) => Boolean(m?.ownerHold);
/** The start question a fresh helper asks ("Trust this folder?"): approving it lets the helper begin. */
export const startAsk = (m) => /\btrust\b.*\b(?:folder|files|directory|workspace|project)\b|\bdo you trust\b/i.test(String(m?.text || ''));
// Only helpers asking the same START question are one matter; any other terminal question is its own matter and opens as its card.
const askKey = (m) => (startAsk(m) ? `start|${(m.options || []).map((o) => o.key).join(',')}` : `ask|${m.id}`);
/** A matter the two buttons cannot express: it opens as its existing approved card inside the sheet (manager decision A, 7 Dec). */
export const opensAsCard = (matter) => matter?.kind === 'question' || (matter?.kind === 'helpers' && !matter.start);

/** Every matter that waits for him, grouped, in the order "הבא" walks them. */
export function waitingMatters(rows, { done = null } = {}) {
  const list = Array.isArray(rows) ? rows : [], helpers = new Map(), held = [], questions = [], seen = new Set();
  for (const m of list) {
    if (!m?.id || seen.has(m.id)) continue;
    seen.add(m.id);
    if (liveAsk(m, done)) { const key = askKey(m); if (!helpers.has(key)) helpers.set(key, []); helpers.get(key).push(m); }
    else if (openQuestion(m, list)) (isHeld(m) ? held : questions).push(m);
  }
  return [
    ...[...helpers.values()].map((group) => ({ kind: 'helpers', start: startAsk(group[0]), rows: group })),
    ...(held.length ? [{ kind: 'held', rows: held }] : []),
    ...questions.map((m) => ({ kind: 'question', rows: [m] })),
  ];
}
export const waitingCount = (rows) => waitingMatters(rows).length;
/** One item per matter for the lists outside the chat (the bots list and "מחכה לך"): the same count, the same sentence. */
export const waitingItems = (rows, { he = true } = {}) => waitingMatters(rows).map((m) => ({ id: m.rows[0].id, kind: m.kind, text: matterView(m, { he }).say,
  panes: m.kind === 'helpers' ? m.rows.map((r) => r.pane).filter(Boolean) : [] }));

/** A row that is drawn only in the one home (or covered by the line his answer left), never again in the conversation. */
export function timelineHidden(m, rows) {
  if (!m) return false;
  if (m.role === 'reminder') return true; // a reminder repeats what the home already says
  if (m.role === 'event' && /^Your terminal agent for "[\s\S]*?" is waiting for Noam/.test(String(m.text || ''))) return true; // so does this note to the bot
  if (liveAsk(m)) return true;
  const list = Array.isArray(rows) ? rows : [];
  // His answer to a held-message card is said by the line it leaves ("שלחת לבוט: …", "5 ההודעות הישנות בוטלו"), never again as
  // his own bubble with the card's frozen label ("No, drop it").
  if (m.role === 'operator' && m.answerTo && list.some((x) => x?.id === m.answerTo && x.ownerHold)) return true;
  if (m.role === 'bot' && m.question && !m.text) {
    if (openQuestion(m, list)) return true;
    if (isHeld(m) && list.some((x) => x?.role === 'note' && (x.heldOutcomeFor === m.id || x.heldAll?.cards?.includes(m.id)))) return true;
  }
  return false;
}

/** The short name of a helper: what it was asked, never its whole brief. */
export const helperName = (m) => {
  if (m?.cardName) return plain(m.cardName).slice(0, 60);
  let w = plain(m?.label).replace(/^[\p{L}]+\s*:\s*/u, '').replace(/^["“„']+/, '').split(/["”]|[.;:(\n]/)[0].trim();
  if (w.length > 40) w = `${w.slice(0, 40).replace(/\s+\S*$/, '')}…`;
  return w;
};
export const heldWords = (m) => plain(m?.ownerHold?.words || /"([\s\S]*)"/.exec(String(m?.question?.text || ''))?.[1] || '');
/** The answer that approves a start question: its first option that is not "back", "no" or "stop". */
export const goOption = (m) => (m.options || []).find((o) => o.key !== 'stop' && !/\b(?:back|no|deny|reject|cancel|exit|quit|stop)\b/i.test(String(o.label))) || (m.options || [])[0] || null;
const rewritten = (m) => { const rw = m.rewrite, options = m.options || []; return rw && typeof rw.text === 'string' && Array.isArray(rw.options) && rw.options.length === options.length && rw.options.every((o, i) => o?.key === options[i]?.key) ? rw : null; };
const stopRow = (m, he, name) => ({ text: name(m), buttons: (m.options || []).some((o) => o.key === 'stop') ? [{ attr: `data-wm-stop="${m.id}"`, label: words(he, 'Stop', 'לעצור') }] : [] });

/** What a matter says and which two (or more) answers it offers. */
export function matterView(matter, { he = true, name = helperName } = {}) {
  const n = matter.rows.length, first = matter.rows[0];
  if (matter.kind === 'helpers' && matter.start) return {
    say: n === 1 ? words(he, 'A helper is waiting for your approval to start', 'עוזר מחכה לאישור שלך כדי להתחיל')
      : words(he, `${n} helpers are waiting for your approval to start`, `${n} עוזרים מחכים לאישור שלך כדי להתחיל`),
    buttons: [{ go: true, attr: 'data-wm-go', label: n === 1 ? words(he, 'Approve', 'לאשר') : n === 2 ? words(he, 'Approve both', 'לאשר לשניהם') : words(he, 'Approve all', 'לאשר לכולם') },
      { attr: 'data-wm-later', label: words(he, 'Not now', 'לא עכשיו') }],
    more: matter.rows.map((m) => stopRow(m, he, name)),
  };
  if (matter.kind === 'helpers') {
    const rw = rewritten(first), all = first.options || [];
    return {
      say: rw ? plain(rw.text) : n === 1 ? words(he, 'A helper is asking you a question', 'עוזר שואל אותך שאלה') : words(he, `${n} helpers are asking you the same question`, `${n} עוזרים שואלים אותך את אותה שאלה`),
      buttons: all.filter((o) => o.key !== 'stop').map((o, i) => ({ go: i === 0, attr: `data-wm-key="${o.key}"`, label: rw ? rw.options[all.indexOf(o)].label : o.label })),
      more: [...(rw ? [] : [{ text: plain(first.text), buttons: [] }]), ...matter.rows.map((m) => stopRow(m, he, name))],
    };
  }
  if (matter.kind === 'held') return {
    say: n === 1 ? words(he, 'An old message of yours was not sent to the bot', 'הודעה ישנה שלך לא נשלחה לבוט') : words(he, `${n} old messages of yours were not sent to the bot`, `${n} הודעות ישנות שלך לא נשלחו לבוט`),
    buttons: [{ go: true, attr: 'data-wm-held="send"', label: n === 1 ? words(he, 'Send it', 'לשלוח') : words(he, 'Send them all', 'לשלוח את כולן') },
      { attr: 'data-wm-held="drop"', label: n === 1 ? words(he, 'Drop it', 'לבטל') : words(he, 'Drop them all', 'לבטל את כולן') }],
    more: n === 1 ? [{ text: heldWords(first), buttons: [] }] : matter.rows.map((m) => ({ text: heldWords(m), buttons: [{ attr: `data-wm-held-one="send" data-wm-card="${m.id}"`, label: words(he, 'Send', 'לשלוח') }, { attr: `data-wm-held-one="drop" data-wm-card="${m.id}"`, label: words(he, 'Drop', 'לבטל') }] })),
  };
  const q = first.question;
  // Answers that are things to look at keep their links (Noam 24 Oct: "שתמיד יהיה לינק עם אופציות"), behind "פרטים".
  const links = [...(q.link ? [{ text: words(he, 'Open to compare', 'לפתוח להשוואה'), href: q.link, buttons: [] }] : []),
    ...(q.options || []).map((o, i) => (q.optionLinks?.[i] ? { text: words(he, `Open ${o}`, `לפתוח את ${o}`), href: q.optionLinks[i], buttons: [] } : null)).filter(Boolean)];
  return { say: plain(q.text), buttons: (q.options || []).map((o, i) => ({ go: q.recommended === i, attr: `data-wm-answer="${i}"`, label: o })), more: links };
}

/** At rest: the one quiet line above the message box. */
// `ids`: the rows of every matter it stands for (data only: which questions and prompts are listed, for jumps and checks).
export const restLineHtml = (n, { he = true, ids = [] } = {}) => `<button type="button" class="wm-rest" data-wm-open${ids.length ? ` data-wm-ids="${ids.map((s) => String(s).replace(/[^\w:.-]/g, '')).join(' ')}"` : ''}><span class="wm-dia" aria-hidden="true">◆</span><span>${n === 1 ? words(he, '1 waiting for you', '1 מחכה לך') : words(he, `${n} waiting for you`, `${n} מחכים לך`)}</span><span class="wm-chev" aria-hidden="true">‹</span></button>`;

/** Opened: ONE matter, its answers, and the small row "1 מתוך N · הבא › · פרטים · ✕". `why` replaces the sentence (a refused tap). */
// `card(matter)`: the existing card's HTML for a matter that opens as its card (opensAsCard); the screen draws and wires it as before.
// `dismiss`: removing a bot question is allowed here (the old questions list offered "Remove" and "Clear listed questions").
export function sheetHtml(list, index, { he = true, esc = (s) => String(s), details = false, name = helperName, why = '', card = null, dismiss = false } = {}) {
  const n = list.length, i = Math.min(Math.max(0, index), n - 1), view = matterView(list[i], { he, name }), last = i === n - 1;
  const asCard = opensAsCard(list[i]) && typeof card === 'function' ? card(list[i]) : null;
  const listed = ` data-wm-ids="${list.flatMap((m) => m.rows.map((r) => String(r.id).replace(/[^\w:.-]/g, ''))).join(' ')}"`;
  if (asCard) {
    const nav = n > 1 ? `<span class="wm-pos">${esc(words(he, `${i + 1} of ${n}`, `${i + 1} מתוך ${n}`))}</span><button type="button" data-wm-nav="${last ? i - 1 : i + 1}">${esc(last ? words(he, '‹ Back', '‹ הקודם') : words(he, 'Next ›', 'הבא ›'))}</button>` : '';
    return `<div class="wm-sheet wm-has-card" data-wm-index="${i}" data-wm-kind="${list[i].kind}"${listed} role="group" aria-label="${esc(words(he, 'Waiting for you', 'מחכה לך'))}">`
      + `<div class="wm-card">${asCard}</div>`
      + `<div class="wm-foot">${nav}${dismiss && list[i].kind === 'question' ? `<button type="button" data-question-remove="${esc(list[i].rows[0].id)}">${esc(words(he, 'Remove', 'להסיר'))}</button>${list.filter((m) => m.kind === 'question').length > 1 ? `<button type="button" data-questions-clear data-ids="${esc(list.filter((m) => m.kind === 'question').map((m) => m.rows[0].id).join(' '))}">${esc(words(he, 'Clear listed questions', 'להסיר את כל השאלות'))}</button>` : ''}` : ''}<button type="button" class="wm-x" data-wm-close aria-label="${esc(words(he, 'Close', 'סגירה'))}">✕</button></div></div>`;
  }
  const button = (b) => `<button type="button" ${b.attr}${b.go ? ' class="go"' : ''} dir="auto">${esc(b.label)}</button>`;
  const more = details && view.more.length ? `<div class="wm-more">${view.more.map((r) => `<div class="wm-old">${r.href ? `<a class="w" href="${esc(r.href)}" target="_blank" rel="noopener noreferrer" dir="auto">${esc(r.text)} ↗</a>` : `<span class="w" dir="auto">${esc(r.text)}</span>`}${r.buttons.map(button).join('')}</div>`).join('')}</div>` : '';
  const nav = n > 1 ? `<span class="wm-pos">${esc(words(he, `${i + 1} of ${n}`, `${i + 1} מתוך ${n}`))}</span><button type="button" data-wm-nav="${last ? i - 1 : i + 1}">${esc(last ? words(he, '‹ Back', '‹ הקודם') : words(he, 'Next ›', 'הבא ›'))}</button>` : '';
  const det = view.more.length ? `<button type="button" data-wm-details aria-expanded="${details}">${esc(details ? words(he, 'Less', 'פחות') : words(he, 'Details', 'פרטים'))}</button>` : '';
  return `<div class="wm-sheet" data-wm-index="${i}" data-wm-kind="${list[i].kind}"${listed} role="group" aria-label="${esc(words(he, 'Waiting for you', 'מחכה לך'))}">`
    + `<p class="wm-say" dir="auto">${esc(why || view.say)}</p>`
    + `<div class="wm-two">${view.buttons.map(button).join('')}</div>${more}`
    + `<div class="wm-foot">${nav}${det}<button type="button" class="wm-x" data-wm-close aria-label="${esc(words(he, 'Close', 'סגירה'))}">✕</button></div></div>`;
}

/** The mockup's look (after-c.html / chat.css), on the app's own colours. */
export const waitingHomeCss = `.wait-home{flex:1 0 100%;min-width:0;order:-1}.wait-home[hidden]{display:none}
.rs-count{font-size:13px;color:var(--waiting,var(--accent));font-variant-numeric:tabular-nums}
.bots-home .bot-row[data-waiting]::after{content:attr(data-waiting);display:block;width:auto;height:auto;border-radius:0;background:none;color:var(--waiting,var(--accent));font-size:13px;font-variant-numeric:tabular-nums}
.wm-sheet .wm-foot{position:sticky;bottom:-14px;background:var(--surface);padding-bottom:4px}
.wm-rest{display:flex;align-items:center;gap:8px;width:100%;background:none;border:0;border-bottom:1px solid var(--line);padding:11px 10px;font:inherit;font-size:14px;color:var(--text);cursor:pointer;text-align:start;min-height:44px}
.wm-dia{color:var(--waiting,var(--accent));font-size:9px}.wm-chev{margin-inline-start:auto;color:var(--muted);font-size:13px}
.wm-sheet{border-bottom:1px solid var(--line);padding:20px 10px 14px;max-height:min(62dvh,560px);overflow:auto;overscroll-behavior:contain}
.wm-sheet.wm-has-card{padding-top:10px}.wm-card>*{margin-top:0;margin-bottom:0}
.wm-say{font-size:18px;font-weight:500;line-height:1.4;margin:0 0 20px;text-wrap:balance;overflow-wrap:anywhere}
.wm-two{display:flex;gap:10px;flex-wrap:wrap}.wm-two button{flex:1 1 0;min-width:120px;min-height:48px;border-radius:11px;border:1px solid var(--line);background:var(--surface-2);color:var(--text);font:inherit;font-size:15.5px;font-weight:400}
.wm-two button.go{background:#1a1917;border-color:rgba(232,162,131,.52);color:#f0b49a}
.wm-two button:disabled{opacity:.55}
.wm-foot{display:flex;align-items:center;gap:18px;margin-top:18px;font-size:13px;color:var(--muted)}
.wm-foot button{background:none;border:0;padding:4px 0;font:inherit;font-size:13px;color:var(--muted);min-height:32px;cursor:pointer}
.wm-foot .wm-x{margin-inline-start:auto;font-size:16px;padding:0 4px}
.wm-more{margin-top:14px;border-top:1px dashed var(--line);padding-top:6px;max-height:min(40dvh,320px);overflow:auto}
.wm-old{display:flex;align-items:center;gap:8px;padding:9px 0;font-size:14px}
.wm-old .w{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wm-old a.w{color:var(--text)}
.wm-old button{background:none;border:1px solid var(--line);border-radius:8px;padding:5px 10px;font:inherit;font-size:13px;min-height:34px;flex:none;color:var(--text)}`;

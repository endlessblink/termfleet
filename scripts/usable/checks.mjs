// Universal checks for `npm run usable`. Every screen the run meets is read here, and each rule below is a
// failure on its own, whatever journey happened to be on that screen:
//   language   system text in English in his Hebrew chat
//   codes      internal codes, raw errors, file paths or commands shown to him
//   dead-ref   a line that tells him to press a button that is not on the screen
//   status     a "working" sign while nothing runs, or no sign while something runs
//   counts     two places on the screen give different numbers for what is waiting for him
//   crowded    more than one thing demanding his attention at once in a phone chat
// (A button that does nothing or answers with an error, and a message of his that gets no reply,
//  are checked where the run presses buttons and sends messages: see journeys.mjs.)

/** Runs inside the page. Reads what is on screen right now, the way he would see it. */
export function readScreen(his = []) {
  const inView = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) !== 0;
  };
  const blockOf = (el) => {
    let cur = el;
    while (cur && cur !== document.body && getComputedStyle(cur).display.startsWith('inline')) cur = cur.parentElement;
    return cur || el;
  };
  const skip = 'textarea, input, pre, code, script, style, svg, article.msg.user, [contenteditable=true]';
  const seen = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent.replace(/\s+/g, ' ').trim();
    if (!t || !n.parentElement || n.parentElement.closest(skip) || !inView(n.parentElement)) continue;
    const block = blockOf(n.parentElement);
    if (!seen.has(block)) seen.set(block, []);
    seen.get(block).push(t);
  }
  const lines = [];
  for (const [block, parts] of seen) {
    const text = parts.join(' ').replace(/\s+/g, ' ').trim();
    if (text.length < 2) continue;
    const kind = block.closest('article.msg.assistant') ? 'bot-answer' : block.closest('button, summary, [role=button]') ? 'button' : 'system';
    lines.push({ text: text.slice(0, 400), kind, cls: String(block.className || block.tagName).slice(0, 60) });
  }
  const hisSet = his.map((h) => String(h).replace(/\s+/g, ' ').trim()).filter(Boolean);
  const isHis = (t) => hisSet.some((h) => t.includes(h.slice(0, 40)) && t.length < h.length + 40);
  const buttons = [...document.querySelectorAll('button, summary, [role=button], a')]
    .filter(inView)
    .map((b) => ({ label: (String(b.innerText ?? b.textContent ?? "") || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(), disabled: !!b.disabled }));
  const num = (s) => { const m = String(s || '').match(/\d+/); return m ? Number(m[0]) : null; };
  // S2.161 design C: what waits for him is one line above the message box ("2 מחכים לך"); opened, its card says "1 מתוך 2".
  // The old questions line (.bot-unanswered) and pager (.bot-q-count) are read too, so an old screen is judged the same way.
  const restEl = document.querySelector('.wait-home:not([hidden]) .wm-rest'), stripText = restEl ? restEl.textContent : (document.querySelector('.bot-unanswered:not([hidden])')?.textContent || '');
  const strip = /שאלה אחת/.test(stripText) ? 1 : num(stripText);
  const pagerEl = document.querySelector('.wait-home:not([hidden]) .wm-pos') || document.querySelector('.bot-q-count');
  const pager = pagerEl && inView(pagerEl) ? num((String(pagerEl.textContent).match(/(?:מתוך|of)\s*(\d+)/) || [])[1]) : null;
  const tab = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'בוטים');
  const moreRow = [...document.querySelectorAll('summary')].find((s) => /עוד בקשות שמחכות/.test(String(s.textContent)));
  const waitingRows = [...document.querySelectorAll('button.waiting-row')].filter((b) => inView(b) && String(b.innerText ?? '').trim()).length;
  const demandSel = '.bot-question:not(.answered):not(.ended):not(.bot-q-done), .bot-error, .bot-reminder, .bot-needs-you, [class*=needs-you]';
  const demands = [...document.querySelectorAll(demandSel)].filter(inView).map((d) => String(d.textContent).replace(/\s+/g, ' ').trim().slice(0, 90));
  const busyEl = document.querySelector('.busyline');
  const pill = document.querySelector(".bot-model-pill")?.textContent || "";
  const sendAria = document.querySelector('button.send')?.getAttribute('aria-label') || '';
  return {
    url: location.href,
    lines: lines.filter((l) => !isHis(l.text)),
    buttons,
    counts: { tabBadge: tab ? num(String(tab.innerText ?? '')) : null, waitingRows, waitingMore: moreRow ? num(moreRow.textContent) : 0, onHome: !!tab && !location.hash.startsWith('#bot:') && !location.hash.startsWith('#terminal-') && [...document.querySelectorAll('h1,h2,h3,h4,div,span')].some((e) => e.children.length === 0 && String(e.textContent).trim() === 'מחכה לך' && inView(e)), strip, pager },
    demands,
    busy: { line: busyEl && !busyEl.classList.contains('idle') ? String(busyEl.textContent).trim() : '', pill, stop: /עצירה|stop/i.test(sendAria) },
    viewport: { w: innerWidth, h: innerHeight },
  };
}

const HEBREW = /[֐-׿]/g;
const LATIN = /[A-Za-z]/g;
// Names he knows that are written in Latin letters on purpose.
const NAMES = /\b(TermControl|TermFleet|Claude|Codex|GPT|Fable|Opus|Sonnet|Haiku|OpenCode|Income[- ]?Zen|no-childerns-story|RiseUp|riseup|moneytor|Doppler|doppler|https?:\/\/\S+|\d+(\.\d+)?)\b/g;
const CODES = [
  [/\b[a-z]+(?:_[a-z0-9]+)+\b/, 'an internal code name'],
  [/is not a function|undefined|\bnull\b|NaN|TypeError|ReferenceError/, 'a program crash text'],
  [/\b(?:API Error|Error:|overloaded_error|Failed to fetch|ECONN\w+|ENOENT|EACCES)/, 'a raw error'],
  [/(?:^|[\s"'(<`])\/(?:home|media|mnt|tmp|run|usr|etc)\/\S+/, 'a file path'],
  [/(?:Please run|יש להריץ|run)\s*[:`"]?\s*\/?(?:login|lean-ctx|npm|node|git|termfleet)\b|\/login\b/, 'a command he is told to run'],
  [/\b(?:TF|R|S\d)-\d{2,}\b|\bD-[0-9a-f]{8}\b|\[Reply contract\]|\(code -?\d{3,}\)/, 'an internal id'],
];
// A line that names a button: press "X", לחץ "X", tap X, use Retry ...
const NAMED_BUTTON = /(?:press|tap|use|click|לחץ|לחצו|ללחוץ|הקש|הקישו)\s+(?:on\s+|על\s+)?["“„'״]?([^"“”„'״.,:;!?\n]{2,24}?)["”'״]?(?=[\s.,:;!?]|$)/gi;

/**
 * Turns one screen reading into failures. `ctx`:
 *   { hebrew: true, phoneChat: bool, running: number|null (engines running for the bot on screen),
 *     waitingForBot: number|null (items the bridge lists for this bot) }
 * Returns [{ rule, text }] where text is one plain sentence of what he meets.
 */
export function judgeScreen(screen, ctx = {}) {
  const out = [];
  const add = (rule, text) => { if (!out.some((f) => f.rule === rule && f.text === text)) out.push({ rule, text }); };
  if (ctx.hebrew !== false) {
    for (const line of screen.lines) {
      const plain = line.text.replace(NAMES, ' ');
      const lat = (plain.match(LATIN) || []).length, heb = (plain.match(HEBREW) || []).length;
      const latWords = (plain.match(/[A-Za-z]{2,}/g) || []).length;
      if (latWords >= 3 && lat > heb) add('language', `English on his screen: "${line.text.slice(0, 120)}"`);
    }
  }
  for (const line of screen.lines) {
    for (const [re, what] of CODES) {
      const m = line.text.match(re);
      if (m) { add('codes', `${what} on his screen ("${m[0].slice(0, 40)}") in: "${line.text.slice(0, 110)}"`); break; }
    }
    for (const m of line.text.matchAll(NAMED_BUTTON)) {
      const label = m[1].trim();
      if (label.length < 2 || /^(the|a|an|on|את|על)$/i.test(label)) continue;
      const there = screen.buttons.some((b) => b.label && b.label.toLowerCase().includes(label.toLowerCase()));
      if (!there) add('dead-ref', `A line tells him to press "${label}", but no such button is on the screen: "${line.text.slice(0, 110)}"`);
    }
  }
  const c = screen.counts;
  if (c.onHome && c.tabBadge != null && c.tabBadge !== c.waitingRows + c.waitingMore)
    add('counts', `The bots tab says ${c.tabBadge} things wait for him, but the list under "מחכה לך" holds ${c.waitingRows + c.waitingMore}.`);
  if (c.strip != null && c.pager != null && c.strip !== c.pager)
    add('counts', `The chat says ${c.strip} questions wait for him, but the card counter says "1 מתוך ${c.pager}".`);
  if (ctx.waitingForBot != null && c.strip != null && c.strip !== ctx.waitingForBot)
    add('counts', `The chat says ${c.strip} questions wait for him, but the bot list holds ${ctx.waitingForBot} items for this bot.`);
  if (ctx.phoneChat && screen.demands.length > 1)
    add('crowded', `${screen.demands.length} things ask for his attention on one phone screen at once (${screen.demands.slice(0, 3).map((d) => `"${d.slice(0, 40)}"`).join(', ')}).`);
  if (ctx.running != null) {
    const claimsWork = !!screen.busy.line || screen.busy.stop || /מתחיל|חושב|עובד|בודק/.test(screen.busy.pill);
    if (ctx.running === 0 && claimsWork) add('status', `The chat says the bot is working ("${(screen.busy.line || screen.busy.pill || 'stop button').slice(0, 40)}") while nothing runs for it.`);
    if (ctx.running > 0 && !claimsWork) add('status', 'The bot is working, but the chat shows no sign of it.');
  }
  return out;
}

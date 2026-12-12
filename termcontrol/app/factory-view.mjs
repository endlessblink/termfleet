/**
 * The "Factory" conversation (Noam 2026-12-08, freeze exception "חריגה מההקפאה: כרטיס ישיר").
 *
 * Decisions the AI factory sends straight to Noam, drawn with the EXISTING bot question card (botQuestionHtml,
 * passed in): one button per option, the recommended mark, the link, "write my own". A tap is written to the
 * bridge's factory store (/api/factory/answer). No bot and no AI turn is involved; the factory reads the answer.
 */

/** A factory card as the message shape the existing question card draws. */
export function factoryCardMessage(card) {
  const text = card.text ? `${card.title}\n\n${card.text}` : card.title;
  const done = card.state === 'answered' || card.state === 'dismissed';
  return {
    id: card.id, role: 'bot', at: card.at,
    question: { text, options: card.options.map((o) => o.label), recommended: card.recommended ?? null, link: card.link || null },
    questionResolution: done ? { state: card.state, text: card.answer?.label || '' } : null,
  };
}

/** The list row that opens the conversation; empty when the factory never sent anything. */
export function factoryRowHtml(summary, { ui, esc }) {
  if (!summary || !summary.total) return '';
  const label = ui('Factory', 'מפעל');
  const line = summary.pending === 1 ? ui('1 decision waiting for you', 'החלטה אחת מחכה לך') : summary.pending ? ui(`${summary.pending} decisions waiting for you`, `${summary.pending} החלטות מחכות לך`) : ui('Nothing waiting', 'אין החלטות ממתינות');
  return `<button type="button" class="room-row factory-row" data-factory data-key="factory"><span class="room-icon" aria-hidden="true">◆</span><span class="room-copy"><span class="room-name" dir="auto">${esc(label)}</span><span class="room-last" dir="auto">${esc(line)}</span></span>${summary.pending ? `<span class="attention-count">${summary.pending}</span>` : ''}</button>`;
}

let summaryCache = null;
/** Pending/total counts for the list row; a failed read keeps the last answer. */
export async function factorySummary(fetchImpl = fetch) {
  try {
    const response = await fetchImpl('/api/factory/cards', { signal: AbortSignal.timeout(6000) });
    if (response.ok) { const data = await response.json(); summaryCache = { pending: data.pending || 0, total: (data.cards || []).length }; }
  } catch { /* keep the last summary */ }
  return summaryCache;
}
/**
 * For the list: never waits. Returns the kept summary at once (null before the first read) and refreshes it in the
 * background; when the counts change, onChange redraws the list. The list must not draw later because of the factory.
 */
let refreshing = null;
export function factorySummaryNow(onChange = () => {}, fetchImpl = fetch) {
  const before = JSON.stringify(summaryCache);
  refreshing ||= factorySummary(fetchImpl).finally(() => { refreshing = null; if (JSON.stringify(summaryCache) !== before) onChange(); });
  return summaryCache;
}

async function answer(body, fetchImpl) {
  const response = await fetchImpl('/api/factory/answer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 409) throw new Error(result.error || 'The answer was not saved.');
  return result;
}

/**
 * Draws the conversation into `main` and wires the cards. Returns render(), which the caller repeats on a timer.
 * deps: { main, title, sub, chatStatus, ui, esc, botQuestionHtml, note, isCurrent, fetchImpl }
 */
export async function mountFactoryView(deps) {
  const { main, title, sub, chatStatus, ui, esc, botQuestionHtml, note, isCurrent = () => true, fetchImpl = fetch } = deps;
  title.innerHTML = `<span class="room-icon head" aria-hidden="true">◆</span><bdi dir="auto">${esc(ui('Factory', 'מפעל'))}</bdi>`;
  sub.textContent = ui('Decisions from the AI factory', 'החלטות ממפעל ה-AI');
  chatStatus.innerHTML = '';
  let signature = '';
  const send = async (card, body, buttons) => {
    buttons.forEach((b) => { b.disabled = true; });
    try { await answer({ id: card.dataset.qid, ...body }, fetchImpl); signature = ''; await render(); }
    catch (error) { buttons.forEach((b) => { b.disabled = false; }); note(error.message || ui('That did not work.', 'זה לא הצליח.'), true); }
  };
  const wire = () => {
    const byId = new Map(lastCards.map((c) => [c.id, c]));
    main.querySelectorAll('.card-reply').forEach((b) => b.remove());   // no composer here to reply into
    main.querySelectorAll('.bot-question:not(.answered):not(.dismissed)').forEach((card) => {
      const data = byId.get(card.dataset.qid); if (!data) return;
      const all = [...card.querySelectorAll('button')];
      card.querySelectorAll('[data-answer]').forEach((b, i) => { b.onclick = () => { b.setAttribute('aria-pressed', 'true'); send(card, { value: data.options[i].value }, all); }; });
      const resolve = card.querySelector('[data-resolve-question]');
      if (resolve) resolve.onclick = () => send(card, { dismiss: true }, all);
      const own = card.querySelector('.bot-q-own:not([data-resolve-question])'), form = card.querySelector('.bot-q-write');
      if (!own || !form) return;
      const box = form.querySelector('textarea'), go = form.querySelector('[type=submit]');
      own.onclick = () => { form.hidden = false; own.hidden = true; own.setAttribute('aria-expanded', 'true'); box.focus(); };
      box.oninput = () => { go.disabled = !box.value.trim(); };
      box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
      form.onsubmit = (e) => { e.preventDefault(); const text = box.value.trim(); if (text) send(card, { value: 'own', text }, all); };
    });
  };
  let lastCards = [];
  const render = async () => {
    let data;
    try {
      const response = await fetchImpl('/api/factory/cards', { signal: AbortSignal.timeout(10000) });
      data = await response.json();
      if (!response.ok) throw new Error(data.error);
    } catch (error) {
      if (!isCurrent()) return;
      if (signature) { chatStatus.innerHTML = `<span class="connection-note" role="status">${ui('Reconnecting…', 'מתחבר מחדש…')}</span>`; return; }
      main.innerHTML = `<div class="empty">${esc(error.message || ui('Could not open the factory.', 'לא ניתן לפתוח את המפעל.'))}</div>`;
      return;
    }
    if (!isCurrent()) return;
    chatStatus.innerHTML = '';
    lastCards = data.cards || [];
    const messages = lastCards.map(factoryCardMessage);
    const html = messages.length ? messages.map((m) => botQuestionHtml(m, messages)).join('')
      : `<div class="empty">${ui('No decisions yet. When the factory needs you, its question shows up here.', 'עוד אין החלטות. כשהמפעל יצטרך אותך, השאלה תופיע כאן.')}</div>`;
    if (html === signature || main.querySelector('.bot-q-write:not([hidden])')) return;
    const atEnd = main.scrollHeight - main.scrollTop - main.clientHeight <= 80;
    signature = html;
    main.innerHTML = `<div class="bot-feed factory-feed">${html}</div>`;
    wire();
    if (atEnd || !main.dataset.factoryShown) { main.scrollTop = main.scrollHeight; main.dataset.factoryShown = '1'; }
  };
  main.innerHTML = document.getElementById('tf-loader')?.innerHTML || '';
  delete main.dataset.factoryShown;
  await render();
  return render;
}

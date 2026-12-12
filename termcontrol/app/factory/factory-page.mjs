/**
 * The phone's factory tab (Noam, 12 Dec 2026: the factory gets its own tab; design approved the same day).
 * Reads three things the bridge already serves: the factory's direct cards (/api/factory/cards), Watchpost's factory
 * questions and its floor (through /api/watchpost/request, so the Watchpost key stays on the computer).
 * A tap answers where the question came from. Nothing here starts or stops factory work.
 */
import { mountPhoneTabs } from '/app/phone-tabs.mjs';
import { factoryModel, projectMark } from './factory-model.mjs';

const main = document.getElementById('factory');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tabs = mountPhoneTabs(document.body, 'factory');

async function getJson(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  if (response.status === 401) { location.assign('/'); throw new Error('signed out'); }
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}
async function watchpost(method, path, body) {
  const reply = await getJson('/api/watchpost/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, path, body }) });
  if (reply.status < 200 || reply.status >= 300) throw new Error(String(reply.status || 'no answer'));
  return reply.body ? JSON.parse(reply.body) : {};
}
const settle = (p) => p.then((v) => v, () => null);

const mark = (project) => { const m = projectMark(project); return `<span class="fx-ic" style="background:${m.color}" aria-hidden="true">${esc(m.letter)}</span>`; };
const from = (c) => [c.project, c.task].filter(Boolean).map((v) => `<bdi>${esc(v)}</bdi>`).join(' · ');
const cardHtml = (c) => `<article class="fx-card" data-id="${esc(c.id)}" data-via="${c.via}">
  ${from(c) ? `<div class="fx-from">${from(c)}</div>` : ''}
  <div class="fx-q" dir="auto">${esc(c.title)}</div>${c.text ? `<div class="fx-why" dir="auto">${esc(c.text)}</div>` : ''}
  <div class="fx-opts">${c.options.map((o, i) => `<button type="button" data-value="${esc(o.value)}" class="${i === c.recommended ? 'rec' : ''}">${esc(o.label)}</button>`).join('')}</div></article>`;
const rowHtml = (r, side) => `<div class="fx-row">${mark(r.project)}<div class="fx-tx"><b dir="auto">${esc(r.title)}</b><i>${r.moving ? '<span class="dot working"></span>' : ''}${[r.project, r.text].filter(Boolean).map(esc).join(' · ')}</i></div>${side ? `<span class="fx-tm">${esc(side)}</span>` : ''}</div>`;

function whyLines(m) {
  const lines = [];
  if (!m.reached.floor) lines.push(['Watchpost לא עונה', 'אין מידע על עבודות במפעל']);
  else if (m.jobs.length) lines.push([m.jobs.length === 1 ? 'יש עבודה אחת בתור, והיא לא רצה' : `יש ${m.jobs.length} עבודות בתור, ואף אחת לא רצה`, 'אף אחד לא לוקח אותן לבנייה']);
  else lines.push(['אין עבודה בתור', 'לא נשלחה למפעל משימה חדשה']);
  if (m.reached.cards) lines.push(m.lastCard ? ['החלטה אחרונה הגיעה לטלפון', `${m.lastCard.getDate()}.${m.lastCard.getMonth() + 1}`] : ['אף פעם לא הגיעה ממנו החלטה לטלפון', 'שליחת ההחלטות לטלפון לא פעלה עד היום']);
  return lines;
}

function draw(m) {
  const head = `<header class="fx-head"><h1>מפעל</h1><span class="fx-state" role="status"><span class="dot ${m.state.kind}"></span>${esc(m.state.text)}</span></header>`;
  const parts = [];
  if (m.idle) {
    parts.push(`<div class="fx-empty"><b>המפעל לא עובד כרגע</b><p>${m.jobs.length ? 'שום עבודה לא רצה ואין החלטות בשבילך.' : 'אין עבודה בתור ואין החלטות בשבילך.'}</p></div>`);
    parts.push(`<section class="fx-sec"><h2><span>למה</span></h2>${whyLines(m).map(([a, b]) => `<div class="fx-row"><div class="fx-tx"><b>${esc(a)}</b><i>${esc(b)}</i></div></div>`).join('')}</section>`);
  }
  if (m.waiting.length) parts.push(`<section class="fx-sec"><h2><span>מחכה לך</span><em>${m.waiting.length}</em></h2>${m.waiting.map(cardHtml).join('')}</section>`);
  if (m.jobs.length) parts.push(`<section class="fx-sec"><h2><span>${m.jobs.some((j) => j.moving) ? 'בעבודה עכשיו' : 'ממתין'}</span></h2>${m.jobs.map((j) => rowHtml(j)).join('')}</section>`);
  if (m.doneToday.length) parts.push(`<section class="fx-sec"><h2><span>הסתיים ביממה האחרונה</span></h2>${m.doneToday.map((d) => rowHtml({ ...d, text: d.result }, d.time)).join('')}</section>`);
  return head + `<div class="fx-body">${parts.join('')}</div>`;
}

let last = '', model = null;
async function render() {
  const [cards, floor, decisions] = await Promise.all([
    settle(getJson('/api/factory/cards')), settle(watchpost('GET', '/api/factory/floor')), settle(watchpost('GET', '/api/decisions?state=pending')),
  ]);
  model = factoryModel({ cards, floor, decisions });
  const html = draw(model);
  main.removeAttribute('aria-busy');
  if (html === last) return;
  last = html; main.innerHTML = html; wire();
}

function wire() {
  main.querySelectorAll('.fx-card').forEach((card) => {
    const buttons = [...card.querySelectorAll('button')];
    buttons.forEach((b) => { b.onclick = async () => {
      buttons.forEach((x) => { x.disabled = true; });
      const { id, via } = card.dataset, value = b.dataset.value;
      try {
        if (via === 'watchpost') await watchpost('POST', `/api/decisions/${/^[\w:-]{1,80}$/.test(id) ? id : encodeURIComponent(id)}/answer`, { value, text: '' });
        else await getJson('/api/factory/answer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, value }) });
        last = ''; await render(); tabs.refresh?.();
      } catch {
        buttons.forEach((x) => { x.disabled = false; });
        const note = card.querySelector('.fx-note') || card.appendChild(Object.assign(document.createElement('p'), { className: 'fx-note' }));
        note.textContent = 'התשובה לא נשמרה. נסה שוב.';
      }
    }; });
  });
}

tabs.addEventListener('again', () => { main.scrollTo({ top: 0, behavior: 'smooth' }); render(); });
render();
setInterval(() => { if (document.visibilityState === 'visible') render(); }, 15000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(); });

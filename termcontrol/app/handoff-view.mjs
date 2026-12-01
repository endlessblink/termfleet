/** Keep the historical refusal text meaningful in both folded and standalone rows. */
export const failedStart = (row) => row?.role === 'handoff' && /^NOT started:/i.test(String(row.text || '').trim());

export function agentLabel(name) {
  const t = String(name ?? '').replace(/\s+/g, ' ').trim();
  return t && t.length <= 32 && t.split(' ').length <= 4 ? t : 'a terminal agent';
}

export function handoffLabel(row, ui) {
  if (failedStart(row)) return ui('Agent did not start', 'הסוכן לא התחיל');
  const label = agentLabel(row.to);
  return ui(`Handed to ${label}`, `הועבר אל ${label === 'a terminal agent' ? 'סוכן מסוף' : label}`);
}

export function handoffHtml(row, { ui, esc, count = 0 }) {
  const title = esc(String(row.text || '').slice(0, 300));
  const label = esc(handoffLabel(row, ui));
  if (failedStart(row)) return `<span class="bot-handoff" title="${title}" dir="auto"><b>${label}</b></span>`;
  return `<a class="bot-handoff" title="${title}" href="#${esc(row.pane || '')}" dir="auto">↪ <b>${label}${count ? esc(ui(` (${count} terminals)`, ` (${count} מסופים)`)) : ''}</b>${row.usual ? ` <span class="bot-handoff-usual">· ${esc(ui(`usually about ${row.usual.minutes} min`, `בדרך כלל כ־${row.usual.minutes} דקות`))}</span>` : ''}<span class="bot-handoff-live bot-handoff-usual" data-live-pane="${esc(row.pane || '')}"></span></a>`;
}

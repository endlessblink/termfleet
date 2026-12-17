// Q.51 H / Q.53 (17 Dec 2026): "Open new" is one sheet. The project picker sits on top; under it three rows, one tap
// each: בוט / צ'אט עם Claude או Codex / טרמינל. A bot opens the existing new-bot sheet; a terminal starts at once in the
// chosen project; a chat shows Claude or Codex and the first message, then the existing Start.
export const OPEN_KINDS = ['bot', 'chat', 'terminal'];

const words = (he) => ({
  bot: he ? 'בוט' : 'Bot',
  botDetail: he ? 'עוזר קבוע עם שיחה וזיכרון משלו' : 'A standing helper with its own chat and memory',
  chat: he ? "צ'אט עם Claude או Codex" : 'Chat with Claude or Codex',
  chatDetail: he ? 'סוכן שעובד בפרויקט שבחרת' : 'An agent working in the project you picked',
  terminal: he ? 'טרמינל' : 'Terminal',
  terminalDetail: he ? 'שורת פקודה רגילה בפרויקט שבחרת' : 'A plain command line in the project you picked',
});

export function openKindsHtml(he = true) {
  const w = words(he);
  const row = (kind) => `<button type="button" class="open-kind" data-kind="${kind}"><span class="open-kind-name">${w[kind]}</span><span class="open-kind-detail">${w[`${kind}Detail`]}</span></button>`;
  return `<div class="open-kinds" role="group" aria-label="${he ? 'מה לפתוח' : 'What to open'}">${OPEN_KINDS.map(row).join('')}</div>`;
}

/** Which agents the chat row offers: every catalog agent except the plain shell. */
export const chatProviders = (providers) => (providers || []).filter((p) => p?.id && p.id !== 'shell');
export const canOpenTerminal = (providers) => (providers || []).some((p) => p?.id === 'shell');

/**
 * Wires the three rows. `pick(kind)` decides what each tap does; the form shows the chat fields only for "chat".
 * Returns a function that marks rows unavailable (terminal needs a bridge that offers the plain shell).
 */
export function wireOpenKinds(form, pick) {
  form.dataset.kind = '';
  for (const button of form.querySelectorAll('.open-kind')) {
    button.onclick = () => {
      const kind = button.dataset.kind;
      form.querySelectorAll('.open-kind').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      form.dataset.kind = kind;
      pick(kind);
    };
  }
  return ({ terminal = true } = {}) => {
    const row = form.querySelector('.open-kind[data-kind="terminal"]');
    if (row) row.disabled = !terminal;
  };
}

// Q.51 F (17 Dec 2026): a plain shell opened on the phone is a real terminal, not chat bubbles: its own screen, full
// width, monospace, left to right; a quiet row of the keys a phone keyboard lacks; a "$" command line. Nothing here
// writes to the terminal: the keys and the line go through the composer's existing send paths.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const TERM_KEYS = [
  ['tab', 'Tab'],
  ['esc', 'Esc'],
  ['interrupt', 'Ctrl C'],
  ['up', '↑'],
  ['down', '↓'],
];

/** A pane that is a plain shell (started as "טרמינל"), not an agent. */
export function isPlainShell(pane) {
  return pane?.provider === 'shell';
}

/** Header words: "טרמינל · מריץ" while a command runs, else "טרמינל · פנוי". */
export function shellStateWords(pane, he = true) {
  const running = pane?.turn === 'working' || Boolean(pane?.shellCommand?.command && !pane?.shellCommand?.endedAt);
  if (pane?.alive === false || pane?.exited) return he ? 'טרמינל · נסגר' : 'Terminal · closed';
  return he ? `טרמינל · ${running ? 'מריץ' : 'פנוי'}` : `Terminal · ${running ? 'running' : 'free'}`;
}

/** The screen itself. Trailing blanks go; the text is never re-flowed or turned into chat. */
export function terminalViewHtml(screen, he = true) {
  const text = String(screen || '').replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
  return `<section class="term-view" dir="ltr" aria-label="${he ? 'מסך הטרמינל' : 'Terminal screen'}"><pre class="term-screen">${text ? esc(text) : ''}</pre>${text ? '' : `<p class="term-empty" dir="auto">${he ? 'המסך ריק עדיין.' : 'Nothing on the screen yet.'}</p>`}</section>`;
}

/** The key row, drawn inside the composer so the composer's own [data-key] sender handles each tap. */
export function termKeysHtml() {
  return `<div class="term-keys" hidden role="group" aria-label="Terminal keys" dir="ltr">${TERM_KEYS.map(([key, label]) => `<button type="button" data-key="${key}" aria-label="${esc(label)}">${esc(label)}</button>`).join('')}</div>`;
}

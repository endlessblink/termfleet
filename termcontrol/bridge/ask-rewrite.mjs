// TF-220 / R-35009: a terminal's question reaches Noam in his language. When a terminal question arrives, the bot is asked to end its
// reply with
//   [ask-rewrite: <ask id>]
//   <one short question in his language>
//   - <answer 1>
//   - <answer 2>
//   [/ask-rewrite]
// with exactly as many answers as the terminal offers, in the same order. The block leaves the chat text; the rewrite is stored on
// that terminal question with the terminal's own choice keys, so an answer still presses the real choice. Anything that does not fit
// (another ask id, another number of answers, an ask that already closed) is refused and changes nothing: the card keeps showing
// "a helper is asking" with "show as written". Pure.
import { replyParts } from '../app/reply-content.mjs';

const BLOCK = /\[ask-rewrite:\s*([^\]\n]{1,200})\]\s*\n([\s\S]*?)\n?\[\/ask-rewrite\][ \t]*\n?/gi;
const clip = (s, n) => String(s).replace(/\s+/g, ' ').trim().slice(0, n);

/** The rewrite blocks leave the reply text; each returns { askId, question, choices }. Code blocks are never touched. */
export function takeAskRewrite(text) {
  const rewrites = [];
  const out = replyParts(String(text || '')).map((part) => (part.code ? part.text : part.text.replace(BLOCK, (_hit, id, body) => {
    const lines = String(body).split('\n').map((l) => l.trim()).filter(Boolean);
    const question = clip(lines.filter((l) => !/^[-*•]\s+/.test(l)).join(' '), 300);
    const choices = lines.filter((l) => /^[-*•]\s+/.test(l)).map((l) => clip(l.replace(/^[-*•]\s+/, ''), 120)).filter(Boolean);
    if (question && choices.length) rewrites.push({ askId: clip(id, 200), question, choices });
    return '';
  }))).join('');
  return rewrites.length ? { text: out.replace(/\n{3,}/g, '\n\n').trim(), rewrites } : { text: String(text || ''), rewrites };
}

/** The row to change and its patch, or null when the rewrite does not fit an open terminal question exactly. */
export function askRewritePatch(rows, rewrite) {
  const row = [...(rows || [])].reverse().find((m) => m?.role === 'terminal-ask' && m.askId === rewrite?.askId);
  const options = Array.isArray(row?.options) ? row.options : [];
  if (!row || row.settled || row.terminalClosed || !options.length || options.length !== rewrite.choices?.length) return null;
  return { id: row.id, patch: { rewrite: { text: rewrite.question, options: options.map((o, i) => ({ key: o.key, label: rewrite.choices[i] })) } } };
}

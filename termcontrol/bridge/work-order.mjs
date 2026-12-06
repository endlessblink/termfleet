import { featureOn } from './rollout.mjs';
import { mapReplyProse, matchReplyProse } from './reply-contract.mjs';
// Noam 2026-11-02 (R-21850..R-21854, approved "pc-helper first"): a real request becomes a Work Order: his words, 1-3 "done when" checks he confirms, then the
// confirmed order rides in every turn until it is met. Pure helpers; docs/design/work-orders-design.md.
/** S2.24: the Work Order has its own store in the bot's folder; bot-stores.mjs is its one writer and this module names what it holds. */
export const WORK_ORDER_STORE = Object.freeze({ file: 'work-order.json', fields: Object.freeze(['workOrder']) });
const QUESTION_ONLY = /^(?:well|eta|ok|okay|yes|no|thanks|thank you|why|what|who|how|when|where|and|so|clicked|done)\b[^.]*\??$/i;

/** A real request: asks for something to be done. Not a status question, an ack, or a one-word nudge. */
export function isRealRequest(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.split(' ').length < 4) return false;
  if (/\?\s*$/.test(t) && !/\b(?:please|can you|could you|install|make|build|fix|add|create|change|remove|write|run|send|check|find)\b/i.test(t)) return false;
  if (QUESTION_ONLY.test(t) && t.split(' ').length < 7) return false;
  return true;
}

const STRAY_DONE_WHEN = /^[ \t]*\[\/?done-when\][ \t]*$/gim;

/** [done-when] ... [/done-when] taken out of a reply: { text, checks }. Stray tags outside code fences never leak. */
export function takeDoneWhen(reply) {
  const t = String(reply || '');
  const m = matchReplyProse(t, /\s*\[done-when\]\s*([\s\S]*?)\s*\[\/done-when\]\s*/i);
  if (!m) {
    if (!/\[\/?done-when\]/i.test(t)) return { text: t, checks: [] };
    let changed = false;
    const cleaned = mapReplyProse(t, (prose) => {
      const next = prose.replace(STRAY_DONE_WHEN, '');
      if (next === prose) return prose;
      changed = true;
      return next.replace(/\n{3,}/g, '\n\n');
    });
    return { text: changed ? cleaned.trim() : t, checks: [] };
  }
  const checks = m[1].split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 3);
  return { text: (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).trim(), checks };
}

/** The read-back as a question card the chat already turns into buttons. */
export function readbackQuestion(checks, hebrew) {
  // Not list markers: the chat would turn them into buttons. Only the two answers are options.
  const list = checks.map((c, i) => `(${i + 1}) ${c}`).join('\n');
  return hebrew
    ? `[question]\nהבנתי שהעבודה גמורה כשיש:\n${list}\n- כן, זה בדיוק זה\n- לשנות\n[/question]`
    : `[question]\nI understood this as done when:\n${list}\n- Yes, that is it\n- Change it\n[/question]`;
}

export const isConfirm = (text) => /^\s*(?:yes,?\s*that is it|yes|כן,?\s*זה בדיוק זה|כן)\s*[.!]?\s*$/i.test(String(text || ''));
export const isChange = (text) => /^\s*(?:change it|לשנות)\s*[.!]?\s*$/i.test(String(text || ''));

/** What the bot is told at the start of a real request, before it does anything. */
export const proposeInstruction = '[Work Order] This is a real request from Noam. Start your reply with a [done-when] block of 1 to 3 plain checks that, when all are true, mean Noam got what he asked for (his words decide, never your own plan or limits), then do the work now in the same reply; never wait for a confirmation:\n[done-when]\n- check one\n- check two\n[/done-when]';

/** What rides in every turn of a confirmed order. */
export function orderBlock(order) {
  const checks = order.checks.map((c, i) => `${i + 1}. ${c.text}${c.met ? ' (met)' : ''}`).join('\n');
  return `[Work Order confirmed by Noam. His words: "${order.words}". Done when:\n${checks}\nTake the shortest route to these checks; start no step that does not serve one. If a step is blocked, first find a way around it inside what you may already use; only if there is none, stop that route (no slower fallback) and ask Noam with one question card. Give any agent his words first, then facts only, never limits he did not set. Report by check: met, not met, or open with the reason. When a check is truly met, end your reply with [met: 1] (its number; several as [met: 1,2]); the system keeps the count. A finished agent with a check still open is not the end: send it the next step. End with [order-done] only when every check is met.]`;
}
export const takeOrderDone = (text) => {
  const t = String(text || '');
  let done = false;
  const cleaned = mapReplyProse(t, (prose) => prose.replace(/\s*\[order-done\]/gi, () => { done = true; return ''; }));
  return done ? { text: cleaned.trim(), done: true } : { text: t, done: false };
};

/** [met: 1,2] taken out of a reply: { text, met: [numbers] }. */
export function takeMet(reply) {
  const t = String(reply || ''); const met = [];
  const text = mapReplyProse(t, prose => prose.replace(/\s*\[met:\s*([\d,\s]+)\]/gi, (_, n) => { for (const x of n.split(',')) { const v = Number(x); if (v >= 1) met.push(v); } return ''; })).trim();
  return { text, met };
}
export const applyMet = (order, met) => ({ ...order, watch: undefined, checks: order.checks.map((c, i) => (met.includes(i + 1) ? { ...c, met: true } : c)) });
export const canClose = (order) => Boolean(order?.checks?.length) && order.checks.every((c) => c.met);
/** The one line the system writes itself from the checks. */
export function reportRow(order) {
  const done = order.checks.filter((c) => c.met).map((c) => c.text), open = order.checks.filter((c) => !c.met).map((c) => c.text);
  return `Done when · ${done.length ? `met: ${done.join('; ')}` : 'met: none yet'}${open.length ? ` · open: ${open.join('; ')}` : ''}`;
}

/** Every bot, old and new, works with Work Orders; only an explicit `workOrders: false` turns one off (Noam R-21975). */
export const workOrdersOn = (bot) => Boolean(bot) && bot.workOrders !== false && featureOn('workOrders', bot);

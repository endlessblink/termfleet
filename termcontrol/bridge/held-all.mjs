// S2.161 design C: his held messages are one matter with two answers, "לשלוח את כולן" / "לבטל את כולן". Each card is answered
// through the same door as his single tap (answerHeldOwner), in the order he wrote them, so "send" runs every message exactly
// once in that order and "drop" runs none; the group leaves ONE line in the chat instead of one per message.
import { answerHeldOwner } from './owner-request-admission.mjs';
import { waitingMatters } from '../app/waiting-matters.mjs';

const HEBREW = /[֐-׿]/;

/** Answers every open held-message card of this bot. choice: 'send' | 'drop'. `cards` (optional) limits it to the ones he saw. */
export function answerAllHeld(bots, id, choice, { cards = null } = {}) {
  if (!['send', 'drop'].includes(choice)) return { ok: false, error: 'Choose send or drop.' };
  const held = waitingMatters(bots.messages(id)).find((m) => m.kind === 'held')?.rows || [];
  const picked = (Array.isArray(cards) ? held.filter((c) => cards.includes(c.id)) : held)
    .sort((a, b) => Number(a.at) - Number(b.at));
  if (!picked.length) return { ok: true, count: 0 };
  const index = choice === 'send' ? 0 : 1;
  for (const card of picked) {
    const label = card.question?.options?.[index] || (choice === 'send' ? 'Yes, send it anyway' : 'No, drop it');
    answerHeldOwner(bots, id, card, { text: label, questionAnswer: { kind: 'choice', optionId: `${card.id}:${index}` } }, { quiet: true });
  }
  const he = picked.some((c) => HEBREW.test(String(c.ownerHold?.words || ''))) || bots.isHebrewChat?.(id) === true, n = picked.length;
  const text = choice === 'send'
    ? (he ? `${n} ההודעות הישנות נשלחו לבוט.` : `${n} old messages were sent to the bot.`)
    : (he ? `${n} ההודעות הישנות בוטלו ולא יישלחו.` : `${n} old messages were dropped and will not be sent.`);
  bots.append(id, { role: 'note', text, heldAll: { choice, cards: picked.map((c) => c.id) } });
  return { ok: true, count: n };
}

/** POST /api/bot/held/all { id, choice, cards? } */
export function heldAllRoute(bots, body) {
  const id = String(body?.id || '');
  if (!bots.read(id)) return { status: 404, body: { error: 'That bot no longer exists.' } };
  const result = answerAllHeld(bots, id, String(body?.choice || ''), { cards: Array.isArray(body?.cards) ? body.cards.map(String) : null });
  return { status: result.ok ? 200 : 400, body: result };
}

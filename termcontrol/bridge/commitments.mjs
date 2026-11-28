/**
 * A bot's stated next step is a stored commitment with an owner (E-25, his words R-36089: "זו בדיוק בעיה שטרמפליט אמור להיות מסוגל
 * לפתור בלעדיך. זה משהו מבני במערכת ששבור ברמה יסודית."). Completes D100 for the bot's own promises.
 *
 *   open  -> done       the bot closed it with [kept: <what it did or found>]; the evidence is kept on the row
 *         -> asked      the bot asked Noam one real question card about it; the card's id is kept on the row
 *         -> withdrawn  the bot gave it up with [dropped: <why>], or the bridge did after COMMITMENT_WAKES wakes (by: 'bridge')
 *
 * One place, one writer: the rows live in the bot's own chat record (role "commitment", never sent to the screen) and only this module
 * writes them. A commitment is created only from the reply contract's own [next: ..] line, never from prose. Its scope is the cause
 * of the turn that stated it (a routine, or his message), so a wake may do only what that cause may do; fixing what a routine depends
 * on, the routine included, is that routine's own job.
 */
import { chatStore } from './chat-store.mjs';

// One wake to do it, one to correct it or ask him. A wake is an ordinary turn (counted in the usage the app shows); the coach's turns
// average about 0.6M tokens, so a commitment costs at most about 1.2M before it is closed or withdrawn. It can never loop.
export const COMMITMENT_WAKES = 2;

const KEPT = /[ \t]*\[kept:\s*([^\]\n]*)\][ \t]*/gi, DROPPED = /[ \t]*\[dropped:\s*([^\]\n]*)\][ \t]*/gi;
const clean = (s, max = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The bot's closing lines leave the reply: [kept: ..] (done, with what it found) and [dropped: ..] (withdrawn, with why). */
export function takeCommitmentTags(text) {
  let kept = null, dropped = null;
  const out = String(text || '').replace(KEPT, (_m, s) => { kept = kept || clean(s); return ''; }).replace(DROPPED, (_m, s) => { dropped = dropped || clean(s); return ''; });
  return { text: kept || dropped ? out.replace(/\n{3,}/g, '\n\n').trim() : String(text || ''), kept, dropped };
}

/** The scope a turn's cause gives a commitment: a routine (by its id) or his message. Anything else cannot own one. */
export function scopeOf(cause, rows) {
  if (cause?.kind === 'routine') { const rid = (rows || []).findLast((r) => r.id === cause.of)?.routine?.id; return rid ? { kind: 'routine', routine: rid } : null; }
  if (cause?.kind === 'message' && cause.of) return { kind: 'message', of: cause.of };
  return null;
}
const sameScope = (a, b) => Boolean(a && b && a.kind === b.kind && (a.kind === 'routine' ? a.routine === b.routine : a.of === b.of));
export const isOpen = (c) => c?.role === 'commitment' && c.state === 'open';
const WAKE = /^\[Commitment ([\w-]+), wake (\d+) of \d+\]/;
export const wakeOf = (words) => WAKE.exec(String(words || ''))?.[1] || null;

export class Commitments {
  constructor(bots) { this.bots = bots; }
  rows(id) { return this.bots.messages(id).filter((m) => m.role === 'commitment'); }
  open(id) { return this.rows(id).filter(isOpen); }
  /** The open commitment a turn answers for: the one it was woken for, or the one open in the same scope. */
  target(id, { wake = null, scope = null } = {}) {
    const open = this.open(id);
    return (wake && open.find((c) => c.id === wake)) || (scope && open.filter((c) => sameScope(c.scope, scope)).at(-1)) || null;
  }
  /** One run of a routine, or one message of his, owns at most one commitment: every later turn the bridge adds under the same cause
   * (a follow-up, a work-order nudge, a correction) answers for that one and never opens another. So the cost of a run is bounded. */
  ofOrigin(id, origin) { return origin ? this.rows(id).filter((c) => c.origin === origin) : []; }
  create(id, { words, scope, origin = null, from = null }) {
    return this.bots.append(id, { role: 'commitment', state: 'open', owner: id, scope, origin, words: clean(words, 240), from, wakes: 0 });
  }
  change(id, rowId, patch) {
    let row = null;
    this.bots.withChatMutation(id, () => chatStore(this.bots.folder(id)).replace(rowId, (c) => (row = { ...c, ...patch, changedAt: this.bots.now() })));
    return row;
  }
  // closedBy: the chat row that ended it (the bot's closing reply, or its card). The one reader shows that row; a wake's reply that
  // ended nothing is a work step, never a second copy of the same update (manager, 28 Nov: "never two identical updates").
  done(id, c, evidence, closedBy = null) { return this.change(id, c.id, { state: 'done', evidence: clean(evidence), ...(closedBy ? { closedBy } : {}) }); }
  asked(id, c, card) { return this.change(id, c.id, { state: 'asked', card, closedBy: card }); }
  withdraw(id, c, reason, by = 'bot', closedBy = null) {
    const row = this.change(id, c.id, { state: 'withdrawn', reason: clean(reason), by, ...(closedBy ? { closedBy } : {}) });
    // No silent end (manager, 28 Nov): a promise the bridge had to give up is something he would have hit, so he is told, in the
    // language the bot stated it in, what it said it would do and that it was not done. Drawn as the chat's warning row.
    if (by === 'bridge') {
      const he = /[\u0590-\u05ff]/.test(c.words || '');
      this.bots.append(id, { role: 'stuck', commitment: c.id, text: he ? `הבוט אמר שיעשה: „${c.words}”. זה לא נעשה, והוא הפסיק לנסות.` : `The bot said it would: "${c.words}". It was not done, and it stopped trying.` });
    }
    return row;
  }
  /** The words of the next wake, or null when it has had all of them (then the bridge withdraws it). */
  wake(id, c) {
    const n = (c.wakes || 0) + 1;
    if (n > COMMITMENT_WAKES) return null;
    this.change(id, c.id, { wakes: n });
    const job = c.scope?.kind === 'routine' ? 'this routine\'s own job (the routine itself included: you may change it with termfleet-team routine edit)' : 'what his message asked';
    return `[Commitment ${c.id}, wake ${n} of ${COMMITMENT_WAKES}] You wrote that the next step is: "${c.words}". Do it now, within ${job}. `
      + 'Close it in your reply with exactly one of: [kept: <what you did or found, with the exact paths or links>]; one question card to Noam when only he can decide; or [dropped: <why it is no longer needed>].'
      + (n === COMMITMENT_WAKES ? ' This is the last wake: if it is still open after this reply, it is withdrawn and counted as not kept.' : '');
  }
  /** A wake's reply is marked with the commitment it answered (one stored fact; the reader decides from the commitment's state). */
  markWakeReply(id, replyId, commitmentId) {
    this.bots.withChatMutation(id, () => chatStore(this.bots.folder(id)).replace(replyId, (r) => ({ ...r, commitmentWake: commitmentId })));
  }
  /** The one reader's rule: a wake reply that is not the row that ended its commitment is drawn as a work step, not a message. */
  static quietWakeReplies(rows) {
    const ended = new Map(rows.filter((r) => r.role === 'commitment').map((c) => [c.id, c.closedBy || null]));
    return rows.map((r) => (r.role === 'bot' && r.commitmentWake && ended.has(r.commitmentWake) && ended.get(r.commitmentWake) !== r.id
      ? { ...r, role: 'activity', wakeReply: true } : r));
  }

  /** What the bot learned the last time it closed a commitment of this routine: the next run of the routine reads it. */
  learned(id, routineId) {
    return this.rows(id).findLast((c) => c.state === 'done' && c.evidence && c.scope?.kind === 'routine' && c.scope.routine === routineId)?.evidence || null;
  }
}

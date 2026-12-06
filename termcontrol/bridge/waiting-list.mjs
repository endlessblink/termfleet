/**
 * The waiting list: everything a bot still has to take into a turn. Each waiting message is ONE entry in that bot's chat with ONE state,
 * and this file is the only reader and the only writer of it. There is no other list: not a file, not a copy in memory, not a fingerprint.
 *
 *   open -> taken -> running -> answered     the turn it was put into ended
 *      \-> cancelled (he stopped or deleted it)   \-> moved (kept for Retry or a plan reset)      not-owed (with the reason)
 *                                             \-> held (its reply failed a check; one correction answers for it)
 *
 * `taken` is in a turn that has not reached the model, so after a restart it is open again. `running` reached the model: after a restart
 * it is answered when its reply is in the chat, and otherwise the turn was cut off. The words are kept only while they may be needed.
 */
import { handOffs, isOwed } from './hand-offs.mjs';
import { ownerHoldKind } from './owner-request-admission.mjs';

const LIVE = new Set(['open', 'taken', 'running']);
// TF-217: what a waiting entry is owed to, stored once when it is added and never recomputed. A turn may start work by it alone:
// his message (any of his open requests in that chat), a routine (its own job only), or nothing. Everything the bridge adds on its own
// (a follow-up of a reply, a recovery, a note) inherits the cause of the turn it continues; a helper's result inherits the cause the
// hand-off was started under, however long the helper ran.
const RANK = { none: 0, routine: 1, message: 2 };
export const NO_CAUSE = Object.freeze({ kind: 'none' });
/** A turn's cause: the strongest cause among the entries it took. */
export const turnCause = (entries) => (entries || []).map((e) => e?.cause).filter((c) => c && RANK[c.kind] != null).sort((a, b) => RANK[b.kind] - RANK[a.kind])[0] || NO_CAUSE;
// One record per fact (S1.7): whether an entry is owed a reply is stored once, when it is added. His message, a routine and a helper's
// result not yet reported to him owe one; every note the bridge adds by itself owes none. A correction of a held reply carries the
// held entries' debt, because the held reply never reached him. Entries from before this rule owe by where they came from.
export const owesReply = (e) => (e?.owes ? e.owes === 'reply' : Boolean(e?.of || e?.eventId));
const TERMINAL = /\bterminal-[0-9a-f]{8}(?:-[0-9a-f]{4,12}){4,}\b/;
export const waitingEntries = (rows) => (rows || []).filter((r) => r?.entry === 'waiting');
const eventKey = (bot, text) => Object.keys(bot?.helperEvents || {}).find((k) => bot.helperEvents[k].queueText === text) || null;

export class WaitingList {
  constructor(bots) { this.bots = bots; this.kept = new Map(); this.mine = new Set(); } // mine: in a turn of this process

  /** Every entry that is not over, in the order it is to be answered. Read once, and again after a change made here. */
  live(id) {
    if (this.kept.has(id)) return this.kept.get(id);
    const now = waitingEntries(this.bots.messages(id)).filter((e) => LIVE.has(e.state)).sort((a, b) => a.rank - b.rank);
    // Rows of the old queue file count as waiting until a start or a change here decides each of them; looking never writes.
    const old = this.oldRows(id);
    if (old.length && !this.moving) return [...now, ...old.map((words, i) => ({ id: null, state: 'open', words, rank: i + 1 }))];
    this.kept.set(id, now);
    return now;
  }
  oldRows(id) { const old = this.bots.read(id)?.queued; return Array.isArray(old) ? old.filter((w) => typeof w === 'string') : []; }
  /** Before any change. */
  ready(id) { if (this.kept.has(id) || this.moving || !Array.isArray(this.bots.read(id)?.queued)) return; this.moving = true; try { this.moveOld(id); } finally { this.moving = false; this.kept.delete(id); } }
  entries(id, states = ['open']) { return this.live(id).filter((e) => states.includes(e.state)); }
  ids(id, states) { return this.entries(id, states).map((e) => e.id); }

  /** The waiting texts. Changing this array changes the entries. */
  get(id) {
    const list = this.entries(id).map((e) => e.words), self = this, own = (name, value) => Object.defineProperty(list, name, { value, enumerable: false });
    own('push', (...texts) => { for (const t of texts) self.add(id, t); Array.prototype.push.apply(list, texts); return list.length; });
    own('unshift', (...texts) => { self.front(id, texts); Array.prototype.unshift.apply(list, texts); return list.length; });
    own('splice', (...args) => { const gone = Array.prototype.splice.apply(list, args); self.set(id, [...list]); return gone; });
    return list;
  }
  keys() { return this.bots.list().map((b) => b.id).filter((id) => this.entries(id).length)[Symbol.iterator](); }
  get size() { return [...this.keys()].length; }
  has(id) { return this.entries(id).length > 0; }
  delete(id) { this.kept.delete(id); }

  add(id, words, { of = null, rank = null, state = 'open', cause = null, owes = null, ...rest } = {}) {
    this.ready(id);
    const live = this.live(id), bot = this.bots.read(id);
    const message = of || [...(this.bots.handed || [])].findLast(([, h]) => h.bot === id && h.brain === words)?.[0] || null, event = eventKey(bot, words);
    const row = this.bots.append(id, { role: 'start-request', entry: 'waiting', text: '', state, words: String(words), rank: rank ?? Math.max(0, ...live.map((e) => e.rank)) + 1, ...(message ? { of: message } : {}), ...(event ? { eventId: event } : {}), cause: cause || this.causeOf(id, String(words), message, event, bot), owes: owes || this.owesOf(id, String(words), message, event, bot), ...rest });
    if (!row) throw new Error('The waiting message could not be saved.');
    this.kept.set(id, [...live, row].filter((e) => LIVE.has(e.state)).sort((a, b) => a.rank - b.rank));
    return row;
  }
  /** Read once, when the entry is added: from where it came. */
  causeOf(id, words, message, event, bot) {
    const bots = this.bots;
    if (message) { const r = bots.messages(id).findLast((x) => x.id === message); if (r?.role === 'operator') return { kind: r.origin === 'owner' ? 'message' : 'routine', of: message }; }
    const forOf = (test) => bots.handOffs.all(id).findLast((e) => e.for && test(e))?.for || null;
    const mark = /\[hand-off ([^\]\s]+)/.exec(words)?.[1];
    const pane = (event && bot?.helperEvents?.[event]?.identity?.paneId) || TERMINAL.exec(words)?.[0];
    return (mark && forOf((e) => e.id === mark)) || (pane && forOf((e) => e.pane === pane))
      || bots.running.get(id)?.cause || bots.lastCause?.get(id) || NO_CAUSE;
  }
  /** Read once, when the entry is added: his message or a routine owe a reply; a helper's result does until it was reported to him. */
  owesOf(id, words, message, event, bot) {
    if (message) return this.bots.messages(id).some((x) => x.id === message && x.role === 'operator') ? 'reply' : 'none';
    // Notes the bridge writes say so where they are written (wake, holdForCorrection). Anything else put back is his own words, and a
    // text that only looks like a note is never trusted to hide a reply.
    if (!event) return 'reply';
    // The bridge's own review of a result it already reported ("[Internal continuation review; helper event …]") owes nothing.
    if (!/^\[Event, not from Noam; helper event /.test(words)) return 'none';
    const pane = bot?.helperEvents?.[event]?.identity?.paneId, told = this.bots.handOffs.all(id).filter((e) => e.eventId === event || (pane && e.pane === pane)).at(-1);
    return told?.state === 'reported' ? 'none' : 'reply'; // TF-214: a second turn about a result he was already told owes nothing
  }
  /** Before everything that waits. What a turn took and gives back is the same entry again. */
  front(id, texts, { cause = null, owes = null } = {}) {
    this.ready(id);
    const back = this.inHand(id).slice();
    let rank = Math.min(1, ...this.live(id).map((e) => e.rank)) - texts.length;
    for (const words of texts) {
      const at = back.findIndex((e) => e.words === words), mine = at >= 0 ? back.splice(at, 1)[0] : null;
      if (mine) this.change(id, mine, 'open', { rank: rank++ }); else this.add(id, words, { rank: rank++, cause, owes });
    }
  }
  /** Make the list read exactly this: what is missing is cancelled, what is new is added, the order is kept. */
  set(id, texts) {
    this.ready(id);
    const open = this.entries(id).slice(), back = this.inHand(id).slice(), take = (from, words) => { const at = from.findIndex((e) => e.words === words); return at < 0 ? null : from.splice(at, 1)[0]; };
    const want = texts.map((words) => ({ words, entry: take(open, words) }));
    for (const e of open) this.change(id, e, 'cancelled');
    for (const w of want) if (!w.entry) w.back = take(back, w.words);
    let next = Infinity;
    for (const w of want.slice().reverse()) { w.rank = w.entry && w.entry.rank < next ? w.entry.rank : next === Infinity ? Math.max(0, ...this.live(id).map((e) => e.rank)) + want.length : next - 1; next = w.rank; }
    for (const w of want) {
      if (w.entry) { if (w.entry.rank !== w.rank) this.change(id, w.entry, 'open', { rank: w.rank }); }
      else if (w.back) this.change(id, w.back, 'open', { rank: w.rank });
      else this.add(id, w.words, { rank: w.rank });
    }
    return this;
  }

  change(id, entry, state, patch = {}) {
    const bots = this.bots;
    return bots.withChatMutation(id, () => {
      const { words, ...bare } = { ...entry, ...patch, state, changedAt: bots.now() };
      const next = LIVE.has(state) ? { ...bare, words } : bare; // an ended one keeps no words
      if (bots.chat(id).replace(entry.id, () => next) === false && bots.read(id)) throw new Error('The waiting message could not be saved.');
      this.kept.set(id, [...this.live(id).filter((e) => e.id !== entry.id), next].filter((e) => LIVE.has(e.state)).sort((a, b) => a.rank - b.rank));
      return next;
    });
  }
  /** End what waits and matches, whatever put it there. */
  close(id, test, state = 'answered', patch = {}) { this.ready(id); let n = 0; for (const e of this.entries(id).slice()) if (test(e)) { this.change(id, e, state, patch); n++; } return n; }

  /** Put these into the turn that starts now; then, once the turn is recorded, they are running. */
  take(id, texts) { this.ready(id); const left = this.entries(id).slice(), out = []; for (const words of texts) { const at = left.findIndex((e) => e.words === words); if (at >= 0) { const e = left.splice(at, 1)[0]; this.mine.add(e.id); out.push(this.change(id, e, 'taken')); } } return out; }
  /** What a turn of this process holds. What another process left is only for recover(). */
  inHand(id, states = ['taken', 'running']) { return this.entries(id, states).filter((e) => this.mine.has(e.id)); }
  /** A turn of a process that is gone. */
  leftBehind(id) { return this.entries(id, ['taken', 'running']).some((e) => !this.mine.has(e.id)); }
  run(id, turnAt, resumed = false) { for (const e of this.inHand(id, ['taken']).slice()) this.change(id, e, 'running', { turnAt, ...(resumed ? { resumed: true } : {}) }); }
  /**
   * A note to the bot about a terminal (still working, longer than usual, quiet, recovery) written after the work handed to that terminal
   * was over is not owed: nothing is said, it never reaches the model. A result (helper event) or a note carrying its hand-off is untouched.
   */
  settleAboutOver(id) {
    let n = 0;
    for (const e of this.entries(id).slice()) {
      const words = String(e.words || '');
      if (!words.startsWith('[Event, not from Noam]') || e.eventId || /\[hand-off [^\]]+\]/.test(words)) continue;
      const pane = /\bterminal-[0-9a-f]{8}(?:-[0-9a-f]{4,12}){4,}\b/.exec(words)?.[0];
      const ended = pane ? this.bots.handOffs.overAt(id, pane) : null;
      if (ended == null || !(Number(e.at) >= ended)) continue;
      this.change(id, e, 'not-owed', { reason: 'The terminal it is about had already finished its work.' }); n++;
    }
    return n;
  }
  /** Kept elsewhere for his Retry: no longer waiting. */
  // TF-263: a row that waits on HIS answer (a held-message card) is not the bot's work to retry. It stays open with its card,
  // so his tap still finds it; a pause used to sweep it aside and "send it anyway" then ran nothing.
  hold(id) { this.ready(id); const retried = (e) => ownerHoldKind(e) !== 'judgement'; const words = this.entries(id).filter(retried).map((e) => e.words); this.close(id, retried, 'moved'); this.finish(id, 'moved'); return words; }
  /** The turn is over, or what it held moved to Retry. */
  finish(id, state = 'answered') { for (const e of this.inHand(id).slice()) { if (e.executionId) continue; this.change(id, e, state); this.mine.delete(e.id); } }
  /** Whether the turn in hand owes a reply, and whether it is itself a correction of a held reply. */
  owed(id) { const took = this.inHand(id); return !took.length || took.some(owesReply); } // a turn with no entry in hand: shown, as before
  correcting(id) { return this.inHand(id).some((e) => e.correctionOf); }
  /** A reply of the turn in hand that was not shown (nothing owed it, nothing new): kept on its entries, in the record. */
  keepUnshown(id, text, why) { for (const e of this.inHand(id).slice()) this.change(id, e, e.state, { unshown: { text: String(text).slice(0, 4000), why, at: this.bots.now() } }); }
  /**
   * The reply of the turn in hand failed a check and was not shown. Its entries end `held`; one correction waits before everything,
   * owing what they owed, and keeps his words for Retry should the correction fail too. Returns the correction entry.
   */
  holdForCorrection(id, instruction, { stage = null } = {}) {
    this.ready(id);
    const took = this.inHand(id).slice(), owes = took.some(owesReply) ? 'reply' : 'none', words = took.map((e) => e.words).filter(Boolean);
    for (const e of took) { this.change(id, e, 'held'); this.mine.delete(e.id); }
    const rank = Math.min(1, ...this.live(id).map((e) => e.rank)) - 1;
    return this.add(id, instruction, { rank, cause: turnCause(took), owes, correctionOf: took.map((e) => e.id), ...(stage ? { correctionStage: stage } : {}), heldWords: words.join('\n\n').slice(0, 20_000) });
  }

  /**
   * After a restart, from the entries alone: what never reached the model is open again; what was answered is over. Returns the texts of
   * a turn that was cut off (its entries are over: the bridge puts one notice with them back).
   */
  reopen(id) { this.delete(id); this.ready(id); for (const e of this.entries(id, ['taken']).filter((x) => !this.mine.has(x.id) && !x.executionId)) this.change(id, e, 'open'); }
  recover(id, held = false) {
    const running = this.entries(id, ['running']).filter((e) => !this.mine.has(e.id) && !e.executionId);
    if (!running.length) return { cut: [], answered: false, cause: NO_CAUSE };
    const rows = this.bots.messages(id), answered = (e) => rows.some((r) => ['bot', 'error'].includes(r.role) && !r.side && r.kept !== true && r.answered === e.turnAt);
    const cut = running.filter((e) => !answered(e));
    for (const e of running) this.change(id, e, cut.includes(e) ? 'moved' : 'answered');
    // A turn about a helper's result is never replayed: it is kept for his Retry (holdHelperTurn).
    return { cut: held ? [] : cut.map((e) => e.words), resumed: cut.some((e) => e.resumed), answered: !cut.length, cause: turnCause(cut), owes: cut.some(owesReply) ? 'reply' : 'none' };
  }

  /** The list of before this rule (queue.json): each row becomes an entry once, owed or not by what the chat says. Nothing is asked of him. */
  moveOld(id) {
    const bots = this.bots, bot = bots.read(id), old = Array.isArray(bot?.queued) ? bot.queued : null;
    if (!old) return;
    bots.handOffs.settleOld(id); // which results are settled is known first
    const rows = bots.messages(id), done = new Set(waitingEntries(rows).filter((e) => Number.isInteger(e.oldRow)).map((e) => e.oldRow));
    const lastOwner = rows.findLast((r) => r.role === 'operator' && !r.deleted), answeredAfter = (r) => rows.slice(rows.indexOf(r) + 1).some((x) => (x.role === 'bot' && !x.side) || (x.role === 'operator' && x.origin === 'owner' && x.id !== r.id && rows.slice(rows.indexOf(x) + 1).some((y) => y.role === 'bot' && !y.side)));
    const claimed = new Set();
    old.forEach((words, i) => {
      if (done.has(i) || typeof words !== 'string') return;
      const event = eventKey(bot, words);
      let reason = null, of = null;
      if (/helper event [0-9a-f]{64}/.test(words.slice(0, 200)) || event) {
        const told = event && handOffs(rows).some((e) => e.eventId === event && !isOwed(e));
        if (!event || bot.helperEvents[event].state !== 'pending' || told) reason = 'The result it is about was settled.';
      } else {
        const row = rows.findLast((r) => r.role === 'operator' && r.text && !r.deleted && words.includes(r.text));
        of = row?.id || null;
        if (row ? claimed.has(row.id) : false) reason = 'The same message waits once.';
        else if (row ? answeredAfter(row) : /^\[[^\]]{3,60}\]/.test(words) || (lastOwner && answeredAfter(lastOwner))) reason = row ? 'The bot answered after this message.' : 'It belongs to a turn that is over.';
        if (row) claimed.add(row.id);
      }
      this.add(id, words, { oldRow: i, cause: NO_CAUSE, ...(of ? { of } : {}), ...(reason ? { state: 'not-owed', reason } : {}) });
    });
    for (const e of waitingEntries(bots.messages(id))) if (e.state === 'not-owed' && e.words) this.change(id, e, 'not-owed');
    const now = bots.read(id); delete now.queued; bots.write(now);
  }
}

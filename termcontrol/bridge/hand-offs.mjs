/**
 * A hand-off: work a bot gave to a terminal agent. Each is ONE entry in that bot's chat with ONE state, and this file is the only
 * reader and the only writer of it. A detector that sees a change writes it here, the first one wins, and everything that asks
 * "is it still open, did it finish, did he hear about it" asks here.
 *
 *   asked -> started -> working -> finished -> reported     the bot told him, and the entry names the message
 *        \-> refused (with the reason)      \-> lost        with a plain reason, and the bot says so once
 *
 * A hand-off that gives no sign of life, or whose result is not reported, for HAND_OFF_BOUND_MS becomes lost. Half an hour: longer
 * than the 20 minutes after which a silent agent is called stuck, so a slow tool call is not taken for a loss, and short enough that
 * he does not wait for nothing. A lost one that still finishes is finished, and then reported.
 */
export const HAND_OFF_BOUND_MS = Number(process.env.TERMFLEET_HAND_OFF_BOUND_MS) > 0 ? Number(process.env.TERMFLEET_HAND_OFF_BOUND_MS) : 30 * 60_000;
// The entry is kept in the hidden row kind of the start door, which the release before this one already hides: an undo draws nothing new.
export const HAND_OFF_STATES = ['asked', 'started', 'working', 'finished', 'reported', 'refused', 'lost'];
export const SETTLED_AT_START = "settled at the rule's start";
const IDLE_IS_FINISHED_MS = 2 * 60_000; // an idle agent that was never seen working
const OPEN = new Set(['asked', 'started', 'working']);
const MAY = { asked: ['started', 'working', 'finished', 'refused', 'lost'], started: ['working', 'finished', 'refused', 'lost'], working: ['finished', 'lost'], finished: ['reported', 'lost'], lost: ['finished', 'reported'], reported: [], refused: [] };

export const handOffs = (rows) => (rows || []).filter((r) => r?.entry === 'hand-off');
export const isOpen = (entry) => OPEN.has(entry?.state);
export const openHandOffs = (rows, pane = null) => handOffs(rows).filter((e) => isOpen(e) && (!pane || e.pane === pane));
/** Neither open nor waiting to be told: nothing more is owed. */
export const isOwed = (entry) => isOpen(entry) || entry?.state === 'finished';

const label = (task) => String(task || '').split(/[.\n]/)[0].replace(/\s+/g, ' ').trim().slice(0, 60);
/** What the bot says when a hand-off is lost: plain words, in his language, once. */
export function lostText(entry, ownerText = '') {
  const hebrew = /[֐-׿]/.test(ownerText), what = label(entry.task);
  if (entry.was === 'finished') return hebrew
    ? `הסוכן שעבד על "${what || 'המשימה'}" סיים, אבל לא הצלחתי לבדוק את התוצאה ולדווח לך. אם זה עדיין נחוץ, כתוב לי ואבדוק.`
    : `The agent working on "${what || 'the task'}" finished, but I could not check its result and report it to you. If you still need it, write to me and I will check.`;
  const gone = hebrew ? { ended: 'הטרמינל שלו נסגר', unread: 'הוא לא קרא את ההודעה', silent: 'אין ממנו סימן חיים' } : { ended: 'its terminal closed', unread: 'it never read the message', silent: 'there is no sign of life from it' };
  return hebrew
    ? `איבדתי את הסוכן שעבד על "${what || 'המשימה'}" לפני שקיבלתי תוצאה: ${gone[entry.cause] || gone.silent}. אני לא מחכה לו יותר. אם זה עדיין נחוץ, כתוב לי ואתחיל מחדש.`
    : `I lost the agent working on "${what || 'the task'}" before I got a result: ${gone[entry.cause] || gone.silent}. I am no longer waiting for it. If you still need it, write to me and I will start again.`;
}

/** The entries of one bot, kept in its chat. `bots` is the Bots instance that owns the chat. */
export class HandOffs {
  constructor(bots) { this.bots = bots; this.seen = new Map(); this.settledAtStart = new Set(); this.handedNow = new Map(); this.kept = new Map(); }

  /** Read once and kept until this writer changes one, or the next sweep reads them again. */
  all(id) { if (!this.kept.has(id)) this.kept.set(id, handOffs(this.bots.messages(id))); return this.kept.get(id); }
  open(id, pane = null) { return this.all(id).filter((e) => isOpen(e) && (!pane || e.pane === pane)); }
  owed(id) { return this.all(id).filter(isOwed); }

  begin(id, { state = 'started', pane = null, task = '', kind = 'new', startId = null, delivery = null, eventId = null, at = null, reason = null, quiet = false, ...rest }) {
    this.settleOld(id);
    return this.add(id, { state, pane, task, kind, startId, delivery, eventId, at, reason, quiet, ...rest });
  }
  add(id, { at = null, task = '', quiet = false, ...fields }) {
    const kept = Object.fromEntries(Object.entries({ ...fields, quiet: quiet || null }).filter(([, v]) => v !== null && v !== undefined));
    const row = this.bots.append(id, { role: 'start-request', entry: 'hand-off', text: '', task: String(task || '').replace(/\s+/g, ' ').trim().slice(0, 200), ...kept, ...(at ? { since: at } : {}) });
    this.kept.delete(id);
    return row;
  }

  /** One change of one entry. Returns the entry when this call made the change, null when it was already there or may not be. */
  set(id, entryId, state, patch = {}) {
    const bots = this.bots;
    this.kept.delete(id);
    return bots.withChatMutation(id, () => {
      const entry = this.all(id).findLast((e) => e.id === entryId);
      if (!entry || (state !== entry.state && !MAY[entry.state]?.includes(state))) return null;
      if (state === entry.state && !Object.entries(patch).some(([k, v]) => JSON.stringify(entry[k]) !== JSON.stringify(v))) return null;
      const next = { ...entry, ...patch, state, ...(state !== entry.state ? { was: entry.state, changedAt: bots.now() } : {}) };
      bots.chat(id).replace(entryId, () => next); this.kept.delete(id);
      return state === entry.state && !Object.keys(patch).length ? null : next;
    });
  }

  /** A detector saw this terminal end a turn: every open hand-off it carries is finished. Returns those this call finished. */
  finish(id, pane, { by, eventId = null, handed = false, before = Infinity } = {}) {
    const done = [];
    for (const e of this.all(id)) {
      if (by !== 'command' && this.bots.deliveries.awaited(id, e)) continue; // its message is not with that agent yet
      if (e.pane !== pane || !(isOpen(e) || (e.state === 'lost' && !e.quiet)) || Number(e.since || e.at) > before) continue;
      const next = this.set(id, e.id, 'finished', { by, ...(eventId ? { eventId } : {}), ...(handed ? { handed: true } : {}) });
      if (next) { done.push(next); if (handed) this.noteHanded(id, next.id); }
    }
    return done;
  }

  /** For status, a terminal's work is the hand-offs its agent actually received (TF-219). A start or send that was refused or lost
   * never reached it, and a send it has not received yet is not work there either. An entry the rule closed at its own start (old work
   * nobody saw end) says nothing about the work. */
  received(id, e) {
    if (e.reason === SETTLED_AT_START || e.state === 'refused') return false;
    return !(e.delivery && e.state === 'asked' && !this.bots.deliveries?.arrival(id, e.delivery)?.with);
  }
  /** The work this terminal received is over (finished, reported or lost) and nothing new is open there: when it ended, else null. */
  overAt(id, pane) {
    const here = this.all(id).filter((e) => e.pane === pane && this.received(id, e));
    if (!here.length || here.some(isOpen)) return null;
    const last = here.at(-1);
    return ['finished', 'reported', 'lost'].includes(last.state) ? Number(last.changedAt || last.at) || 0 : null;
  }
  /** Finished as seen on the terminal, and the bot has not been told to look. (A finish from the agent's own record is delivered by its event.) */
  unwoken(id, pane) { return this.all(id).filter((e) => e.pane === pane && e.state === 'finished' && !e.handed && !e.wokenAt && !e.eventId && !e.held && ['screen', 'idle', 'silent'].includes(e.by)); }

  /** He pressed Stop: nothing is said about this work any more, and what ends is only recorded. */
  stop(id) { for (const e of this.owed(id)) { if (e.state === 'finished') this.lose(id, e, { reason: 'Noam stopped this work.', quiet: true }); else this.set(id, e.id, e.state, { told: true, stopped: true }); } }

  /** The result is in front of the bot: its next answer is the report. */
  hand(id, test) {
    for (const e of this.all(id)) if (e.state === 'finished' && !e.handed && test(e)) { this.set(id, e.id, 'finished', { handed: true }); this.noteHanded(id, e.id); }
  }
  noteHanded(id, entryId) { const s = this.handedNow.get(id) || new Set(); s.add(entryId); this.handedNow.set(id, s); }
  /** The bot answered: what was in front of it is told. */
  reported(id, reportId) {
    if (!this.handedNow.has(id)) this.handedNow.set(id, new Set(this.all(id).filter((e) => e.state === 'finished' && e.handed).map((e) => e.id)));
    const waiting = this.handedNow.get(id);
    if (!waiting.size) return;
    this.handedNow.set(id, new Set());
    for (const entryId of waiting) this.set(id, entryId, 'reported', { reportId: reportId || null });
  }

  /** What was handed off before this rule, per bot and once: nothing is told, nothing of his is edited. */
  settleOld(id) {
    if (this.settledAtStart.has(id)) return 0;
    this.settledAtStart.add(id);
    const bots = this.bots;
    if (this.all(id).length) return 0;
    const now = bots.now(), bot = bots.read(id); let count = 0;
    const add = (fields) => { const old = Number.isFinite(fields.at) && fields.at > 0 && now - fields.at > HAND_OFF_BOUND_MS; if (old) count++; this.add(id, old ? { ...fields, state: 'lost', quiet: true, reason: SETTLED_AT_START } : fields); };
    const covered = new Set();
    bots.withChatMutation(id, () => { // one lock for all of them
    for (const h of bots.allHelpers(id)) if (h?.paneId && !h.ended) { covered.add(h.paneId); add({ state: h.reserved || h.sentAs ? 'asked' : 'started', pane: h.paneId, task: h.task, kind: h.followed ? 'follow' : 'new', at: Number(h.at) || null }); }
    for (const [eventId, event] of Object.entries(bot?.helperEvents || {})) if (['observed', 'pending'].includes(event.state) && event.identity?.kind === 'completion') add({ state: 'finished', pane: event.identity.paneId, kind: 'event', eventId, by: 'record', at: Number(event.at) || null });
    });
    return count;
  }

  /** The rule, run on every sweep: what is seen, what is finished, what is lost. `say` puts the bot's own message in its chat. */
  sweep(id, { panes = [], available = true, now = this.bots.now(), stateOf }) {
    this.settleOld(id);
    const bots = this.bots, bot = bots.read(id);
    if (!bot) return;
    this.endSettledResults(id, bot);
    for (const e of this.owed(id)) {
      const key = `${id}|${e.id}`, look = this.seen.get(key) || { at: now, idle: 0 };
      this.seen.set(key, look);
      if (isOpen(e)) {
        // While the terminal service is away nothing can be seen; the clock waits for it.
        if (!available || bots.deliveries.awaited(id, e)) { look.at = now; continue; } // an undelivered message has its own bound (deliveries.mjs)
        const state = e.pane ? stateOf(panes.find((p) => p.id === e.pane)) : 'closed';
        if (['working', 'waiting', 'idle'].includes(state)) look.at = now;
        if (state === 'working' && e.state !== 'working') this.set(id, e.id, 'working', { by: 'status' });
        look.idle = state === 'idle' ? look.idle || now : 0;
        if (now - look.at >= HAND_OFF_BOUND_MS) {
          const since = Number(e.since || e.at) || 0;
          const arrivedEvent = e.pane ? Object.entries(bot?.helperEvents || {}).find(([, ev]) =>
            ev?.identity?.kind === 'completion' && ev.identity.paneId === e.pane && (Number(ev.at) || 0) >= since
          ) : null;
          const arrivedObs = !arrivedEvent && e.pane ? bots.messages(id).find((m) =>
            m.helperObservation && m.from?.id === e.pane && (Number(m.at) || 0) >= since
          ) : null;
          if (arrivedEvent || arrivedObs) {
            const eventId = arrivedEvent ? arrivedEvent[0] : arrivedObs.helperObservation?.eventId || null;
            this.finish(id, e.pane, { by: 'record', eventId });
            continue;
          }
          if (e.state === 'asked' && !e.pane && bots.messages(id).some((m) =>
            m.role === 'bot' && !m.side && !m.handOffId && (Number(m.at) || 0) > since && (m.question || (m.media || []).length)
          )) {
            this.lose(id, e, { cause: 'silent', reason: 'Superseded by a later bot reply.', quiet: true });
            continue;
          }
          this.lose(id, e, { cause: e.state === 'asked' ? (e.kind === 'send' ? 'unread' : 'silent') : state === 'closed' ? 'ended' : 'silent', reason: state === 'closed' ? 'Its terminal ended before a result was seen.' : 'It gave no sign of life.' });
        }
      } else {
        // Its turn may be running, or wait for a plan or for his tap: that wait is already in front of him.
        if (bots.running.has(id) || bot.retry || bot.blocked || (bots.queues.get(id) || []).length) { look.at = now; continue; }
        if (now - look.at >= HAND_OFF_BOUND_MS) this.lose(id, e, { reason: 'It finished, but its result was not reported.' });
      }
    }
  }

  /**
   * E-27: a helper result settled here as lost ends in its own record too, the one the outside watcher reads. Left "pending" there,
   * it was reported as lost forever (fine-tuned, 7 Nov). Silent: settling it already decided that nobody is told.
   */
  endSettledResults(id, bot = this.bots.read(id)) {
    const settled = new Set(this.all(id).filter((e) => e.quiet && e.state === 'lost' && e.eventId).map((e) => e.eventId));
    let ended = false;
    for (const [key, event] of Object.entries(bot?.helperEvents || {})) {
      if (!settled.has(key) || !['observed', 'pending'].includes(event.state)) continue;
      Object.assign(event, { state: 'held', heldReason: 'hand-off settled lost', heldAt: this.bots.now() });
      ended = true;
    }
    if (ended) this.bots.writeHelperState(bot);
    return ended;
  }

  /** Idle for two minutes and never seen working: it did what it was asked while nobody looked. */
  idleLong(id, entry, now = this.bots.now()) { const look = this.seen.get(`${id}|${entry.id}`); return Boolean(look?.idle) && now - look.idle >= IDLE_IS_FINISHED_MS; }

  lose(id, entry, { cause = 'silent', reason, quiet = false }) {
    const lost = this.set(id, entry.id, 'lost', { cause, reason, ...(quiet ? { quiet: true } : {}) });
    if (!lost || quiet || entry.quiet || entry.told || lost.told) return lost;
    const owner = this.bots.messages(id).findLast((m) => m.role === 'operator' && m.origin !== 'system' && m.origin !== 'routine')?.text || '';
    // answered: 0 — a word about a lost agent answers none of his messages.
    const said = this.bots.append(id, { role: 'bot', text: lostText(lost, owner), answered: 0, handOffId: lost.id });
    if (said) this.set(id, lost.id, 'lost', { reportId: said.id });
    return lost;
  }

  /** A turn that may already have acted on a result is never replayed; he decides with Retry. */
  held(id) { this.settleRemovedHolds(id); return this.all(id).filter((e) => e.held).map((e) => ({ ...e.held, entryId: e.id })); }
  /** TF-221 (manager, 27 Nov): holds left by the publication-hold Retry rule, deleted on 26 Nov, are settled once per bot, quietly: no new
   * row, the result counts as told (each was reported in a later turn), and the held text stays on the entry. A hold whose text holds any
   * message of his is never settled here; it waits for his own tap. */
  settleRemovedHolds(id) {
    this.settledHolds ||= new Set();
    if (this.settledHolds.has(id)) return 0;
    this.settledHolds.add(id);
    const his = this.bots.messages(id).filter((m) => m.role === 'operator' && typeof m.text === 'string' && m.text.trim().length >= 8).map((m) => m.text.trim());
    let settled = 0;
    for (const e of this.all(id).filter((x) => x.held && /^Reply publication was held/.test(String(x.held.reason || '')))) {
      const text = String(e.held.text || '');
      if (his.some((words) => text.includes(words))) continue;
      if (this.set(id, e.id, e.state, { held: null, told: true, settledHold: { how: 'rule removed', reason: e.held.reason, at: e.held.at, text, settledAt: this.bots.now() } })) settled++;
    }
    return settled;
  }
  hold(id, held) {
    this.settleRemovedHolds(id);
    if (this.held(id).some((h) => h.text === held.text && JSON.stringify(h.eventIds) === JSON.stringify(held.eventIds))) return;
    const entry = this.all(id).find((e) => held.eventIds.includes(e.eventId)) || this.begin(id, { state: 'finished', kind: 'event', eventId: held.eventIds[0], by: 'record' });
    if (entry) this.set(id, entry.id, entry.state, { held, told: true });
  }
  release(id, entryId) { const e = this.all(id).find((x) => x.id === entryId); if (e) this.set(id, entryId, e.state === 'lost' ? 'finished' : e.state, { held: null }); }
}

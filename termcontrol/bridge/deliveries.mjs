/**
 * A delivery: one message a bot sent to a terminal agent (send, ask, follow-up, held). Each is ONE entry in that bot's chat with ONE
 * state, and this file is the only reader and the only writer of it. The command, the hold queue and the sweep only write into it.
 *
 *   asked -> held -> typed -> received      the receiver's OWN conversation record holds this message as its input
 *        \-> refused (with the reason)      \-> lost        not received within DELIVERY_BOUND_MS, or its terminal closed
 *                                           \-> unverified  that agent keeps no record: whether it read the message cannot be known
 *
 * Typed keys, a command that returned, or an agent that started some turn are never proof. The first writer wins, received and
 * refused are final; a lost one that is found in the receiver's record later becomes received. Half an hour, like a hand-off: long
 * enough for an agent that reads its input only after a long step, short enough that nobody waits for nothing.
 */
import os from 'node:os';
import path from 'node:path';
import { adapterFor } from './feed.mjs';
import { scanDeliveryReceipt, freshDeliveryReceipt } from './delivery-reconciliation.mjs';
import { SETTLED_AT_START } from './hand-offs.mjs';

export const DELIVERY_BOUND_MS = Number(process.env.TERMFLEET_DELIVERY_BOUND_MS) > 0 ? Number(process.env.TERMFLEET_DELIVERY_BOUND_MS) : 30 * 60_000;
const OPEN = new Set(['asked', 'held', 'typed']);
const MAY = { asked: ['held', 'typed', 'received', 'refused', 'lost', 'unverified'], held: ['typed', 'received', 'refused', 'lost', 'unverified'], typed: ['received', 'refused', 'lost', 'unverified'], lost: ['received'], received: [], refused: [], unverified: [] };
export const NOT_CHECKABLE = 'Typed in. This agent keeps no record of its own, so whether it read the message cannot be checked.';
const TAIL = 4 * 1024 * 1024;

/** Agents whose own conversation record can prove what they read. The others (OpenCode) keep none that can be checked. */
export const keepsRecord = (provider) => ['claude', 'codex'].includes(provider);
export const isWaiting = (e) => OPEN.has(e?.state);
/** With its agent: shown by that agent's record, or, where none is kept, as far as can be seen (it began a turn). */
export const withAgent = (e) => e?.state === 'received' || (e?.state === 'unverified' && e.turnStarted === true);
export const deliveries = (rows) => (rows || []).filter((r) => r?.entry === 'delivery');
export const validDelivery = (value) => typeof value === 'string' && /^D-[0-9a-f]{8}$/.test(value);
const word = (value, n) => (typeof value === 'string' && value ? value.replace(/\s+/g, ' ').trim().slice(0, n) : null);

/** Does the receiver's own record hold this message as input it read? */
/** TermFleet's own child-task store, where a closed card's message is handed over as a file. */
export const childTaskStore = (env = process.env) => path.join(env.XDG_DATA_HOME?.trim() || path.join(os.homedir(), '.local', 'share'), 'terminal-workspace', 'child-tasks');

export function receiverProof(entry, pane = null, { transcriptPath = (p) => adapterFor(p)?.transcriptPath(p), fresh = freshDeliveryReceipt, now = Date.now() } = {}) {
  const provider = entry.provider || pane?.provider, since = Number(entry.since || entry.at) || 0;
  if (!keepsRecord(provider) || !validDelivery(entry.delivery)) return null;
  let mapped = false;
  for (const sessionId of new Set([pane?.sessionId, entry.sessionId].filter(Boolean))) {
    let file = null; try { file = transcriptPath({ ...(pane || {}), id: entry.pane, cwd: pane?.cwd || entry.cwd, provider, sessionId }); } catch { file = null; }
    if (!file) continue;
    mapped = true;
    const proof = scanDeliveryReceipt({ file, provider, sessionId, delivery: entry.delivery, since, now, bytes: TAIL,
      ...(entry.taskFile ? { taskFile: entry.taskFile, taskDigest: entry.taskDigest, taskStore: childTaskStore() } : {}) });
    if (proof) return proof;
  }
  // No conversation is linked to this terminal: the mark is random and was typed into it alone, so the record that has it as input is its own.
  return mapped ? null : fresh({ provider, delivery: entry.delivery, since, now, cwd: pane?.cwd || entry.cwd || null });
}

/** The entries of one bot, kept in its chat. `bots` is the Bots instance that owns the chat. */
export class Deliveries {
  constructor(bots) { this.bots = bots; this.kept = new Map(); this.seen = new Map(); this.settledAtStart = new Set(); }

  all(id) { if (!this.kept.has(id)) this.kept.set(id, deliveries(this.bots.messages(id))); return this.kept.get(id); }
  get(id, delivery) { return this.all(id).findLast((e) => e.delivery === delivery) || null; }
  received(id, { pane = null, since = 0 } = {}) { return this.all(id).filter((e) => withAgent(e) && (!pane || e.pane === pane) && Number(e.receivedAt || e.changedAt || e.at) >= since); }
  /** The message reached its agent, as far as that agent can show it. */
  proven(id, delivery) { const e = this.get(id, delivery); return Boolean(e) && (e.state === 'received' || (!keepsRecord(e.provider) && ['typed', 'unverified'].includes(e.state))); }
  /** What became of the message an item was handed over with, by the mark the ledger keeps. Null: there is no entry (an older send, or not a bot's). */
  arrival(id, mark) { const e = typeof mark === 'string' ? this.get(id, mark.slice(0, 10)) : null; return e ? { state: e.state, reason: e.reason || null, with: withAgent(e) } : null; }
  /** Not with that agent: still on its way, refused or lost. Nothing that agent does or fails to do is about this item. */
  notArrived(id, mark) { const a = this.arrival(id, mark); return Boolean(a) && !a.with && !(a.state === 'unverified'); }
  /** Its open work, as its hand-off says: finished or not. Null: no hand-off carries this mark. */
  finished(id, mark) { const e = typeof mark === 'string' ? this.bots.handOffs.all(id).findLast((x) => x.delivery === mark.slice(0, 10)) : null; return e ? ['finished', 'reported'].includes(e.state) : null; }
  /** This hand-off's message is not with its agent yet: nothing that agent does belongs to it. */
  awaited(id, handOff) { const e = handOff?.delivery ? this.get(id, handOff.delivery) : null; return Boolean(e) && keepsRecord(e.provider) && OPEN.has(e.state); }

  /** Before any input. False: it could not be recorded, so nothing may be sent. */
  begin(id, { pane, delivery, provider = null, sessionId = null, cwd = null, to = null, words = null, kind = 'send', owes = false, task = null, requestIds = [], taskFile = null, taskDigest = null }) {
    if (!this.bots.read(id) || typeof pane !== 'string' || !pane || !validDelivery(delivery)) return false;
    this.settleOld(id);
    if (this.get(id, delivery)) return false;
    // A message handed over as a task file: its exact path and content digest, stored when the send is asked (closed-card continue).
    const handed = typeof taskFile === 'string' && path.isAbsolute(taskFile) && /^[0-9a-f]{64}$/.test(String(taskDigest)) ? { taskFile: taskFile.slice(0, 600), taskDigest } : {};
    this.add(id, { state: 'asked', ...handed, pane: pane.slice(0, 200), delivery, ...(Array.isArray(requestIds) && requestIds.length ? { requestIds: requestIds.filter((x) => /^R-\d+$/.test(String(x))).slice(0, 40) } : {}), provider: word(provider, 20), sessionId: word(sessionId, 80), cwd: typeof cwd === 'string' ? cwd.slice(0, 400) : null, to: word(to, 200), words: typeof words === 'string' ? words.trim().slice(0, 600) : null, kind: word(kind, 20) });
    if (owes) this.bots.handOffs.begin(id, { state: 'asked', pane: pane.slice(0, 200), task: word(task, 200) || '', kind: 'send', delivery });
    return true;
  }
  add(id, fields) {
    const kept = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined));
    const row = this.bots.append(id, { role: 'start-request', entry: 'delivery', text: '', ...kept });
    this.kept.delete(id);
    return row;
  }

  /** One change of one entry, with what follows from it. Returns the entry when this call made the change. */
  set(id, delivery, state, patch = {}) {
    const bots = this.bots; this.kept.delete(id);
    return bots.withChatMutation(id, () => {
      const entry = this.get(id, delivery);
      if (!entry || (state !== entry.state && !MAY[entry.state]?.includes(state))) return null;
      if (state === entry.state && !Object.entries(patch).some(([k, v]) => JSON.stringify(entry[k]) !== JSON.stringify(v))) return null;
      const next = { ...entry, ...patch, state, ...(state !== entry.state ? { was: entry.state, changedAt: bots.now(), ...(state === 'received' ? { receivedAt: bots.now() } : {}) } : {}) };
      bots.chat(id).replace(entry.id, () => next); this.kept.delete(id);
      if (state === entry.state) return next;
      const work = bots.handOffs.all(id).filter((e) => e.delivery === delivery);
      if (withAgent(next)) {
        for (const e of work) bots.handOffs.set(id, e.id, 'started');
        // Followed, without a hand-off of its own: what it is followed for begins now.
        const row = work.length ? null : bots.allHelpers(id).find((h) => h?.sentAs === delivery && !h.ended);
        if (row) bots.handOffs.begin(id, { state: 'started', pane: next.pane, task: row.task, kind: 'follow', delivery });
        if (next.to && next.words) bots.append(id, { role: 'handoff', pane: next.pane, to: next.to, text: next.words, ...(state === 'unverified' ? { unverified: true } : {}) });
      } else if (['refused', 'lost'].includes(state)) {
        for (const e of work) bots.handOffs.set(id, e.id, 'refused', { reason: next.reason || 'It was not delivered.' });
      }
      return next;
    });
  }

  /** Look in the receiver's record now. True when it is received. */
  check(id, delivery, pane = null) {
    const entry = this.get(id, delivery);
    if (!entry || entry.settledOld || !(OPEN.has(entry.state) || entry.state === 'lost')) return entry?.state === 'received';
    const proof = receiverProof(entry, pane, { now: Math.max(this.bots.now(), Date.now()), ...(this.bots.receiverRecords || {}) });
    // "Told to read the file" is recorded as such: the agent was given the file that holds the message, not shown that it read it.
    return Boolean(proof && this.set(id, delivery, 'received', { proof: { sessionId: proof.session_id, file: path.basename(proof.file || ''), offset: proof.offset, ...(proof.toldToRead ? { how: 'told to read the file' } : {}) } }));
  }

  /** What the bot's own command says. It may say what it did, never that the agent received it: that is looked up here. */
  note(id, { state, delivery, reason = null, sessionId = null, told = false, turnStarted = false }) {
    const entry = validDelivery(delivery) ? this.get(id, delivery) : null;
    if (!entry) return { ok: false };
    const patch = { ...(word(reason, 600) ? { reason: word(reason, 600) } : {}), ...(told === true ? { told: true } : {}), ...(word(sessionId, 80) ? { sessionId: word(sessionId, 80) } : {}) };
    // It began a turn after the message: all that can ever be seen of an agent without a record. The command says so to the bot.
    if (state === 'typed' && turnStarted === true && !keepsRecord(entry.provider)) this.set(id, delivery, 'unverified', { ...patch, turnStarted: true, reason: NOT_CHECKABLE, told: true });
    else if (['held', 'typed', 'refused'].includes(state)) this.set(id, delivery, state, patch);
    if (state === 'received') { this.set(id, delivery, 'typed', patch); this.check(id, delivery); }
    return { ok: true, state: this.get(id, delivery).state };
  }

  /** The hold queue told the bot about these messages in its own words. */
  told(id, marks, reason) { for (const m of marks) { const e = this.get(id, m); if (e) this.set(id, m, e.state, { told: true, reason: word(reason, 600) || 'It is still held.' }); } }

  /** What was sent before this rule, per bot and once: no message, nothing of his edited. One entry closes them all and names each row
   * (hundreds of entries would hold the service up); what was never delivered is closed as refused, its own row says why. */
  settleOld(id) {
    if (this.settledAtStart.has(id)) return 0;
    this.settledAtStart.add(id);
    const bots = this.bots;
    if (this.all(id).length) return 0;
    const not = (r) => /^NOT /.test(String(r.text || '')), sent = bots.messages(id).filter((r) => r.role === 'handoff');
    const waiting = bots.allHelpers(id).filter((h) => validDelivery(h?.reserved?.delivery) && !h.ended);
    if (!sent.length && !waiting.length) return 0;
    bots.withChatMutation(id, () => {
      const old = (fields) => this.add(id, { quiet: true, settledOld: true, reason: SETTLED_AT_START, ...fields });
      for (const [state, rows] of [['lost', sent.filter((r) => !not(r))], ['refused', sent.filter(not)]]) if (rows.length) old({ state, settles: rows.map((r) => r.id) });
      for (const h of waiting) old({ state: 'lost', pane: h.paneId, delivery: h.reserved.delivery });
    });
    return sent.length + waiting.length;
  }

  /** The rule, run on every sweep: every message ends received, refused or lost. The bot is told once about one that was not read. */
  settle(id, { panes = [], available = true, now = this.bots.now(), stateOf }) {
    this.settleOld(id);
    for (const e of this.all(id)) {
      const late = e.state === 'lost' && !e.settledOld && now - Number(e.changedAt || 0) < 4 * DELIVERY_BOUND_MS;
      if (!OPEN.has(e.state) && !late) continue;
      const pane = panes.find((p) => p.id === e.pane);
      if (this.check(id, e.delivery, pane) || late) continue;
      const key = `${id}|${e.delivery}`, look = this.seen.get(key) || { at: now, away: 0, gone: 0 };
      this.seen.set(key, look);
      const passed = Math.max(0, now - look.at); look.at = now;
      if (!available) { look.away += passed; look.gone = 0; continue; } // nothing can be seen: the clock waits for the terminal service
      look.gone = pane?.sleeping || (pane && stateOf(pane) !== 'closed') ? 0 : look.gone + 1;
      const unseen = !keepsRecord(e.provider) && now - Number(e.at) - look.away >= DELIVERY_BOUND_MS;
      if (!keepsRecord(e.provider) && (look.gone >= 2 || unseen)) this.lose(id, e, NOT_CHECKABLE, 'unverified');
      else if (look.gone >= 2) this.lose(id, e, 'Its terminal closed before its own record showed the message.');
      else if (now - Number(e.at) - look.away >= DELIVERY_BOUND_MS) this.lose(id, e, e.state === 'held' ? 'It was held, and the agent did not read it in time.' : e.state === 'asked' ? 'The send did not finish, and the agent did not read it.' : 'It was typed in, and the agent’s own record does not show it.');
    }
  }
  lose(id, entry, reason, state = 'lost') {
    const lost = this.set(id, entry.delivery, state, { reason });
    this.seen.delete(`${id}|${entry.delivery}`);
    if (!lost || lost.told || lost.quiet) return lost;
    this.set(id, entry.delivery, state, { told: true });
    if (state === 'unverified') this.bots.wake(id, `Your message to ${lost.to || 'a terminal agent'} (${lost.pane}): ${reason} Do not send it again for that reason. Do not say it was received or lost; look at that terminal (termfleet-team read ${lost.pane}) if it matters.`, 'message-late', { quiet: true, respectOwnerStop: true });
    else this.bots.wake(id, `Your message to ${lost.to || 'a terminal agent'} (${lost.pane}) was not received. ${reason} Its first words: "${String(lost.words || '').replace(/\s+/g, ' ').slice(0, 160)}". Noam does not know. Look at that terminal (termfleet-team read ${lost.pane}); if the message still matters, send it again or tell him in one plain sentence. Do not say the agent has it.`, 'message-late', { quiet: true, respectOwnerStop: true });
    return lost;
  }
}

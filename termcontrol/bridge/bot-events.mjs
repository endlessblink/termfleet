import { recordStatusTruth } from './status-truth.mjs';
import { buildTerminalProgress } from './terminal-progress.mjs';
import fs from 'node:fs';
import {withFileMutationLock} from '../../scripts/lib/helper-history.mjs';
import { chatStore } from './chat-store.mjs';
import { agentLabel } from '../app/housekeeping.mjs';
import { durationsFromBots, usualMinutes } from './eta.mjs';
import { dueQuestionNags } from './question-nag.mjs';
import path from 'node:path';
import { followActive } from './follows.mjs';
import { unsavedWork, filesTheAgentChanged } from '../../scripts/lib/team-close.mjs';
import { readFeed } from './feed.mjs';
import { screenPromptAsk, startupCard } from './asks.mjs';
import { promptObservation } from './prompt-lifecycle.mjs';
import { completionLifecycle } from './adapters/codex.mjs';
import { observeCodexCompletion, projectHelperCompletions } from './helper-completions.mjs';
import { stateOf } from './orchestrate.mjs';

/**
 * TF-096 part 7: things that wake a bot without Noam writing (Grok Bot's event
 * triggers). Checked every 30 seconds by the bridge:
 *  - a terminal agent the bot started has finished;
 *  - one of them is waiting on a prompt (an approval or a question): the prompt
 *    is posted in the bot's chat with its own choices for Noam to tap, and the
 *    bot is told. Nothing is ever answered for him (Noam 2026-10-20: his answer
 *    goes to the terminal "as if I pressed it at the PC");
 *  - new code landed in a folder the bot watches.
 */

export function gitHead(dir) {
  try {
    const head = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref: ')) return head;
    const ref = head.slice(5);
    try { return fs.readFileSync(path.join(dir, '.git', ref), 'utf8').trim(); } catch {
      const packed = fs.readFileSync(path.join(dir, '.git', 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`));
      return packed ? packed.split(' ')[0] : null;
    }
  } catch { return null; }
}

/**
 * Historical request snapshot for a queued wake, never a current ownership claim.
 * 162 of 206 dropped bot requests in a week were 'partial' on a terminal that then got new work or
 * was closed, and nobody looked at them again (2026-10-26).
 */
export function leftOpen(bots, botId, paneId, recordedAt = Date.now()) {
  let items = [];
  try { items = (bots.openWork?.(botId) || []).filter((w) => w.where === paneId && !bots.deliveries?.notArrived(botId, w.delivery)); } catch { items = []; }
  const freshCheck = ' Before closing it, check its current assignments with termfleet-asks items; assignments may have changed since this event was recorded. Hand off or finish any unfinished requests it currently holds.';
  if (!items.length) return freshCheck;
  const list = items.slice(0, 8).map((w) => `${w.id} (${w.status}): "${String(w.words || '').replace(/\s+/g, ' ').slice(0, 100)}"`).join('; ');
  return ` Historical snapshot recorded ${new Date(recordedAt).toISOString()}: ${items.length} unfinished request${items.length === 1 ? ' was' : 's were'} assigned to this terminal: ${list}${items.length > 8 ? `; and ${items.length - 8} more` : ''}. This snapshot does not establish the current assignment.${freshCheck}`;
}

// "stuck": its status still says working, but its own conversation record has not moved for 20
// minutes and no question is open (2026-10-26: a dead Codex read "working" for two hours, so its
// bot was never told and the work stalled until Noam noticed).


/**
 * For the bot's row (Noam 2026-10-20): how many of the terminal agents it handed
 * work to (or follows) are still busy, and how many are asking Noam something.
 * Only hand-offs from the last 12 hours count, so a terminal the bot followed
 * yesterday and Noam now uses for something else does not show as "waiting".
 */
export function helperState(bot, panes, now = Date.now(), { bots } = {}) {
  // Open hand-offs only: a terminal he uses for something else is not work this bot waits for.
  const ids = new Set((bots?.handOffs ? bots.handOffs.open(bot.id) : (bot.helpers || []).filter((h) => h?.paneId && followActive(h, { bots, id: bot.id, now }) && now - Number(h.at || 0) < 12 * 3600_000).map((h) => ({ pane: h.paneId }))).map((e) => e.pane).filter(Boolean));
  let waitingOn = 0, helpersAsking = 0, helperNow = '', helperSince = 0, helperProgress = null;
  const startOf = (id) => Math.max(0, ...(bot.helpers || []).filter((h) => h?.paneId === id).map((h) => Number(h.at) || 0));
  for (const id of ids) {
    const pane = panes.find((p) => p.id === id);
    const state = stateOf(pane);
    const card = bots && openTerminalAsk(bots, bot.id, id);
    if (state !== 'closed' && card && card.promptState !== 'unknown') helpersAsking++;
    else if (state === 'working') {
      waitingOn++;
      // What that agent is doing, so "Waiting on 1 agent" is not the whole story (#24).
      const now = pane.sessionAuthority && pane.sessionViewV2?.now && !pane.sessionViewV2.now.stale ? String(pane.sessionViewV2.now.label || '') : '';
      if (!helperNow) { helperNow = String(now || pane.task || pane.title || '').replace(/\s+/g, ' ').trim().slice(0, 80); helperSince = startOf(id); const touched = Number(pane.updatedAt) || Date.parse(pane.updatedAt) || null; helperProgress = buildTerminalProgress({ turn: pane.turn, todos: pane.todos, now: String(now || ''), updatedAt: touched, turnEventAt: touched }, { startedAt: helperSince, alive: pane.alive !== false }); }
    }
  }
  return { waitingOn, helpersAsking, helperNow, helperSince, helperProgress };
}

/**
 * Is a prompt still drawn at the bottom of the terminal? (Noam 2026-10-25: "שהכפתור תמיד יופיע
 * כאן", after an "Allow Edit?" sat for an hour with its card already shown as ended.) The agent's
 * status can read "working" or "idle" while the menu is still up (a queued message, a hook that
 * missed it), so the screen decides whether the card stays live.
 */
export function screenStillAsks(screen) {
  const tail = String(screen || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).slice(-14).join('\n');
  if (!tail) return false;
  return /Esc to cancel/i.test(tail) && /(^|\n)\s*(❯\s*)?1\.\s+\S/.test(tail)
    || /\besc skip\b/i.test(tail) && /(^|\n)\s*(›|❯|>)?\s*1\.\s+\S/.test(tail)
    // A real prompt shows numbered choices; the same words in an agent's reply text are not one.
    || /Do you want to (proceed|make this edit|create|allow|run|overwrite|delete)\b[^\n]*\?/i.test(tail) && /(^|\n)\s*(›|❯|>)?\s*1\.\s+\S/.test(tail)
    || /Allow (command|this|the \S+ server)[^\n]*\?/i.test(tail) && /(^|\n)\s*(›|❯|>)?\s*1\.\s+\S/.test(tail);
}

// Where an agent stopped and cannot go on without someone (Noam 2026-10-25: "כל דבר שכל סוכן
// נתקע עליו צריך להגיע לכאן"): an error, a limit, or a command something blocked.
const STUCK_LINES = [
  [/\bAPI Error\b[^\n]*/i, 'error'],
  [/\b(usage|rate) limit[^\n]*/i, 'limit'],
  [/You've hit your[^\n]*limit[^\n]*/i, 'limit'],
  [/\bOverloaded\b[^\n]*/i, 'error'],
  [/\bstream (disconnected|error)[^\n]*/i, 'error'],
  [/\bRequest timed out[^\n]*/i, 'error'],
  [/\b(Blocked by (security )?policy|hook error)[^\n]*/i, 'blocked'],
];

/** The line an agent that stopped is stuck on, from the bottom of its screen, or null. */
export function stuckOnScreen(screen) {
  const tail = String(screen || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-12);
  for (const line of tail.reverse()) {
    for (const [re, kind] of STUCK_LINES) { const m = re.exec(line); if (m) return { kind, line: line.replace(/^[⎿●■•✗×\s]+/, '').slice(0, 220) }; }
  }
  return null;
}

/** True when this Codex helper has a working status hook (a resolved enrollment). Without one, nothing else will ever say it finished (R-21749). */
export function codexLifecycleWorks(bot, paneId) {
  return Object.entries(bot?.helperEnrollments || {}).some(([key, e]) => key.includes(paneId) && e && !e.unresolved && !e.initializing);
}

// R-35009: the helper's own card name on his map ("Agent: השלמת בדיקות המאמן" -> "השלמת בדיקות המאמן"), stored on its question so the card never shows the raw brief.
export const cardNameOf = (pane) => { const t = String(pane?.title || '').replace(/\s+/g, ' ').replace(/^(agent|helper|terminal)\s*:\s*/i, '').trim(); return t && !/^terminal$/i.test(t) ? t.slice(0, 60) : null; };
const viaScreenOf = (bots, b, pane, h) => !h.followAssignment && (pane?.provider !== 'codex' || !codexLifecycleWorks(bots.read?.(b.id) || b, h.paneId));

// The agent's own plain sentence that it cannot go on (R-21927): "Blocked on a config file outside my writable roots".
const BLOCKED_SAYS = /\b(blocked (on|by)|i am blocked|i'm blocked|cannot (continue|proceed|write|edit)|can't (continue|proceed|write|edit)|outside (the |my )?writable|needs? (your|his|noam's) (approval|permission))\b/i;
export function blockedLine(...lines) {
  for (const l of lines) { const t = String(l || '').replace(/\s+/g, ' ').trim(); if (t && BLOCKED_SAYS.test(t)) return t.slice(0, 200); }
  return null;
}
const agentSays = (pane) => String(pane?.statedTask || (pane?.sessionAuthority && pane?.sessionViewV2?.now && !pane.sessionViewV2.now.stale ? pane.sessionViewV2.now.label : '') || '').replace(/\s+/g, ' ').trim().slice(0, 160);

export const REMIND_AFTER_MS = 5 * 60_000;
export const REMIND_EVERY_MS = 15 * 60_000;
export const MAX_REMINDERS = 3;

/** The prompt as the bot chat shows it: the same choices the terminal offers. */
export function terminalAskMessage(paneId, label, ask) {
  return {
    role: 'terminal-ask', pane: paneId, label, askId: ask.id, kind: ask.kind,
    text: String(ask.title || 'The terminal agent is asking you something.').slice(0, 300),
    ...(ask.detail ? { detail: String(ask.detail).slice(0, 400) } : {}),
    // Every choice with its description, pick-several too (Noam 2026-10-23: "I need to be able
    // to see and answer this in the agent view not only the terminal").
    options: (ask.options || []).map((o) => ({ key: o.key, label: o.label, ...(o.detail ? { detail: o.detail } : {}) })),
    ...(ask.links?.length ? { links: ask.links } : {}),
    ...(ask.kind === 'question' ? { multiSelect: Boolean(ask.multiSelect), questionIndex: ask.questionIndex ?? 0, questionCount: ask.questionCount ?? 1, ...(ask.header ? { header: ask.header } : {}), ...(ask.questions ? { questions: ask.questions } : {}), ...(ask.stage ? { stage: ask.stage } : {}) } : {}),
  };
}

// A prompt read off the screen answers with its digits; the record's form with yes / no.
const menuForm = (m) => (m.options || []).some((o) => /^[1-9]$/.test(String(o.key)));
const promptKey = (m) => [m.kind || '', String(m.text ?? m.title ?? '').trim(), ...(m.options || []).map((o) => o.label)].join('\u0001');
const samePrompt = (card, ask) => promptKey(card) === promptKey({ ...ask, text: String(ask.title || 'The terminal agent is asking you something.').slice(0, 300) });

/** The card still waiting for Noam's answer for this terminal, if any. */
function openTerminalAsk(bots, botId, paneId) {
  const card = bots.messages(botId).filter((m) => m.role === 'terminal-ask' && m.pane === paneId).at(-1);
  return card && !card.settled ? card : null;
}

/** Updates one card in place: closes it once answered, or follows the prompt's new id. */
function settleTerminalAsk(bots, botId, cardId, patch, settled = true) {
  try {
    const folder = bots.folder(botId);
    const mutate=()=>{ chatStore(folder).replace(cardId, (card) => ({ ...card, ...patch, ...(settled ? { settled: true } : {}) })); };
    if(typeof bots.withChatMutation==='function')bots.withChatMutation(botId,mutate);
    else withFileMutationLock(chatStore(folder).lock,mutate);
  } catch { /* best effort: at worst the card stays as it was */ }
}

/** A rejected old button settles only its exact prompt, never its replacement. */
export function retireTerminalPrompt(bots, paneId, askId, patch = {}) {
  if (!paneId || !askId) return;
  for (const bot of bots.list()) {
    for (const card of bots.messages(bot.id)) {
      if (card.role === 'terminal-ask' && card.pane === paneId && card.askId === askId && !card.settled) {
        settleTerminalAsk(bots, bot.id, card.id, { promptState: 'resolved', ...patch });
      }
    }
  }
}

/** The terminal's own unsaved files (what blocks `termfleet-team close`), [] when it can be closed. */
export function unsavedFor(pane, helper) {
  try { return unsavedWork(pane.cwd, Number(helper.at) || 0, undefined, filesTheAgentChanged(pane)); } catch { return []; }
}

/** Did the terminal get a new message (new work) after this moment? Its own record says. */
export function newPromptSince(pane, since) {
  try { return (readFeed(pane, { limit: 20 }).events || []).some((e) => e.kind === 'user' && Date.parse(e.at) > since); } catch { return false; }
}

const promptRounds = new WeakMap();
export function beginPromptObservation(bots) {
  const round = (promptRounds.get(bots) || 0) + 1;
  promptRounds.set(bots, round);
  return round;
}
export function isCurrentPromptObservation(bots, round) {
  return promptRounds.get(bots) === round;
}

// A stale output-activity flag must not turn an explicit manual gate into hours
// of claimed work. Unknown turns, pending tools and unknown work retain alerts.
function waitingForAssignedWork(bots, botId, pane) {
  if (!['idle', 'waiting'].includes(pane?.turn) || pane.pendingTools === true) return false;
  try {
    const work = bots.openWork?.(botId);
    if (!Array.isArray(work)) return false;
    const assigned = work.filter(item => item.where === pane.id && !bots.deliveries?.notArrived(botId, item.delivery));
    return assigned.length > 0 && assigned.every(item => item.status === 'waiting');
  } catch { return false; }
}


export async function checkBotEvents({ bots, panes, available = true, now = Date.now(), startedAt = 0, seen, readAsk, readScreen = async () => '', readAnswerReceipt = () => null, head = gitHead, closeCheck = unsavedFor, prompted = newPromptSince, readCompletion = completionLifecycle, recoveryHandled = () => false, notify = (note) => bots.notify?.(note) }) {
  if (!startedAt && seen) startedAt = (seen.startedAt ||= now);   // E-27: this process's first sweep is its start
  const round = beginPromptObservation(bots);
  const askMismatch = [];   // S2.72: panes with an open question that are not shown as waiting
  try { recordStatusTruth(panes, { now }); } catch { /* evidence only */ }
  const alert = (note) => { try { notify(note); } catch { /* a notification never blocks the events */ } };
  for (const b of bots.list()) {
    projectHelperCompletions(bots, b.id);
    bots.reconcileHelperEvents?.(b.id);
    try { bots.kick?.(b.id); } catch { /* a kick never blocks the sweep */ }   // queued work must never wait for a new event (Noam 2 Nov)
    // One entry per terminal: a bot that followed the same agent twice is woken once.
    bots.handOffs.kept.delete(b.id); bots.handOffs.settleOld(b.id);
    if (available) bots.reconcileDeadHelpers?.(b.id, panes, now);
    // First what reached its agent: everything below is about work that did.
    bots.deliveries.kept.delete(b.id);
    try { bots.deliveries.settle(b.id, { panes, available, now, stateOf }); } catch (error) { console.error('[deliveries]', error.message); }
    const live = new Map();
    for (const h of b.helpers || []) if (h?.paneId && followActive(h, { bots, id: b.id, now })) live.set(h.paneId, h);
    for (const key of [...seen.keys()]) if (key.startsWith(`${b.id}|`) && !live.has(key.slice(b.id.length + 1))) seen.delete(key);
    // A question the bot is blocked on is pushed again: after 3 minutes, then every 10 (R-21907..10).
    try {
      const nagSeen = (seen.nags ||= new Map()).get(b.id) || new Map();
      seen.nags.set(b.id, nagSeen);
      for (const q of dueQuestionNags(bots.pendingQuestionsFor?.(b.id) || [], nagSeen, now, { startedAt }))
        alert({ title: `${b.name}: still waiting for you (${q.minutes} min)`, body: `"${q.text}"`.slice(0, 200), url: `/#bot:${b.id}`, force: true });
    } catch { /* a missing nag never blocks the sweep */ }
    for (const h of live.values()) {
      // What the sweep sees for a followed agent, kept so a missing report can be traced to its cause (Noam 2 Nov: "dust finished but the agent never updates").
    if (h.followed) { const line = JSON.stringify({ bot: b.id, available, pane: h.paneId.slice(-8), state: stateOf(panes.find((p) => p.id === h.paneId)), turn: panes.find((p) => p.id === h.paneId)?.turn ?? null, producing: panes.find((p) => p.id === h.paneId)?.producing ?? null, live: panes.find((p) => p.id === h.paneId)?.live ?? null, alive: panes.find((p) => p.id === h.paneId)?.alive ?? null, stalled: panes.find((p) => p.id === h.paneId)?.stalledForMs ?? null }); if (seen.trace?.get(`${b.id}|${h.paneId}`) !== line) { (seen.trace ||= new Map()).set(`${b.id}|${h.paneId}`, line); try { fs.appendFileSync(path.join(path.dirname(bots.folder(b.id)), '..', 'followed-trace.jsonl'), `${now} ${line}\n`); } catch { /* a trace never blocks the sweep */ } } }
      if (!available) {
        const open = openTerminalAsk(bots, b.id, h.paneId);
        if (open) settleTerminalAsk(bots, b.id, open.id, { promptState: 'unknown' }, false);
        continue;
      }
      const pane = panes.find((p) => p.id === h.paneId);
      const key = `${b.id}|${h.paneId}`;
      const before = seen.get(key) || {};
      // E-27 (R-36387): first look at a terminal this bot had before the start. What it shows now was already so: baseline.
      const baseline = Boolean(startedAt) && !seen.has(key) && Number(h.at) < startedAt;
      const state = stateOf(pane);
      const label = h.task || h.paneId;
      // "Finished, close it" goes out once per job (politic bot 2026-10-23: two finished terminals
      // that could not be closed woke it ~15 times each, every time every terminal briefly read
      // as busy at once). A new job is the agent's own status saying "working" on two looks in a
      // row, a new message in its own record, or the bot handing it more work; a flicker is none.
      let { finishedAt = 0, blocked = false } = before;
      const workRun = pane?.turn === 'working' ? (before.workRun || 0) + 1 : 0;
      // One card per prompt until Noam answers it (Noam 2026-10-22: "להשאיר את אותה אחת עד
      // שאני אענה"). The open card lives in the chat itself, so a restart or a re-detected
      // prompt with a new id finds it; it closes only once the terminal has moved on.
      let open = openTerminalAsk(bots, b.id, h.paneId);
      const screen = pane && (state !== 'idle' || open || before.state !== 'idle') ? String(await readScreen(pane) || '') : '';
      // The status says it moved on, but the menu is still on screen: the prompt is still open.
      // TF-231: a helper that has not begun asks through its one startup card (question, folder, Stop).
      const onScreen = state !== 'waiting' && pane ? (startupCard(pane, screen) || screenPromptAsk(pane, screen) || (open && screenStillAsks(screen) ? true : null)) : null;
      // S2.57: an async Codex question leaves the pane idle, so an idle Codex helper's record is read for an open question too. S2.71: so is an unknown one ("Connection unknown"): the record does not depend on the connection.
      const ask = (state === 'waiting' || (['idle', 'unknown'].includes(state) && pane?.provider === 'codex') ? await readAsk(pane) : null) || (onScreen === true ? null : onScreen);
      // Typed owner follows have their own exact input/completion observer and
      // one-shot return. Legacy timestamp and screen fallbacks cannot own them.
      const typedOwnerFollow = Boolean(h.followAssignment);
      if (!typedOwnerFollow && pane?.provider === 'codex' && isCurrentPromptObservation(bots, round)) {
        observeCodexCompletion({ bots, bot: b, helper: h, pane, lifecycle: readCompletion, now, closeCheck,
          safeToClose: state === 'idle' && !pane.attention && !ask && !onScreen && !open,
          snapshot: () => leftOpen(bots, b.id, h.paneId, now) });
      }
      // A slow screen/transcript read from an earlier poll must never overwrite
      // a newer observation (including a disconnect, cancellation or replacement).
      if (!isCurrentPromptObservation(bots, round)) return;
      // Exact lifecycle publication precedes the aggregate-state fallback, so one
      // ended turn cannot receive both an inferred row and its accepted receipt row.
      // Work that reached this terminal without a hand-off (he typed there): an entry of its own, never told as lost.
      if (viaScreenOf(bots, b, pane, h) && !h.followed && state === 'working' && workRun >= (finishedAt ? 2 : 1) && !bots.handOffs.open(b.id, h.paneId).length) bots.handOffs.begin(b.id, { state: 'working', pane: h.paneId, task: h.task, kind: 'more-work', quiet: true, by: 'status' });
      // The one entry says whether work here is open. Each detector below only writes to it; the first to see the end wins, and only
      // what that write finished is told to the bot, so two detectors never make two reports.
      const work = bots.handOffs.open(b.id, h.paneId).filter((e) => !bots.deliveries.awaited(b.id, e));
      const finish = (by) => bots.handOffs.finish(b.id, h.paneId, { by });
      // Codex tells its bot about a finish through its status hook; where that hook cannot run, its terminal state is the only signal there is.
      const viaScreen = viaScreenOf(bots, b, pane, h);
      if (viaScreen && finishedAt && state !== 'idle' && (workRun >= 2 || bots.deliveries.received(b.id, { pane: h.paneId, since: finishedAt + 1 }).length || (pane && prompted(pane, finishedAt)))) { finishedAt = 0; blocked = false; }
      // The system itself tells Noam, without any model turn (R-21941): one plain row when the agent ends its turn.
      // Seen ending a turn now, or idle with its hand-off still open: what happened while nobody looked ends it too.
      const ended = state === 'idle' && work.length > 0 && (before.state === 'working' || work.some((e) => e.state === 'working' || (h.followed && before.state !== 'working' && e.kind === 'follow') || bots.handOffs.idleLong(b.id, e, now)));
      const done = ended && (viaScreen || typedOwnerFollow) ? finish(before.state === 'working' ? 'screen' : 'idle') : [];
      // Finished, but this process died before the bot was woken: it is woken now, once.
      const unwoken = state === 'idle' ? bots.handOffs.unwoken(b.id, h.paneId) : [];
      const woken = (entries) => { for (const e of entries) bots.handOffs.set(b.id, e.id, 'finished', { wokenAt: now }); };
      if (ended && !work.some((e) => e.rowAt)) {
        for (const e of work) { const at = bots.handOffs.all(b.id).find((x) => x.id === e.id); if (at) bots.handOffs.set(b.id, e.id, at.state, { rowAt: now }); }
        const says = agentSays(pane);
        const block = blockedLine(says);
        bots.append(b.id, { role: 'event', system: block ? 'blocked' : 'finished', pane: h.paneId, text: `${agentLabel(pane?.profile?.name || h.name || '')} · ${block ? 'blocked' : 'finished'}${says ? ` · ${says}` : ''}` });
      }
      if (viaScreen && unwoken.length) {
        // A follow is for one job: this finished turn ends it, so later turns of that agent stay quiet.
        if (h.followed) {
          bots.wake(b.id, `The terminal agent you followed ("${label}") has finished its turn, and the follow has now ended. Read its result (termfleet-team read ${h.paneId}) and, only if it is the job you told Noam you would report on, tell him in plain words. Follow it again only if Noam asked you to keep watching it.`, 'helper-finished', { handOffs: unwoken }); woken(unwoken);
          bots.endFollow?.(b.id, h.paneId);
        } else {
          const files = closeCheck(pane, h);
          blocked = files.length > 0;
          finishedAt = now;
          bots.wake(b.id, `The terminal agent you started for "${label}" has finished. ${agentSays(pane) ? `Its own last line: "${agentSays(pane)}". ` : ''}${bots.read?.(b.id)?.workOrder?.state === 'confirmed' ? `Noam's confirmed done-when checks: ${bots.read(b.id).workOrder.checks.map((c, i) => `${i + 1}. ${c.text}${c.met ? ' (met)' : ''}`).join(' ')} Report by check and mark each truly met with [met: n]. ${bots.read(b.id).workOrder.checks.some((c) => !c.met) ? `Checks not met yet: ${bots.read(b.id).workOrder.checks.filter((c) => !c.met).map((c) => c.text).join('; ')}. Do not stop at a partial result: continue the work yourself by sending that agent the next step that serves them (termfleet-team send ${h.paneId} "..."), and ask Noam once with one question card only if you are truly blocked. ` : ''}` : ''}Read its result (termfleet-team read ${h.paneId}), check it against Noam's own words for this work (\"${bots.askedWords?.(b.id, h.at) || ''}\"), and tell Noam in plain words, including anything he asked for that is not done. ` + (blocked
            ? `It cannot be closed yet: it has unsaved work (${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}). Have it commit, or leave it; you will be told once, when it can be closed. Do not try to close it before that.`
            : `Then close it (termfleet-team close ${h.paneId}) unless you are sending it more work now.`) + leftOpen(bots, b.id, h.paneId), 'helper-finished', { handOffs: unwoken }); woken(unwoken);
        }
      } else if (viaScreen && finishedAt && blocked && state === 'idle' && !closeCheck(pane, h).length) {
        // The one reminder after that: closing has become possible.
        blocked = false;
        bots.wake(b.id, `The finished terminal agent for "${label}" has no unsaved work any more, so it can be closed now: termfleet-team close ${h.paneId} (unless you are sending it more work).`, 'helper-close');
      }
      // The Codex hook can stay silent (its enrollment stuck on an old turn): after 2 idle minutes with no event for this pane, the screen state wakes the bot once (Noam 2 Nov: "dust finished but the agent never updates").
      let { idleSince = 0, silentWoke = false } = before;
      if (!typedOwnerFollow && !viaScreen) {
        if (state === 'idle') {
          if (before.state === 'working' || (!idleSince && h.followed)) { if (!idleSince || before.state === 'working') { idleSince = now; silentWoke = false; } }
          const hookSpoke = Object.values(bots.read?.(b.id)?.helperEvents || {}).some((e) => e?.identity?.paneId === h.paneId && Number(e.at) >= idleSince);
          if (idleSince && !silentWoke && !hookSpoke && now - idleSince >= 2 * 60_000) {
            silentWoke = true;
            finish('silent');
            const silent = bots.handOffs.unwoken(b.id, h.paneId);
            if (silent.length) {
            if (h.followed) bots.endFollow?.(b.id, h.paneId);
            bots.wake(b.id, `The terminal agent you started for "${label}" has finished its turn. ${agentSays(pane) ? `Its own last line: "${agentSays(pane)}". ` : ''}Read its result (termfleet-team read ${h.paneId}), check it against Noam's own words for this work ("${bots.askedWords?.(b.id, h.at) || ''}"), and tell Noam in plain words, including anything he asked for that is not done.`, 'helper-finished', { handOffs: silent }); woken(silent);
            }
          }
        } else { idleSince = 0; silentWoke = false; }
      }
      const observation = promptObservation({ card: open, pane, available, ask, screen, screenAsks: onScreen === true });
      const asking = observation === 'active' || (observation === 'replaced' && Boolean(ask?.id));
      if (asking && ask?.id && pane && state !== 'waiting' && !askMismatch.some((v) => v.id === pane.id)) askMismatch.push({ id: pane.id, reason: 'open-question-not-waiting' });
      const away = observation === 'absent' ? (before.away || 0) + 1 : 0;
      if (open && (away >= 2 || observation === 'closed' || observation === 'replaced')) {
        settleTerminalAsk(bots, b.id, open.id, { promptState: 'resolved', ...(observation === 'closed' ? { terminalClosed: true } : {}) }); open = null;
      } else if (open && !asking) {
        settleTerminalAsk(bots, b.id, open.id, { promptState: 'unknown' }, false);
      }
      if (asking) {
        // Successful durable answers are authoritative for this exact prompt.
        // A stale provider/status snapshot must not create another model turn.
        // ChoiceReceipts deliberately returns null for a newly repeated screen
        // prompt, preserving that existing explicit reask/new-prompt behavior.
        if (ask?.id && readAnswerReceipt(h.paneId, ask.id)?.state === 'sent') {
          if (open?.askId === ask.id) settleTerminalAsk(bots, b.id, open.id, { promptState: 'resolved', answered: true });
          continue;
        }
        // Restore an approval after reconnect only from a newly verified prompt.
        if (open) settleTerminalAsk(bots, b.id, open.id, { promptState: 'active' }, false);
        if (ask?.id && open && samePrompt(open, ask)) {
          if (open.askId !== ask.id) settleTerminalAsk(bots, b.id, open.id, { askId: ask.id }, false);
        } else if (ask?.id && open && open.kind === 'permission' && ask.kind === 'permission' && menuForm(open) !== menuForm(ask)) {
          // The same permission read two ways (the menu on screen, "Do you want to make this edit…?"
          // 1/2/3, or the record's "Allow Edit?" Yes/No): the card follows it in place. Before, every
          // flip ended the card, posted a new one and woke the bot again (four cards in an hour).
          const fresh = terminalAskMessage(h.paneId, label, ask);
          settleTerminalAsk(bots, b.id, open.id, { askId: fresh.askId, text: fresh.text, options: fresh.options, detail: fresh.detail }, false);
        } else if (ask?.id) {
          if (open) settleTerminalAsk(bots, b.id, open.id, {});
          open = bots.append(b.id, { ...terminalAskMessage(h.paneId, label, ask), promptState: 'active', provider: pane.provider, sessionId: pane.sessionId, cardName: cardNameOf(pane) });
          const rewriteAsk = (ask.options || []).length ? `Rewrite it for Noam in his language so his card can show it: end your reply with [ask-rewrite: ${ask.id}] on its own line, then one short plain question, then exactly ${(ask.options || []).length} lines starting with "- ", one short answer each, in the terminal's order, then [/ask-rewrite]. ` : '';
          bots.wake(b.id, `Your terminal agent for "${label}" is waiting for Noam: "${String(ask.title || '').slice(0, 160)}". ${rewriteAsk}The prompt and its buttons are pinned at the bottom of his chat with you until he answers, his phone was notified${ask.kind === 'question' ? '' : ', and he is reminded after 5 minutes'}; his tap goes straight to that terminal. Tell him in one or two plain sentences what it is about and what you recommend. Never answer it yourself, and send nothing to that terminal while it waits.`, 'helper-asks', { owes: 'reply' }); // S1.7: his terminal's question owes him a reply
          alert({ title: `${b.name}: a terminal is waiting for you`, body: `"${label}" asks: ${String(ask.title || '').slice(0, 160)}`, url: `/#bot:${b.id}` });
        }
        // Unanswered: remind him after 5 minutes, then every 15, up to MAX_REMINDERS times.
        // After that, stop — hours of buzzing is noise, not signal.
        if (open?.at && open.kind !== 'question') {
          const count = Number(open.reminderCount || 0);
          if (count < MAX_REMINDERS) {
            const last = Number(open.remindedAt || open.at);
            if (now - last >= (open.remindedAt ? REMIND_EVERY_MS : REMIND_AFTER_MS)) {
              const minutes = Math.max(1, Math.round((now - Number(open.at)) / 60_000));
              settleTerminalAsk(bots, b.id, open.id, { remindedAt: now, reminderCount: count + 1 }, false);
              bots.append(b.id, { role: 'reminder', pane: h.paneId, card: open.id, text: `Still waiting for your answer after ${minutes} minute${minutes === 1 ? '' : 's'}: terminal "${String(label).slice(0, 60)}" asks "${String(open.text || '').slice(0, 160)}"` });
              alert({ title: `${b.name}: still waiting for you (${minutes} min)`, body: `"${label}" asks: ${String(open.text || '').slice(0, 160)}`, url: `/#bot:${b.id}`, force: true });
            }
          }
        }
      }
      // Crashed (no progress while "working"): the bot is told once to replace it, Noam sees one line.
      let { crashed = baseline && state === 'stuck' } = before;
      // The work handed to it is over: what the terminal looks like now is not work (TF-216).
      const handedOver = bots.handOffs?.overAt?.(b.id, h.paneId) != null;
      const stalledWorking = state === 'working' && Number(pane?.stalledForMs) >= 3 * 60_000;
      if ((state === 'stuck' || stalledWorking) && !asking && !crashed && !handedOver && !h.followed && !recoveryHandled(b.id, pane)) {
        crashed = true;
        const minutes = Math.max(3, Math.round((Number(pane.stalledForMs) || 0) / 60_000));
        // Silence alone is not a crash (a long tool call is silent too): say what is known, never order a close.
        bots.append(b.id, { role: 'stuck', pane: h.paneId, text: `הטרמינל "${label}" לא הראה התקדמות כבר ${minutes} דקות; מצבו לא אומת.` });
        bots.wake(b.id, `Your terminal agent for "${label}" has no recorded activity for ${minutes} minutes while it still says it is working. Its state is unconfirmed (Noam already sees one line about it). Read it now (termfleet-team read ${h.paneId}): if it is still busy, leave it; if it truly stopped, tell Noam in one plain sentence what you found and what you suggest. Silence alone is not a reason to close or replace it.` + leftOpen(bots, b.id, h.paneId), 'helper-quiet');
        alert({ title: `${b.name}: a terminal went quiet`, body: `"${label}" has no recorded activity for ${minutes} min`.slice(0, 200), url: `/#bot:${b.id}` });
      } else if (state === 'working' || state === 'idle') crashed = false;
      // The system, not the model, reports progress: the agent's own latest step every 5 minutes while it runs (R-21942).
      let { tickAt = 0 } = before;
      const waitingOnAssignedWork = state === 'working' && waitingForAssignedWork(bots, b.id, pane);
      if (state === 'working' && !asking && !waitingOnAssignedWork && !handedOver && Number(h.at) > 0) {
        const lastTick = tickAt || Number(h.at);
        if (now - lastTick >= 5 * 60_000) {
          tickAt = now;
          const step = String(pane?.statedTask || (pane?.sessionAuthority && pane?.sessionViewV2?.now && !pane.sessionViewV2.now.stale ? pane.sessionViewV2.now.label : '') || '').replace(/\s+/g, ' ').trim().slice(0, 140);
          const ran = Math.max(1, Math.round((now - Number(h.at)) / 60_000));
          bots.append(b.id, { role: 'event', text: `${agentLabel(pane?.profile?.name || h.name || '')} · ${step || 'still working'} · running ${ran} min` });
        }
      } else if (state !== 'working' || waitingOnAssignedWork) tickAt = 0;
      // The agent says it is blocked (R-21927): the bot gets the exact text and looks for a way around first; Noam sees one row.
      let { blockedSaid = baseline && state === 'working' && !asking ? blockedLine(agentSays(pane)) : null } = before;
      const saysBlocked = state === 'working' && !asking ? blockedLine(agentSays(pane)) : null;
      if (saysBlocked && saysBlocked !== blockedSaid) {
        bots.append(b.id, { role: 'event', system: 'blocked', pane: h.paneId, text: `${agentLabel(pane?.profile?.name || h.name || '')} · blocked · ${saysBlocked}` });
        bots.wake(b.id, `Your terminal agent for "${label}" says it is blocked: "${saysBlocked}". Noam already sees this line. First look for a way around inside what you are allowed to do (termfleet-team read ${h.paneId}); only if there is none, ask Noam with one card. Never answer an approval for him.`, 'helper-blocked');
      }
      blockedSaid = saysBlocked || (state === 'working' ? null : blockedSaid);
      // Running far longer than such work usually takes (twice the usual, at least 30 minutes): the bot reads it once and decides; Noam is not asked (R-21839).
      let { overlong = false } = before;
      if (state === 'working' && !asking && !waitingOnAssignedWork && !handedOver && !overlong && Number(h.at) > 0) {
        const usual = usualMinutes(durationsFromBots(path.dirname(bots.folder(b.id))));
        const ranMin = Math.round((now - Number(h.at)) / 60_000);
        if (usual && ranMin >= 30 && ranMin >= usual.minutes * 2) {
          overlong = true;
          bots.wake(b.id, `Your terminal agent for "${label}" has been working for ${ranMin} minutes; such work usually takes about ${usual.minutes}. Read it now (termfleet-team read ${h.paneId}) and decide yourself: if it is making progress, leave it and tell Noam one plain line with a new time you will check again; if it is stuck or repeating itself, send it a short correction or replace it with a fresh agent. Do not ask Noam to do anything.`, 'helper-quiet', { about: { pane: h.paneId, kind: 'overlong' } });
        }
      } else if (state !== 'working' || waitingOnAssignedWork) overlong = false;
      // Stopped on an error, a limit or a blocked command: Noam hears it now, once per problem.
      const onScreenAtStart = baseline && state === 'idle' && pane ? stuckOnScreen(screen) : null;
      let { stuck = onScreenAtStart ? `${onScreenAtStart.kind}|${onScreenAtStart.line}` : null } = before;
      if (state === 'idle' && pane) {
        const found = stuckOnScreen(screen);
        const stuckKey = found ? `${found.kind}|${found.line}` : null;
        if (found && stuckKey !== stuck) {
          const what = { error: 'stopped on an error', limit: 'stopped on a usage limit', blocked: 'was blocked' }[found.kind];
          bots.append(b.id, { role: 'stuck', pane: h.paneId, text: `Terminal "${label}" ${what}: ${found.line}` });
          bots.wake(b.id, `Your terminal agent for "${label}" ${what}: "${found.line}". Noam already sees this line in his chat. Read it (termfleet-team read ${h.paneId}), then tell him in plain words what is wrong and what you will do about it.`, 'helper-crashed');
          alert({ title: `${b.name}: a terminal is stuck`, body: `"${label}" ${what}: ${found.line}`.slice(0, 200), url: `/#bot:${b.id}` });
        }
        stuck = stuckKey;
      } else if (state === 'working') stuck = null;
      if (state === 'closed' && away >= 2) seen.delete(key);
      else seen.set(key, { state, away, finishedAt, blocked, workRun, stuck, crashed, overlong, tickAt, blockedSaid, idleSince, silentWoke });
    }
    // The rule: what gives no sign of life, or is finished and not told, ends as lost and is said once.
    try { bots.handOffs.sweep(b.id, { panes, available, now, stateOf }); } catch (error) { console.error('[hand-offs]', error.message); }
    try { recordStatusTruth(panes, { now, extra: askMismatch }); } catch { /* evidence only */ }
    // Order watchdog (Noam 2 Nov, "systemic"): a confirmed order with a check still open never sits idle. When nothing works on it and no question waits for Noam, the bot is woken again with the open checks and the last blocker; after 3 tries Noam is told.
    try {
      const order = bots.read?.(b.id)?.workOrder;
      const watchNow = order?.watch || { count: 0, at: 0, told: false };
      // E-27: an order is never open forever. One whose end was already reached before this start (told, or out of tries before
      // it) ends silently: no row and no push today for something weeks old.
      if (order?.state === 'confirmed' && order.checks?.some((c) => !c.met) && watchNow.count >= 3 && (watchNow.told || (startedAt && Number(watchNow.at) < startedAt))) {
        const fresh = bots.read(b.id); fresh.workOrder = { ...fresh.workOrder, state: 'withdrawn', withdrawnAt: now, withdrawnBy: 'bridge', quiet: true }; bots.write(fresh);
      } else if (available && order?.state === 'confirmed' && order.checks?.some((c) => !c.met)) {
        const busy = bots.running?.has?.(b.id) || (bots.pendingQuestionsFor?.(b.id) || []).length > 0
          || [...live.values()].some((h) => ['working', 'waiting', 'stuck'].includes(stateOf(panes.find((p) => p.id === h.paneId))));
        const msgs = (bots.messages?.(b.id) || []).filter((m) => m.role !== 'start-request');
        const lastAt = Number(msgs.at(-1)?.at) || 0;
        const watch = order.watch || { count: 0, at: 0, told: false };
        if (!busy && lastAt && now - lastAt >= 3 * 60_000 && now - (watch.at || 0) >= 10 * 60_000) {
          const open = order.checks.filter((c) => !c.met).map((c) => c.text).join('; ');
          const lastBot = [...msgs].reverse().find((m) => m.role === 'bot');
          const blocker = [...live.values()].map((h) => agentSays(panes.find((p) => p.id === h.paneId))).find(Boolean) || String(lastBot?.text || '').replace(/\s+/g, ' ').slice(0, 220);
          if (watch.count < 3) {
            bots.wake(b.id, `Noam's work order is still open and nothing is working on it. Checks not met: ${open}. Last known state: "${blocker}". Do not repeat this status. Find the concrete action that resolves it and do it now: send the agent the next step (termfleet-team send), start the right agent, or, only if the single missing thing is Noam's decision or access, ask him once with one question card that names exactly that. No promised check times.`, 'order-open');
            const fresh = bots.read(b.id); fresh.workOrder = { ...fresh.workOrder, watch: { count: watch.count + 1, at: now, told: false } }; bots.write(fresh);
          } else if (!watch.told) {
            // The end, reached now: the order is withdrawn, he sees one row in this chat and one notice, once (E-27, like E-25).
            bots.append(b.id, { role: 'stuck', order: order.id || true, text: `ההזמנה: „${String(order.words || '').slice(0, 160)}”. לא סומן שהיא הושלמה (${open.slice(0, 200)}), והבוט הפסיק לנסות.` });
            alert({ title: `${b.name}: an order ended not done`, body: `Not met: ${open}`.slice(0, 200), url: `/#bot:${b.id}`, force: true });
            const fresh = bots.read(b.id); fresh.workOrder = { ...fresh.workOrder, state: 'withdrawn', withdrawnAt: now, withdrawnBy: 'bridge', watch: { ...watch, told: true, at: now } }; bots.write(fresh);
          }
        }
      }
    } catch { /* the watchdog never blocks the sweep */ }
    for (const w of bots.watches(b.id)) {
      if (w.paused) continue; // paused when Noam closed the bot; kept so it can be turned back on
      const current = head(w.path);
      if (!current) continue;
      if (w.head && w.head !== current) bots.wake(b.id, `New code landed in ${w.path} (commit ${current.slice(0, 8)}). Look at what changed and act on it if it concerns your job.`, 'code-landed');
      if (w.head !== current) bots.setWatch(b.id, { path: w.path, head: current });
    }
  }
}

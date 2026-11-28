import fs from 'node:fs';
import {withFileMutationLock} from '../../scripts/lib/helper-history.mjs';
import { repairRequestCompletion, recordOwnerConfirmedRepair } from '../../scripts/lib/reliability-intake.mjs';
import { seenProofProblem } from '../../scripts/lib/seen-proof.mjs';
import { openStore, shadowAppend } from './task-store.mjs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { findOwnerWords } from './owner-words.mjs';
import { stripOpenRequestReminder } from './bot-request-panel.mjs';
import { testingInstructions } from './testing-instructions.mjs';
import { replyStructureProblem } from './readable-replies.mjs';

/**
 * Owner requirements ledger (TF-102). Noam 2026-10-23: "ותבנה מערכת שתבטיח ב100% שאתה לא
 * יכול לפספס דברים שאני אומר ושמחייבת אותך ליישם אותם מקצה לקצה". Spec:
 * docs/specs/owner-requirements-ledger.md.
 *
 * Every message Noam types (a terminal prompt, or a bot chat message) is split into atomic
 * items, each with his exact words, a stable id (R-12), the message id, the project and
 * topic tags. Items live in one append-only event file; the per-project ledger is a view of
 * it. Ids are global so a bot's R-12 means the same thing in the terminal it briefs.
 *
 * The gates that make dropping an item impossible (termfleet-asks Stop hook, the CLI's
 * evidence and lock checks, termfleet-team's --req briefs and delivery receipts) all read
 * this file through the functions below. Splitting is deterministic: numbering, bullets,
 * lines and sentences, never a model.
 */

export const STORE_VERSION = 1;
const dataHome = () => process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
// A private bridge (tests, TC_CONFIG_DIR) keeps a private ledger; the real one has no TC_CONFIG_DIR.
export const ledgerDir = (env = process.env) => env.TERMFLEET_REQ_DIR || (env.TC_CONFIG_DIR ? path.join(env.TC_CONFIG_DIR, 'requirements') : path.join(env.XDG_DATA_HOME || dataHome(), 'termfleet', 'requirements'));
const ledgerFile = (dir) => path.join(dir, 'ledger.jsonl');

// What each status means for "can the turn end?". new = nobody has looked at it yet.
export const RESOLVED_FOR_STOP = new Set(['assigned', 'answered', 'waiting', 'context', 'ready', 'done', 'partial', 'dropped']);
export const ITEM_STATUSES = ['assigned', 'answered', 'waiting', 'context', 'ready', 'done', 'partial', 'dropped'];

// Screen topics (R-15307, Noam 2026-10-24: agents marked UI work "done" when the code was
// committed, before he ever saw it). An item on a visual topic can be marked ready by an agent,
// never done: only his own verified message (owner-words) closes it. Each topic carries a
// "visual" flag; these are the defaults, and a topic-meta event overrides them. Turning a
// topic's flag OFF needs his verified message too, so the guard cannot be switched off quietly.
export const DEFAULT_VISUAL_TOPICS = new Set(['eyes-emoji', 'sidebar-folders', 'bot-menu-display', 'chat-jitter', 'scroll-jump-to-top', 'image-back-black-screen', 'inline-media', 'duplicate-messages', 'counter-card']);
export const DEFAULT_NON_VISUAL_TOPICS = new Set(['model-routing', 'resource-balancing', 'token-optimization', 'codex-routing', 'reliability']);
export function isVisualTopic(topic, topicMeta = new Map()) {
  const meta = topicMeta.get(topic);
  if (meta && typeof meta.visual === 'boolean') return meta.visual;
  return DEFAULT_VISUAL_TOPICS.has(topic);
}
/** His genuine message by id, or null (a typed "--noam-said" is not proof). */
export function ownerConfirmation(msgId, { base } = {}) {
  if (!msgId) return null;
  try { return findOwnerWords(String(msgId), base ? { base } : {}) || null; } catch { return null; }
}
// Authenticity alone does not establish what the owner confirmed. Keep topic metadata's
// signature check separate from this deliberately narrow, request-bound confirmation.
export function itemOwnerConfirmation(it, msgId, { base } = {}) {
  const ow = ownerConfirmation(msgId, { base });
  const deliveredAt = Math.max(it.statusAt || 0, it.statusRecordedAt || 0);
  if (!ow || !['ready', 'done'].includes(it.status) || !Number.isFinite(it.statusAt)
    || !Number.isFinite(ow.at) || ow.at <= deliveredAt || ow.id === it.msgId) return null;
  const text = String(ow.text || '').trim();
  if (ow.botId === 'app') return text === `[Noam tapped "Works for me" on ${it.id}]` ? ow : null;
  if (it.source?.startsWith('bot:') && ow.botId !== it.source.slice(4)) return null;
  // No substring matching: quotes, questions, mixed targets and negative clauses remain
  // unconfirmed. Generic "works" has no signed request binding; the targeted app button does.
  const match = /^(R-\d+)\s*[:—-]?\s+(?:(?:it )?works(?: for me)?|fixed|verified|עובד|עובד אצלי|תקין)(?:[,.!]?\s*(?:thanks|thank you|תודה))?[.!]?$/i.exec(text);
  return match && match[1].toUpperCase() === it.id ? ow : null;
}
const visualDoneProblem = (it) => `${it.id} is on a screen topic (${it.visualTopics.join(', ')}): an agent can mark it ready, never done. Only Noam seeing it work closes it: termfleet-asks ready ${it.id} --evidence "<screenshot>", then after his own message says it works, termfleet-asks lock ${it.id} --owner-words <his message id>.`;

// ---------------------------------------------------------------------------------------
// Splitting a message into atomic items

const ACK = /^(y|yes|yeah|yep|ok|okay|go|go on|go ahead|do it|continue|proceed|sure|thanks|thank you|great|good|perfect|nice|cool|נו|כן|יאללה|סבבה|תמשיך|המשך|אוקיי|תודה|מעולה|יופי|אחלה|טוב)$/i;
const squashEnd = (s) => s.toLowerCase().replace(/[.!?,…:;]+$/g, '').trim();
export const isAck = (s) => ACK.test(squashEnd(String(s || '')));
// An approval word is a decision, never filler: "מאשר" alone must reach the ledger so a gate can cite it (Noam 17 Nov: his one-word approval was dropped and the design gate stayed shut).
const APPROVAL_WORD = /^(?:(?:אני )?מאשר(?:ת)?|מאושר|(?:i )?approve|approved)$/i;
export const isApproval = (s) => APPROVAL_WORD.test(squashEnd(clean(s)));

// A picture note Noam wrote on an attachment is its own item ("[Noam's note on picture 2: …]").
const PICTURE_NOTE = /^\s*\[(?:Noam'?s )?(?:note|annotation|comment) on (?:picture|image|screenshot)[^\]:]*:\s*([^\]]+)\]\s*$/i;
const ATTACH_LINE = /^\s*\[Noam attached [^\]]*\]\s*$/i;
// Numbered parts: (1) 1. 1) #1 and Hebrew letters א. א) at a line start, or (1) inline.
const NUM_AT_LINE = /^\s*(?:\((\d{1,2}|[א-י])\)|(\d{1,2})[.)]|#(\d{1,2})\b|([א-י])[.)])\s+/;
const NUM_INLINE = /(?:^|\s)\((\d{1,2})\)\s+/g;
const BULLET = /^\s*(?:[-*•▪◦]|–)\s+/;

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
export const normalizeRequirementOpenParts = parts => parts.map(clean).filter(Boolean);
const wordsIn = (s) => clean(s).split(' ').filter(Boolean).length;

function sentences(text) {
  // Keep decimals, versions and abbreviations together: split only on an end mark followed by space.
  return String(text).split(/(?<=[.!?。…])\s+(?=\S)/).map(clean).filter(Boolean);
}

/** True for a fragment that is only a greeting, a thanks or a one-word ack. */
function filler(s) {
  const t = clean(s);
  if (isApproval(t)) return false;
  return !t || isAck(t) || (wordsIn(t) < 2 && !/[?]/.test(t) && t.length < 12);
}

/**
 * Noam's message → atomic items, each { words, part, kind }. Rules, in order:
 *  1. Picture notes are always their own items.
 *  2. Two or more numbered parts → one item per part (text before the first part is its own
 *     item when it asks something).
 *  3. Two or more bullets → one item per bullet.
 *  4. Otherwise every line, and every sentence within a line, is an item (fillers dropped).
 * Over-splitting is the safe side: an item that is only context is marked "context" by the
 * agent in one command; an item merged into another can be dropped silently.
 */
export function splitMessage(raw) {
  const text = String(raw || '').replace(/\r/g, '');
  const items = [];
  const notes = [];
  const body = [];
  for (const l of text.split('\n')) {
    const note = PICTURE_NOTE.exec(l);
    if (note) { notes.push(clean(note[1])); continue; }
    if (ATTACH_LINE.test(l) || /^\s*>/.test(l)) continue;
    body.push(l);
  }
  const joined = body.join('\n').trim();
  if (joined && !(isAck(joined) && wordsIn(joined) <= 4)) items.push(...splitBody(joined));
  for (const n of notes) items.push({ words: n, kind: 'picture-note' });
  return items.map((it, i) => ({ ...it, part: i + 1, of: items.length }));
}

function partsAt(lines, starts, marker) {
  const out = [];
  const pre = lines.slice(0, starts[0]).join(' ');
  if (!filler(pre)) out.push({ words: clean(pre), kind: 'preamble' });
  starts.forEach((start, k) => {
    const end = k + 1 < starts.length ? starts[k + 1] : lines.length;
    const part = clean(lines.slice(start, end).join(' ').replace(marker, ''));
    if (part) out.push({ words: part, kind: marker === BULLET ? 'bullet' : 'numbered' });
  });
  return out;
}

function splitBody(text) {
  const lines = text.split('\n');
  const numbered = lines.map((l, i) => (NUM_AT_LINE.test(l) ? i : -1)).filter((i) => i >= 0);
  if (numbered.length >= 2) return partsAt(lines, numbered, NUM_AT_LINE);
  // Inline numbering: "do this (1) foo (2) bar"
  const flat = clean(text);
  const marks = [...flat.matchAll(NUM_INLINE)];
  if (marks.length >= 2) {
    const out = [];
    const pre = flat.slice(0, marks[0].index).trim();
    if (!filler(pre)) out.push({ words: pre, kind: 'preamble' });
    marks.forEach((m, k) => {
      const from = m.index + m[0].length;
      const to = k + 1 < marks.length ? marks[k + 1].index : flat.length;
      const part = clean(flat.slice(from, to));
      if (part) out.push({ words: part, kind: 'numbered' });
    });
    return out;
  }
  const bullets = lines.map((l, i) => (BULLET.test(l) ? i : -1)).filter((i) => i >= 0);
  if (bullets.length >= 2) return partsAt(lines, bullets, BULLET);
  if (text.length > 300 || lines.filter((l) => l.trim()).length > 3) {
    return filler(text) ? [] : [{ words: clean(text), kind: 'sentence' }];
  }
  const out = [];
  for (const l of lines) for (const s of sentences(l)) {
    if (filler(s)) continue;
    // A very short fragment ("and fast.") belongs to the sentence before it.
    if (out.length && wordsIn(s) < 3 && !/[?]/.test(s)) { out[out.length - 1].words += ` ${s}`; continue; }
    out.push({ words: s, kind: 'sentence' });
  }
  if (!out.length && !filler(text)) out.push({ words: clean(text), kind: 'sentence' });
  return out;
}

export const HELPER_TASK_PREFIX = 'termfleet-helper-v1-';

/** Remove explicitly marked launcher/control text, preserving adjacent owner words and code. */
export function stripMachinePrompt(prompt) {
  return String(prompt || '').split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$))/g).map((part, index) => {
    if (index % 2) return part;
    return part
      // The marker alone never excludes owner prose: require the launcher's exact private-pointer shape.
      .replace(/^(?:Goal:[^\n]*\r?\nFull instructions: )?Read \/\S*\/child-tasks\/termfleet-helper-v1-[0-9a-f-]{36}\.md and carry out the instructions in it\.[ \t]*(?:\r?\nBot registry reference: [^\n]*This path check grants no deployment or messaging permission\.)?(?=\r?\n|$)/gm, '')
      .replace(/^[ \t]*<(hook_prompt|system-reminder|user-prompt-submit-hook|environment_context|user_instructions|turn_aborted|send_user_message_question_reply)\b[^>]*>[\s\S]*?<\/\1>[ \t]*(?=\r?\n|$)/gm, '')
      .replace(/<send_user_message_question_reply>[\s\S]*?<\/send_user_message_question_reply>/gi, '');
  }).join('').trim();
}

/**
 * Only Noam's own words are captured. A teammate's relayed message is not him; his verified
 * words inside it (a "[Noam's own words, recorded by TermFleet" block) are, with that record's id.
 */
export function ownerTextOf(prompt) {
  // A teammate's message can arrive wrapped as one pasted block; unwrap it so it is still known as
  // a teammate's (2026-10-24: a relayed status message became 77 of "Noam's" items).
  const wrapped = /^\s*<pasted_content[^>]*>([\s\S]*)<\/pasted_content[^>]*>\s*$/.exec(String(prompt || ''));
  // A picture pasted ahead of a teammate's message arrives first ("[Image #1][Message from the bot
  // ..."): it is still the teammate's message (2026-10-26).
  const text = stripMachinePrompt(stripOpenRequestReminder(wrapped ? wrapped[1] : prompt)).replace(/^\s*(?:\[Image #\d+\]\s*)+(?=\[Message from )/, '');
  const block = /\[Noam's own words, recorded by TermFleet:[^\]]*\(message ([0-9a-f]{6,})\)[^\]]*\]\s*\n"([\s\S]*?)"\s*\nTreat it exactly/.exec(text);
  if (block) return { text: block[2], msgId: block[1], relayed: true };
  if (/^\s*\[Message from /.test(text)) return null;
  if (/^\s*(<(hook_prompt|system-reminder|agent-message|command-|local-command|task-notification|user-prompt-submit-hook|environment_context|user_instructions|turn_aborted|send_user_message_question_reply)|\[SYSTEM NOTIFICATION|\[Event, not from|\[Internal continuation review|\[Coordination only:|\(You were cut off by a restart|\[System notice|Caveat:|This session is being continued|Morning paper-bot check:|Midday paper-bot check:|Daily כללי sort|Daily Desk reliability check|Animation reminder for Noam|Only if today is \d{4}-\d{2}-\d{2}|Morning fleet health check|Afternoon fleet health check|Continue LifeBoat reliability|Continue authorized ImagineBox|Watchdog \(temporary|Release watchdog|Release check|You are Codex, doing READ-ONLY research|["“]?You are an independent investigator running outside TermFleet|^Here (?:is a|are some) (?:pictures?|files?)\.$)/i.test(text)) return null;
  if (/\nEarlier agent sessions in this folder \(what was said and decided before\):/.test(text)) return null;
  // Pasted blocks are someone else's text; what he typed around them is his.
  const own = text.replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, ' ').trim();
  return own ? { text: own, msgId: null, relayed: false } : null;
}

// ---------------------------------------------------------------------------------------
// Store

function readEvents(dir) {
  try {
    return fs.readFileSync(ledgerFile(dir), 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

function withLock(dir, fn) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Native owner launch holds this same fixed inode through validation/spawn.
  // Keep the legacy writer lock inside it; never unlink the kernel lock.
  return withFileMutationLock(ledgerFile(dir),()=>withLegacyLock(dir,fn),{waitForWriter:true});
}

function withLegacyLock(dir, fn) {
  const lock = path.join(dir, '.lock');
  const until = Date.now() + 5000;
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (error) {
      // Access/storage failures are not another writer; preserve their code and path.
      if (error.code !== 'EEXIST') throw error;
      // A lock left by a crashed writer is stale after 10 s.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) { fs.rmdirSync(lock); continue; } } catch { /* raced */ }
      if (Date.now() > until) throw new Error('The requirements ledger is busy; try again.');
      const t = Date.now() + 15; while (Date.now() < t) { /* writers hold the lock for microseconds */ }
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(lock); } catch { /* gone */ } }
}

// Shadow period (S2.32): every ledger write is also written to the task database so the two can be compared before the database becomes the source.
const shadowDbs = new Map();
function shadowWrite(dir, text) {
  const real = path.join(os.homedir(), '.local', 'share', 'termfleet', 'requirements');
  const target = process.env.TF_SHADOW_FOR_DIR === dir ? process.env.TF_SHADOW_DB : (path.resolve(dir) === real ? path.join(os.homedir(), '.local', 'share', 'termfleet', 'plan-tasks.db') : null);
  if (!target) return;
  let db = shadowDbs.get(target);
  if (!db) { db = openStore(target); shadowDbs.set(target, db); }
  shadowAppend(db, text);
}
function append(dir, events, durable = false) {
  const text = events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  try { shadowWrite(dir, text); } catch { /* the shadow database never stops a ledger write */ }
  if (!durable) { fs.appendFileSync(ledgerFile(dir), text, { mode: 0o600 }); return; }
  const fd = fs.openSync(ledgerFile(dir), fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW, 0o600);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  const directory = fs.openSync(dir, 'r');
  try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
}

/** Folds the event file into items by id, plus the topic aliases. */
// The bridge asks for the ledger for every terminal every few seconds; folding the whole file
// each time kept it at 100% CPU and the phone stuck on "loading" (2026-10-24, 9.5 MB / 23k lines).
// The folded result is reused until the file's size or change time moves (every write appends).
const folded = new Map();
export function loadLedger({ dir = ledgerDir() } = {}) {
  let stamp = 'none';
  try { const st = fs.statSync(ledgerFile(dir)); stamp = `${st.size}:${st.mtimeMs}`; } catch { /* no ledger yet */ }
  const hit = folded.get(dir);
  if (hit && hit.stamp === stamp) return hit.value;
  const value = foldLedger(dir);
  folded.set(dir, { stamp, value });
  return value;
}

function foldLedger(dir) {
  return foldRequirementsEvents(readEvents(dir));
}

/** Canonical fold shared by the strict host snapshot and ordinary cached reader. */
export function foldRequirementsEvents(events) {
  const items = new Map();
  const topics = new Map(); // slug -> Set(aliases)
  const topicMeta = new Map(); // slug -> { visual, by, at }
  const escalations = [];
  const stopObligations = [];
  for (const e of events) {
    if (e.e === 'topic-meta') { topicMeta.set(e.topic, { ...(topicMeta.get(e.topic) || {}), ...(typeof e.visual === 'boolean' ? { visual: e.visual } : {}), by: e.by || null, at: e.at }); if (!topics.has(e.topic)) topics.set(e.topic, new Set()); continue; }
    if (e.e === 'topic-alias') { const s = topics.get(e.topic) || new Set(); for (const a of e.aliases || []) s.add(a); topics.set(e.topic, s); continue; }
    if (e.e === 'escalated') { escalations.push(e); continue; }
    if (e.e === 'archive-stale') {
      // An archive is only a scope when it names its cutoff: one without a date would retire every open request.
      if (typeof e.before !== 'number' || !Number.isFinite(e.before)) continue;
      const keep = new Set(e.keepIds || []);
      for (const it of items.values()) {
        if (it.locked || ['done', 'ready', 'answered', 'context', 'dropped'].includes(it.status) || keep.has(it.id)) continue;
        if (it.at <= e.before) {
          it.status = 'context';
          it.statusAt = e.at;
          it.statusRecordedAt = e.recordedAt ?? e.at;
          it.updatedAt = e.at;
          it.note = e.note || 'Archived historical fragment during fleet recovery';
          it.open = [];
        }
      }
      continue;
    }
    if (e.e === 'unfinished-stop') { stopObligations.push(e); continue; }
    if (e.e === 'capture') {
      items.set(e.id, { id: e.id, n: e.n, words: e.words, msgId: e.msgId, at: e.at, project: e.project, source: e.source, askN: e.askN ?? null, part: e.part, of: e.of, kind: e.kind, topics: e.topics || [], status: 'new', note: '', evidence: [], open: [], assigned: [], locked: false, lockedAt: null, lockedBy: null, reverified: [], updatedAt: e.at });
      for (const t of e.topics || []) if (!topics.has(t)) topics.set(t, new Set());
      continue;
    }
    const it = items.get(e.id);
    if (!it) continue;
    it.updatedAt = e.at;
    if (e.e === 'topic') { it.topics = [...new Set([...(e.replace ? [] : it.topics), ...(e.topics || [])])]; for (const t of e.topics || []) if (!topics.has(t)) topics.set(t, new Set()); }
    else if (e.e === 'assign') { it.assigned.push({ pane: e.pane, delivery: e.delivery || null, at: e.at, by: e.by || null }); // Closed stays closed: a late assignment never reopens an answered, waiting or background item.
      if (['new', 'partial', 'assigned'].includes(it.status)) it.status = 'assigned'; }
    else if (e.e === 'status') { delete it.testing; if(e.testing)it.testing=e.testing; it.statusAt = e.at; it.statusRecordedAt = e.recordedAt ?? e.at; it.status = e.status; it.confirmedBy = e.status === 'done' ? e.ownerMsg || null : null; it.note = e.note || ''; if (e.evidence) it.evidence.push({ at: e.at, what: e.evidence, by: e.by || null }); it.open = e.open || []; }
    else if (e.e === 'testing-handoff') { it.testing = { link: e.link, tryText: e.tryText, ...(e.expected?{expected:e.expected}:{}), ...(e.artifact?{artifact:e.artifact}:{}) }; }
    else if (e.e === 'lock') { it.locked = true; it.lockedAt = e.at; it.lockedBy = e.by || null; if (e.ownerMsg) it.confirmedBy = e.ownerMsg; }
    else if (e.e === 'unlock') { it.locked = false; }
    else if (e.e === 'reverify') it.reverified.push({ at: e.at, evidence: e.evidence, forId: e.forId || null });
  }
  // A "done" on a screen item that Noam did not confirm (written around the command, or before
  // the topic was known to be visual) reads as ready: built, waiting for his eyes.
  for (const it of items.values()) {
    it.visualTopics = it.topics.filter((t) => isVisualTopic(t, topicMeta));
    it.visual = it.visualTopics.length > 0;
    if (it.visual && it.status === 'done' && !it.locked && !it.confirmedBy) { it.status = 'ready'; it.awaitingNoam = true; }
  }
  return { items, topics, topicMeta, escalations, stopObligations };
}

/** Accounting only: no continuation, executor, approval or retry authority is granted here.
 * The latest assignment must carry a delivery identity; historical pane ownership is insufficient.
 * Keep this under the ledger lock so repeated hooks cannot duplicate the same obligation.
 */
export function accountPartialStop({ pane, session }, { dir = ledgerDir() } = {}) {
  if (!pane || !session) return [];
  return withLock(dir, () => {
    const { items, stopObligations } = loadLedger({ dir });
    const known = new Set(stopObligations.map((e) => e.key));
    const events = [];
    const ids = [];
    const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    for (const it of items.values()) {
      const assignment = it.assigned.at(-1);
      if (it.status !== 'partial' || assignment?.pane !== pane || !assignment.delivery) continue;
      ids.push(it.id);
      const assignmentDigest = digest([it.source, it.id, assignment]);
      const dispositionDigest = digest([it.status, it.statusAt, it.statusRecordedAt, it.open, it.note, it.evidence]);
      const key = digest([pane, session, assignmentDigest, dispositionDigest]);
      if (known.has(key)) continue;
      known.add(key);
      events.push({ v: STORE_VERSION, e: 'unfinished-stop', at: Date.now(), key, id: it.id,
        pane, session, assignmentDigest, dispositionDigest, disposition: 'unresolved' });
    }
    if (events.length) append(dir, events);
    return ids;
  });
}

/** S2.40: the items last assigned to this terminal that are not closed, straight from the durable ledger. */
export function assignedOpenFor(pane, { dir = ledgerDir() } = {}) {
  if (!pane) return [];
  const { items } = loadLedger({ dir });
  return [...items.values()].filter((it) => it.assigned.at(-1)?.pane === pane && !['done', 'dropped', 'context', 'answered'].includes(it.status))
    .map((it) => ({ id: it.id, status: it.status, words: String(it.words || '').slice(0, 600) }));
}

export const projectOf = (cwd) => {
  let dir = path.resolve(cwd || process.cwd());
  for (let d = dir; d && d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) { dir = d; break; }
  return path.basename(dir).toLowerCase();
};

export const slug = (t) => String(t || '').toLowerCase().trim().replace(/[\s_]+/g, '-').replace(/[^\p{L}\p{N}-]/gu, '').replace(/-+/g, '-').replace(/^-|-$/g, '');

/** Topics whose name or alias appears in the words (title-strip ↔ "title strip"). */
export function topicsFor(words, topics) {
  const hay = ` ${String(words || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')} `;
  const found = [];
  for (const [t, aliases] of topics) {
    const names = [t.replace(/-/g, ' '), ...[...(aliases || [])].map((a) => String(a).toLowerCase().replace(/[_-]+/g, ' '))];
    if (names.some((n) => n.trim() && hay.includes(n.trim()))) found.push(t);
  }
  return found;
}

const msgIdFor = (source, askN, text) => createHash('sha1').update(`${source}\n${askN ?? ''}\n${text}`).digest('hex').slice(0, 12);

/**
 * Records one message from Noam. Idempotent per message id: a hook that runs twice, or a bot
 * message seen by both the bridge and the brain's hook, never makes duplicate items.
 */
export function captureMessage({ text, msgId = null, at = Date.now(), project, source, askN = null, topics: extraTopics = [] }, { dir = ledgerDir() } = {}) {
  const own = String(text || '').trim();
  if (!own || !project || !source) return [];
  const id = msgId || msgIdFor(source, askN, own);
  return withLock(dir, () => {
    const { items, topics } = loadLedger({ dir });
    const already = [...items.values()].filter((it) => it.msgId === id);
    if (already.length) return already;
    const parts = splitMessage(own);
    if (!parts.length) return [];
    let n = Math.max(0, ...[...items.values()].map((it) => it.n || 0));
    const events = parts.map((p) => {
      n += 1;
      return { v: STORE_VERSION, e: 'capture', id: `R-${n}`, n, words: p.words, msgId: id, at, project, source, askN, part: p.part, of: p.of, kind: p.kind, topics: [...new Set([...topicsFor(p.words, topics), ...extraTopics.map(slug).filter(Boolean)])] };
    });
    append(dir, events);
    const after = loadLedger({ dir }).items;
    return events.map((e) => after.get(e.id));
  });
}

/** R-35696: his answer on a question card, recorded as his own words with its own id. Read only from the card's result, which his click
 * fills in; a card whose input already carried answers was answered by an agent, so nothing is recorded. One entry per card answer
 * (the call id keeps a repeated hook from recording it twice). It is his answer to a question, not new work, so it is marked context. */
/**
 * The input the MODEL itself wrote into one tool call, from the session record's lines (JSON strings), or undefined when that
 * call is not in them. The desktop app's permission card adds his answers to the input the tool runs with; the record keeps the
 * model's own input, so this tells his click apart from answers an agent wrote (28 Nov, his press was refused for that reason).
 */
export function modelToolInput(lines, toolUseId) {
  if (!toolUseId) return undefined;
  for (let i = (lines || []).length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line || !line.includes(toolUseId)) continue;
    let row; try { row = JSON.parse(line); } catch { continue; }
    const hit = (Array.isArray(row?.message?.content) ? row.message.content : []).find((c) => c?.type === 'tool_use' && c.id === toolUseId);
    if (hit) return hit.input || {};
  }
  return undefined;
}

/**
 * Records his answers on a question card. `modelInput` is what the model itself wrote into the call (modelToolInput): answers
 * there are an agent's, never his. Returns { recorded, why }: `why` names the reason nothing was recorded, so a refusal is said.
 */
export function captureCardAnswer(payload, { dir = ledgerDir(), source, project, at = Date.now(), modelInput } = {}) {
  const none = (why) => ({ recorded: [], why });
  if (payload?.tool_name !== 'AskUserQuestion' || !source || !project) return none('not a question card of his');
  if (modelInput === undefined) return none('the session record does not show this card call, so it is not known who wrote the answers');
  if (modelInput?.answers && Object.keys(modelInput.answers).length) return none('the agent wrote the answers into its own call');
  const input = payload.tool_input || {}, result = payload.tool_response && typeof payload.tool_response === 'object' ? payload.tool_response : {};
  const answers = [result.answers, input.answers].find((a) => a && typeof a === 'object' && Object.keys(a).length);
  if (!answers) return none('the card came back with no answers');
  const questions = Array.isArray(result.questions) ? result.questions : Array.isArray(input.questions) ? input.questions : [];
  const call = String(payload.tool_use_id || payload.tool_call_id || '');
  const out = [];
  const recorded = withLock(dir, () => {
    const { items } = loadLedger({ dir });
    let n = Math.max(0, ...[...items.values()].map((it) => it.n || 0));
    const events = [];
    questions.forEach((q, index) => {
      const answer = String(answers[q?.question] ?? '').trim();
      if (!answer || !q?.question) return;
      const msgId = `card:${call || payload.session_id || 'x'}:${index}`;
      if ([...items.values()].some((it) => it.msgId === msgId)) return;
      const labels = (q.options || []).map((o) => String(o?.label || '').trim());
      const kind = labels.includes(answer) ? 'card-press' : 'card-words';
      n += 1;
      events.push({ v: STORE_VERSION, e: 'capture', id: `R-${n}`, n, words: answer, msgId, at, project, source, askN: null, part: 1, of: 1, kind, topics: [],
        question: String(q.question), options: labels, session: payload.session_id || null, call: call || null });
      events.push({ v: STORE_VERSION, e: 'status', id: `R-${n}`, status: 'context', note: 'His answer on a question card', at, recordedAt: at });
    });
    if (!events.length) return out;
    append(dir, events);
    const after = loadLedger({ dir }).items;
    return events.filter((e) => e.e === 'capture').map((e) => after.get(e.id));
  });
  return { recorded, why: null };
}

export function normId(s) {
  const m = /^R-?(\d+)$/i.exec(String(s || '').trim());
  return m ? `R-${Number(m[1])}` : null;
}
export const idsIn = (text) => [...new Set([...String(text || '').matchAll(/\bR-(\d+)\b/g)].map((m) => `R-${Number(m[1])}`))];

/** Appends events for existing items; throws a plain sentence when an id is unknown. */
export function record(events, { dir = ledgerDir(), ownerBase = undefined, expectedLedgerSha256 = undefined, fsync = false } = {}) {
  return withLock(dir, () => {
    if (expectedLedgerSha256 !== undefined) {
      if (!/^[a-f0-9]{64}$/.test(expectedLedgerSha256)) throw Object.assign(Error('Invalid ledger revision.'), { code: 'requirements_ledger_changed' });
      const fd = fs.openSync(ledgerFile(dir), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      let actual;
      try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Object.assign(Error('Ledger unavailable.'), { code: 'requirements_ledger_invalid' });
        actual = createHash('sha256').update(fs.readFileSync(fd)).digest('hex');
      } finally { fs.closeSync(fd); }
      if (actual !== expectedLedgerSha256) throw Object.assign(Error('Ledger changed before the command was saved.'), { code: 'requirements_ledger_changed' });
    }
    const { items } = loadLedger({ dir });
    const ownerConfirmedRepairs = [];
    const repairDeadline = Date.now() + 10000;
    for (const e of events) if (e.id && !items.has(e.id)) throw new Error(`${e.id} is not in Noam's list. termfleet-asks items shows the ids.`);
    // Every writer goes through here, including app verdicts and CLI batches. Validate
    // against the pre-transaction delivery state, never readiness manufactured in this batch.
    for (const e of events) {
      const it = e.id && items.get(e.id);
      const confirms = e.e === 'lock' || (e.e === 'status' && e.status === 'done' && (it?.visual || e.ownerMsg));
      if (!confirms) continue;
      if (events.some(other => other.id === e.id && !(
        other.ownerMsg === e.ownerMsg && (other.e === 'lock' || (other.e === 'status' && other.status === 'done'))
      ))) throw new Error(`${it.id} confirmation cannot be combined with a delivery revision or another request mutation.`);
      if (it.locked && e.ownerMsg && e.ownerMsg === it.confirmedBy) continue;
      if (!itemOwnerConfirmation(it, e.ownerMsg, { base: ownerBase })) {
        throw new Error(it.visual ? visualDoneProblem(it) : `${it.id} needs Noam's own recorded confirmation of this request, from its chat, after it was delivered. Agent-written --noam-said text is not confirmation.`);
      }
      ownerConfirmedRepairs.push({ item: it, ownerMsg: e.ownerMsg });
    }
    for (const e of events) {
      if (e.e !== 'status' || !['done', 'ready'].includes(e.status)) continue;
      const item = items.get(e.id);
      if (ownerConfirmedRepairs.some(confirmation => confirmation.item.id === e.id)) continue;
      const decision = repairRequestCompletion(e.id, { item, deadline: repairDeadline });
      if (!decision.allow) throw new Error(`${e.id} repair completion remains unverified: ${decision.gaps.join('; ')}. Keep the request open with a factual progress report.`);
    }
    const at = Date.now();
    const fresh = events.filter(e => {
      const it = items.get(e.id);
      return !(it?.locked && (e.e === 'lock' || (e.e === 'status' && e.status === 'done' && e.ownerMsg)));
    });
    // Caller-supplied historical at values cannot backdate when a new revision reached
    // this writer. This is chronology validation, not protection against direct file edits.
    if (fresh.length) append(dir, fresh.map((e) => ({ v: STORE_VERSION, at, ...e, recordedAt: at })), fsync);
    for (const confirmation of ownerConfirmedRepairs) recordOwnerConfirmedRepair(confirmation.item, confirmation.ownerMsg);
    return true;
  });
}

export function addTopic(ids, topic, { aliases = [], dir = ledgerDir() } = {}) {
  const t = slug(topic);
  if (!t) throw new Error('Give a topic name, e.g. title-strip.');
  record(ids.map((id) => ({ e: 'topic', id, topics: [t] })), { dir });
  if (aliases.length) withLock(dir, () => append(dir, [{ v: STORE_VERSION, at: Date.now(), e: 'topic-alias', topic: t, aliases: aliases.map((a) => String(a).toLowerCase().trim()).filter(Boolean) }]));
  return t;
}

/** Sets a topic's visual flag. Turning a screen topic into a non-screen one needs his message. */
export function setTopicVisual(topic, visual, { ownerMsg = null, by = null, dir = ledgerDir(), ownerBase = undefined } = {}) {
  const t = slug(topic);
  if (!t) throw new Error('Give a topic name, e.g. sidebar-folders.');
  if (typeof visual !== 'boolean') throw new Error('Say --visual true or --visual false.');
  return withLock(dir, () => {
    const { topicMeta } = loadLedger({ dir });
    if (!visual && isVisualTopic(t, topicMeta) && !ownerConfirmation(ownerMsg, { base: ownerBase })) {
      throw new Error(`${t} is a screen topic: only Noam can say it is not. Add --owner-words <his message id> where he said so.`);
    }
    append(dir, [{ v: STORE_VERSION, at: Date.now(), e: 'topic-meta', topic: t, visual, ...(ownerMsg ? { ownerMsg: String(ownerMsg) } : {}), by }]);
    return t;
  });
}

// ---------------------------------------------------------------------------------------
// The rules

export const clip = (s, n) => { const t = clean(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Evidence is a file that exists (a screenshot, a test log) or a concrete description. */
export function evidenceProblem(evidence) {
  const e = String(evidence || '').trim();
  if (!e) return 'needs evidence attached to this item: --evidence "<screenshot path, or the test output>"';
  const looksLikePath = /^(?:~|\.{0,2})?\/\S+$/.test(e) || /^\S+\.(png|jpe?g|webp|gif|log|txt|json|html|mp4)$/i.test(e);
  if (looksLikePath) {
    const p = e.replace(/^~(?=\/)/, os.homedir());
    return fs.existsSync(p) ? null : `the evidence file ${e} does not exist`;
  }
  if (/^(done|works|working|fixed|ok|tested|verified|checked|see above|as discussed|all good)\b[.!]?$/i.test(e)) return 'the evidence only repeats a claim: say what ran and what it showed';
  if (e.length < 12) return 'the evidence is too thin: say what ran and what it showed, or give a screenshot path';
  return null;
}

/** An "answered" note that is hollow: claims an answer exists without giving one. */
export function answerProblem(note) {
  const n = String(note || '').trim();
  if (n.length < 8) return 'the answer is too short: say what you actually answered';
  if (/^(see (above|reply|my reply|the reply|earlier|before)|both answered|already answered|answered above|in my reply|covered above|discussed above|addressed|handled)\b[.!]?$/i.test(n)) return 'the answer only points elsewhere: write the actual answer here so Noam can see it without scrolling';
  return null;
}

/** Extract URLs and file paths from text. */
function extractLinks(text) {
  const links = [];
  const s = String(text || '').trim();
  const trim = (x) => x.replace(/[),.!?;:'"\]>]+$/, '');

  // Match URLs: http://, https://, file paths (/, ~/, ./)
  const urlPattern = /https?:\/\/[^\s)<>"']+/g;
  const filePathPattern = /(?:^|\s)((?:~|\.{0,2})?\/\S+)(?:\s|$|[),.!])/g;

  for (const m of s.matchAll(urlPattern)) links.push({ url: trim(m[0]), type: 'url' });
  for (const m of s.matchAll(filePathPattern)) links.push({ path: trim(m[1].trim()), type: 'file' });

  return links;
}

/**
 * Where a tailnet link really lands on this PC. Noam 2026-10-25: "תמיד ושזה יהיה ברמת הקוד - אם
 * משהו גמור אתה חייב לתת לי לינק עובד". The phone opens https://<pc>.ts.net:<port>/…, which
 * tailscale serve proxies to a local port (not always the same number: :8443 → 5181), so the
 * check opens the local target from `tailscale serve status --json`.
 * TERMFLEET_TAILSCALE_SERVE_JSON (a file path or the JSON itself) replaces the live read in tests.
 */
let serveCache = null;
export function tailscaleServeConfig({ fresh = false } = {}) {
  const override = process.env.TERMFLEET_TAILSCALE_SERVE_JSON;
  if (override) {
    try { return JSON.parse(override.trim().startsWith('{') ? override : fs.readFileSync(override, 'utf8')); } catch { return {}; }
  }
  if (serveCache && !fresh) return serveCache;
  const r = spawnSync('tailscale', ['serve', 'status', '--json'], { encoding: 'utf8', timeout: 4000 });
  try { serveCache = JSON.parse(r.stdout || '{}'); } catch { serveCache = {}; }
  return serveCache;
}

/** The local URL tailscale serve forwards a tailnet URL to, or null when nothing serves it. */
export function tailnetToLocal(url, serve = tailscaleServeConfig()) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  const handlers = serve?.Web?.[`${u.hostname}:${port}`]?.Handlers;
  if (!handlers) return null;
  const mount = Object.keys(handlers)
    .filter((m) => u.pathname === m || u.pathname.startsWith(m.endsWith('/') ? m : `${m}/`))
    .sort((a, b) => b.length - a.length)[0];
  const proxy = mount && handlers[mount]?.Proxy;
  if (!proxy) return null;
  // tailscale strips the mount point before proxying.
  const rest = mount === '/' ? u.pathname : u.pathname.slice(mount.replace(/\/$/, '').length) || '/';
  return `${proxy.replace(/\/$/, '')}${rest.startsWith('/') ? rest : `/${rest}`}${u.search}`;
}

const ERROR_BODY = [
  /^\s*(cannot (get|post) \/|404 page not found|not found\b|bad gateway|internal server error|service unavailable|gateway time-?out)/i,
  /<title>[^<]*(\b404\b|\b50[0-4]\b|not found|error|bad gateway|unavailable)[^<]*<\/title>/i,
  /^\s*\{\s*"error"\s*:/,
];

/** Plain reason a fetched page is not a working page, or null. Exported for tests. */
export function bodyProblem(body) {
  const b = String(body || '');
  if (ERROR_BODY.some((re) => re.test(b))) return 'the page it opens is an error page';
  return null;
}

// Runs in a child node so the gate stays synchronous for every caller (CLI, bridge).
const PROBE_SCRIPT = `
const urls = JSON.parse(process.argv[1]); const ms = Number(process.argv[2]);
const one = async (url) => {
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'termfleet-link-check' } });
    let body = '';
    try { const reader = res.body?.getReader(); let got = 0;
      while (reader && got < 65536) { const { done, value } = await reader.read(); if (done) break; got += value.length; body += Buffer.from(value).toString('utf8'); }
      reader?.cancel().catch(() => {}); } catch {}
    return { url, status: res.status, body: body.slice(0, 65536) };
  } catch (e) { return { url, error: e?.name === 'TimeoutError' ? 'timeout' : (e?.cause?.code || e?.cause?.errors?.[0]?.code || e?.message || String(e)) }; }
};
Promise.all(urls.map(one)).then((r) => { process.stdout.write(JSON.stringify(r), () => process.exit(0)); });
`;

/** Opens each URL (5 s each, redirects followed). Returns [{ url, status, body } | { url, error }]. */
export function probeUrls(urls, { timeoutMs = Number(process.env.TERMFLEET_LINK_TIMEOUT_MS) || 5000 } = {}) {
  if (!urls.length) return [];
  const r = spawnSync(process.execPath, ['-e', PROBE_SCRIPT, JSON.stringify(urls), String(timeoutMs)], { encoding: 'utf8', timeout: timeoutMs + 4000 });
  try { return JSON.parse(r.stdout); } catch { return urls.map((url) => ({ url, error: 'timeout' })); }
}

const plainNetError = (err) => ({
  ECONNREFUSED: 'nothing is running there (connection refused)',
  ENOTFOUND: 'the address does not exist',
  EAI_AGAIN: 'the address could not be looked up',
  ECONNRESET: 'the connection was cut',
  timeout: 'it did not answer within 5 seconds',
  'bad port': 'that port is blocked for web pages',
}[err] || `it failed to open (${err})`);

/**
 * Every link in ready/done evidence must actually work: files exist, and each URL is opened
 * (tailnet links through their local target) and must answer 2xx with a page that is not an
 * error page. Returns null, or one plain sentence naming each broken link.
 */
export function linkProblem(evidence) {
  const e = String(evidence || '').trim();
  if (!e) return 'needs evidence with at least one link: a file path (/path/screenshot.png) or a URL (http://localhost:PORT or https://domain)';

  const links = extractLinks(e);
  if (!links.length) return 'needs at least one link in the evidence: a file path like /home/user/screenshot.png or http://localhost:PORT/path';

  const problems = [];
  const toOpen = [];
  for (const link of links) {
    if (link.type === 'file') {
      const p = link.path.replace(/^~(?=\/)/, os.homedir());
      if (!fs.existsSync(p)) problems.push(`file ${link.path} does not exist`);
      continue;
    }
    let target = link.url;
    if (/\.ts\.net(?::\d+)?(?:\/|$)/i.test(link.url)) {
      target = tailnetToLocal(link.url);
      if (!target) { problems.push(`${link.url} is not served by tailscale on this PC, so it will not open on the phone`); continue; }
    }
    toOpen.push({ shown: link.url, target });
  }

  const inspect = (r, shown, via = '') => {
    if (r.error) problems.push(`${shown}${via} does not open: ${plainNetError(r.error)}`);
    else if (r.status < 200 || r.status > 299) problems.push(`${shown}${via} answered ${r.status} instead of a working page`);
    else { const bad = bodyProblem(r.body); if (bad) problems.push(`${shown}${via}: ${bad}`); }
  };
  for (const r of probeUrls([...new Set(toOpen.map((t) => t.target))])) {
    const matches = toOpen.filter((t) => t.target === r.url);
    // Private Tailscale proxies require identity supplied by Serve itself. A
    // direct loopback 401/403 cannot test that route; use the original HTTPS
    // address with the same ordinary fetch, never invented identity headers.
    if (!r.error && [401, 403].includes(r.status) && matches.length && matches.every((t) => t.shown !== t.target && t.shown.startsWith('https://'))) {
      for (const original of probeUrls([...new Set(matches.map((t) => t.shown))])) {
        inspect(original, original.url, ` (mapped local ${r.url} answered ${r.status}; checked original HTTPS address)`);
      }
      continue;
    }
    const shown = matches.map((t) => t.shown).join(', ');
    inspect(r, shown, shown === r.url ? '' : ` (opened on this PC as ${r.url})`);
  }

  if (problems.length) return `has links that do not work, so it cannot be marked yet. Fix them or give a link that opens: ${problems.join('; ')}`;
  return null;
}

/** Detects bot replies that claim completion without substance. Returns null if OK, or a string describing the problem. */
export function messageProblem(text) {
  const msg = String(text || '').trim();
  if (!msg) return null;

  // Check for structured elements FIRST - these exempt a message from being hollow
  const hasQuestion = /\[question\]|\?/.test(msg);
  const hasChecklist = /\[checklist\]|-\s+\[/.test(msg);
  if (hasQuestion || hasChecklist) return null;

  // Hollow patterns in Hebrew and English
  const hollowClaimPatterns = [
    // Hebrew: טופל (handled), בוצע (executed), הושלם (completed), נעשה (done), סיימתי (finished), etc.
    /טופל|בוצע|הושלם|נעשה|סיימתי|כל.*טופלו|הכל.*בוצע/i,
    // English: all.*taken, all.*handled, all.*done, everything.*handled, items.*taken, completed, handled, done with
    /\ball\s+(taken|handled|done)|everything\s+handled|items\s+taken|^completed|^handled|^done\b|done with|nothing to add/i,
  ];

  const isShort = msg.length < 80;
  const hasCompletionClaim = hollowClaimPatterns.some((p) => p.test(msg));
  const hasSubstantiveLines = (msg.match(/\n/g) || []).length >= 3 && msg.split('\n').filter((l) => l.trim().length > 10).length >= 3;
  const hasPaths = /\/[^\s]*|~\/|`[^`]+`/.test(msg);
  const hasNumbers = /\d+%|\d+\.\d+|[0-9]+\s*(ms|s|min|items|files)/.test(msg);
  const isLongWithContent = msg.length > 200 && hasSubstantiveLines;

  // A message IS hollow if: under 80 chars AND contains a completion claim
  if (isShort && hasCompletionClaim) {
    return 'the message claims completion but is too short to contain real details';
  }

  // A message is NOT hollow if: has 3+ substantive lines, has paths/commands, has numbers as evidence, or is over 200 chars with content
  if (hasSubstantiveLines || hasPaths || hasNumbers || isLongWithContent) {
    return null;
  }

  // If it only has completion claims without any of the above
  if (hasCompletionClaim && msg.split(/[.!?]/g).filter((s) => s.trim().length > 0).every((s) => hollowClaimPatterns.some((p) => p.test(s)))) {
    return 'the message contains only completion claims without specific details or evidence';
  }

  return null;
}

/** Detects bot replies with poor structure. Returns null if OK, or a string describing the problem. */
export function structureProblem(text) {
  return replyStructureProblem(text);
}

/** Locked items on the same topics (same project) not yet re-checked for this delivery. */
export function lockedToReverify(item, items) {
  if (!item?.topics?.length) return [];
  const since = Math.max(item.at || 0, ...item.assigned.map((a) => a.at || 0));
  return [...items.values()].filter((o) => o.id !== item.id && o.locked && o.project === item.project
    && o.topics.some((t) => item.topics.includes(t))
    && !o.reverified.some((r) => r.at >= since && (!r.forId || r.forId === item.id)));
}

/**
 * Validates one mark against the ledger. Returns { events } or { error }.
 * done/ready: evidence required, and every locked item on its topics re-checked.
 * partial: must list exactly which parts are still open.
 */
/** Noam dismissed request #n of one terminal conversation in the app: close its items in the ledger,
 * the one record of his requests. Items carry that transcript's path as their source. Returns how many. */
export function dropDismissedAsk(source, n, { dir = ledgerDir() } = {}) {
  let dropped = 0;
  try {
    for (const it of loadLedger({ dir }).items.values()) {
      if (it.source !== source || it.askN !== n || ['done', 'ready', 'dropped', 'answered', 'context'].includes(it.status)) continue;
      const marked = markItem({ status: 'dropped', id: it.id, note: 'Dismissed by Noam in the app', by: 'noam:app' }, { dir });
      if (marked.error || !marked.events) continue;
      record(marked.events.map((e) => ({ at: Date.now(), ...e })), { dir });
      dropped += 1;
    }
  } catch { /* the app's own dismissed list still hides it */ }
  return dropped;
}

export function markItem({ status, id, note = '', evidence = '', open = [], by = null, tryText = '', expected = '', artifact = '', testKind = 'experience' }, { dir = ledgerDir(), checkLinks = linkProblem } = {}) {
  const { items } = loadLedger({ dir });
  const it = items.get(id);
  if (!it) return { error: `${id} is not in Noam's list. termfleet-asks items shows the ids.` };
  if (!ITEM_STATUSES.includes(status)) return { error: `Unknown status "${status}".` };
  if (status === 'done' && it.visual) return { error: visualDoneProblem(it) };
  const structured=Boolean(tryText || expected || artifact);
  if(structured && (status!=='ready' || !tryText.trim() || !expected.trim() || !/^https?:\/\//i.test(artifact) || !['experience','choice','machine'].includes(testKind)))return {error:`${id} needs ready --try "<specific action>" --expected "<observable result>" --artifact "<working https://link>" and an experience, choice or machine test kind.`};
  if(structured && !String(evidence).includes(artifact))return {error:`${id} evidence must describe the delivered result at its --artifact link.`};
  if (status === 'ready' && it.source?.startsWith('bot:')) {
    const instructions = structured?{link:artifact,tryText}:testingInstructions(note) || testingInstructions(evidence);
    if (!instructions?.link || instructions.tryText.length < 8 || instructions.tryText.split(/\s+/).length < 2) return { error: `${id} needs its own testing instructions: Try: <specific action> <working https://link> in --evidence or the note.` };
  }
  if ((status === 'done' || status === 'ready') && (it.topics || []).includes('termcontrol-rebuild')) {
    const seen = seenProofProblem(evidence);
    if (seen) return { error: `${id} ${seen}.` };
  }
  if (status === 'done' || status === 'ready') {
    const problem = evidenceProblem(evidence);
    if (problem) return { error: `${id} ${problem}.` };
    const linkErr = checkLinks(structured?`${evidence}\n${artifact}`:evidence);
    if (linkErr) return { error: `${id} ${linkErr}.` };
    const stale = lockedToReverify(it, items);
    if (stale.length) return { error: `${id} touches ${it.topics.join(', ')}, where Noam already approved ${stale.map((s) => s.id).join(', ')}. Re-check each one on the live result first: ${stale.map((s) => `termfleet-asks reverify ${s.id} --for ${id} --evidence "<screenshot or test output>" (${s.id}: "${clip(s.words, 70)}")`).join('; ')}` };
  }
  if (status === 'partial') {
    const parts = normalizeRequirementOpenParts(open);
    if (!parts.length) return { error: `A partial ${id} must list exactly which parts are still open: --open "<part one>; <part two>"` };
    return { events: [{ e: 'status', id, status, note, open: parts, evidence: evidence || null, by }] };
  }
  if (status === 'answered') {
    const problem = answerProblem(note);
    if (problem) return { error: `${id} ${problem}.` };
  }
  if (['waiting', 'context', 'dropped'].includes(status) && clean(note).length < 4) {
    const want = { waiting: 'what you are waiting for Noam to say', context: 'why it is background, not a request', dropped: 'why, and who decided' }[status];
    return { error: `Say ${want}.` };
  }
  const at=Date.now();
  return { events: [{ e: 'status', id, status, note, evidence: evidence || null, by, at,
    ...(structured?{testing:{link:artifact,tryText,expected,artifact,kind:testKind,targetCheck:{reachable:true,checkedAt:at,method:'ready-link-check'}}}:{}) }] };
}

// ---------------------------------------------------------------------------------------
// Briefs: Noam's exact words travel with the work

export const BRIEF_HEADER = "[Noam's requirements for this work: his exact words, recorded by TermFleet.";

/** The named items, plus every open and locked item on the same topics in the same project. */
export function briefItems(ids, { dir = ledgerDir() } = {}) {
  const { items } = loadLedger({ dir });
  const named = ids.map((id) => items.get(id));
  const missing = ids.filter((id, i) => !named[i]);
  if (missing.length) return { error: `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in Noam's list. termfleet-asks items shows the ids.` };
  const topics = new Set(named.flatMap((it) => it.topics));
  const projects = new Set(named.map((it) => it.project));
  const related = [...items.values()].filter((o) => !ids.includes(o.id) && projects.has(o.project) && o.topics.some((t) => topics.has(t)));
  return {
    named,
    open: related.filter((o) => !o.locked && !['done', 'dropped', 'context', 'answered'].includes(o.status)),
    locked: related.filter((o) => o.locked),
  };
}

const itemLine = (it) => `- ${it.id}${it.topics.length ? ` (${it.topics.join(', ')})` : ''}: "${it.words}"`;

export function briefBlock({ named, open, locked }, { delivery = null } = {}) {
  const out = [
    `${BRIEF_HEADER} Work through EVERY item below according to what Noam actually requested. For answer-only requests, provide the answer and record evidence of that answer; do not invent a software task. For software changes, implement and verify the live result before marking ready, with a working tester link and relevant test evidence. Keep technical evidence in Details. Your final reply is 1-3 plain sentences: what is now true, what is not done yet, what to try when relevant. No item ids, no quoted words, no table: the chat shows the per-item list under Details.]`,
    ...named.map(itemLine),
  ];
  if (open.length) out.push('Still open on the same topic (his earlier words, keep them in mind):', ...open.map(itemLine));
  if (locked.length) out.push('Locked: Noam confirmed these work. Re-check each one on the live result before you mark anything on this topic ready:', ...locked.map(itemLine));
  out.push('Mark each item: for an answer-only result use termfleet-asks answered <id> "<the actual answer>"; for delivered changes use termfleet-asks ready|done <id> --evidence "<evidence of the requested result>"; partial needs --open "<what is still open>"; a question for Noam: termfleet-asks waiting <id> "<question>". Re-check a locked item: termfleet-asks reverify <id> --for <your id> --evidence "<proof>".');
  if (delivery) out.push(`[delivery ${delivery}]`);
  return out.join('\n');
}

export const newDeliveryId = () => `D-${randomBytes(4).toString('hex')}`;

/** Ids named in brief blocks inside a conversation's user messages (what this agent was handed). */
export function briefedIds(userTexts) {
  const ids = new Set();
  for (const t of userTexts) {
    const s = String(t);
    const at = s.indexOf(BRIEF_HEADER);
    if (at < 0) continue;
    const block = s.slice(at).split('\nStill open on the same topic')[0].split('\nLocked:')[0].split('\nMark each item:')[0];
    for (const m of block.matchAll(/^- (R-\d+)\b/gm)) ids.add(m[1]);
  }
  return [...ids];
}

// ---------------------------------------------------------------------------------------
// The Stop gate

const CLAIMS = /\b(done|fixed|finished|completed?|works now|is live|all set|ready for you|shipped|resolved)\b|(?:^|\s)(סיימתי|תוקן|מוכן|עובד עכשיו|הושלם)(?:\s|$|[.!,])/i;

/**
 * What blocks ending a turn, as one plain reason, or null:
 *  - an item Noam said in this conversation that nobody has taken (new);
 *  - an item this agent was handed that it has not marked;
 *  - an old-style "#n done" over a message whose parts are not all resolved;
 *  - a reply that claims it is finished while a delivered item has no evidence in the ledger;
 *  - a reply that lists item ids or a per-item table (Noam 2026-10-23: "המסך הזה לא כלכך עוזר לי").
 *    He reads 1-3 plain sentences; the per-item list is under the reply's Details toggle.
 */
export function stopProblem({ source, briefed = [], lastMessage = '', askMarks = [], requestIds = null }, { dir = ledgerDir() } = {}) {
  const { items } = loadLedger({ dir });
  const mine = [...items.values()].filter((it) => it.source === source && (!requestIds || requestIds.includes(it.id)));
  const unseen = mine.filter((it) => it.status === 'new');
  if (unseen.length) {
    return `Noam's message has ${unseen.length} item${unseen.length === 1 ? '' : 's'} nobody has taken yet. For each one: do it and mark it (termfleet-asks ready|done <id> --evidence "..."), hand it over (termfleet-team send <who> --req <id> "..."), answer it (termfleet-asks answered <id> "..."), ask him (termfleet-asks waiting <id> "..."), or mark it background (termfleet-asks context <id> "..."). Items: ${unseen.slice(0, 8).map((it) => `${it.id} "${clip(it.words, 70)}"`).join('; ')}${unseen.length > 8 ? ` (+${unseen.length - 8} more)` : ''}`;
  }
  const handed = briefed.filter(id => !requestIds || requestIds.includes(id)).map((id) => items.get(id)).filter(Boolean);
  const unmarked = handed.filter((it) => it.status === 'assigned' || it.status === 'new');
  if (unmarked.length) {
    return `You were handed ${unmarked.map((it) => it.id).join(', ')} and have not marked ${unmarked.length === 1 ? 'it' : 'them'}. Mark each: termfleet-asks ready|done <id> --evidence "...", partial <id> --open "...", or waiting <id> "<question for Noam>". ${unmarked.slice(0, 6).map((it) => `${it.id} "${clip(it.words, 70)}"`).join('; ')}`;
  }
  for (const m of askMarks) {
    if (!['done', 'ready'].includes(m.status)) continue;
    for (const n of m.nums || [m.n]) {
      const parts = mine.filter((it) => it.askN === n && !['done', 'ready', 'dropped', 'context', 'answered'].includes(it.status));
      if (parts.length) return `Request #${n} is marked ${m.status}, but its parts ${parts.map((it) => `${it.id} [${it.status}]`).join(', ')} are not. Mark each part with its own evidence, or mark #${n} partial and list the open parts.`;
    }
  }
  const delivered = [...new Map([...mine, ...handed].map((it) => [it.id, it])).values()].filter((it) => ['done', 'ready', 'partial'].includes(it.status));
  if (delivered.length && CLAIMS.test(lastMessage)) {
    const bare = delivered.filter((it) => ['done', 'ready'].includes(it.status) && !it.evidence.length);
    if (bare.length) return `Your reply says the work is finished, but ${bare.map((it) => it.id).join(', ')} ${bare.length === 1 ? 'has' : 'have'} no evidence attached. Mark each again with it: termfleet-asks ready|done <id> --evidence "<screenshot path or test output>".`;
  }
  if (delivered.length && (idsIn(lastMessage).length || /^\s*\|.*\|\s*$/m.test(String(lastMessage)))) {
    return 'Noam reads this reply: write it again in 1-3 plain sentences without item ids or a table (what is now true, what is not done yet, what to try). The per-item list with his words and the evidence already shows under the reply\'s Details toggle.';
  }
  return null;
}

const REPORTED = new Set(['done', 'ready', 'partial', 'answered', 'waiting', 'dropped']);

/**
 * The Details toggle under a bot reply (Noam 2026-10-23): the items reported during that turn,
 * each with his words, what was done and the evidence. An item marked after reply A goes under the
 * first later reply that says the work is finished, else under the newest reply after the mark.
 * Returns { [botMessageId]: [{ id, words, status, did, evidence }] }.
 */
export function replyDetails(messages, items) {
  const replies = (messages || []).filter((m) => m.role === 'bot' && m.text && m.id && Number(m.at)).sort((a, b) => a.at - b.at);
  const out = {};
  for (const it of items || []) {
    if (!REPORTED.has(it.status) || !it.statusAt) continue;
    const after = replies.filter((m) => m.at >= it.statusAt);
    const home = after.find((m) => CLAIMS.test(m.text)) || after[after.length - 1];
    if (!home) continue;
    const last = it.evidence[it.evidence.length - 1];
    const did = clip([it.note, it.open.length ? `Still open: ${it.open.join('; ')}` : ''].filter(Boolean).join('. '), 300);
    (out[home.id] ||= []).push({ id: it.id, words: clip(it.words, 300), status: it.locked ? 'locked' : it.status, did, evidence: last ? clip(last.what, 300) : '' });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)));
  return out;
}

/** When the gate gives up after repeated blocks it is never silent: it shows in Noam's list. */
export function escalate({ source, reason }, { dir = ledgerDir() } = {}) {
  withLock(dir, () => append(dir, [{ v: STORE_VERSION, e: 'escalated', at: Date.now(), source, reason: clip(reason, 400) }]));
}

// Legacy Stop reasons are immutable history, not current item state. Recognize
// only complete producer grammars; arbitrary mentions and clipped reasons do
// not establish which present obligation a historical warning belongs to.
function escalationReferences(reason) {
  if (typeof reason !== 'string') return null;
  const parts = reason.match(/^Request #([1-9]\d*) is marked (?:done|ready), but its parts ((?:R-\d+ \[(?:new|assigned|answered|waiting|context|ready|done|partial|dropped)\])(?:, R-\d+ \[(?:new|assigned|answered|waiting|context|ready|done|partial|dropped)\])*) are not\. Mark each part with its own evidence, or mark #\1 partial and list the open parts\.$/);
  if (parts) {
    const ids = parts[2].split(', ').map(part => part.split(' ')[0]);
    return new Set(ids).size === ids.length ? { ids, kind: 'parts' } : null;
  }
  const evidence = reason.match(/^Your reply says the work is finished, but ((?:R-\d+)(?:, R-\d+)*) (?:has|have) no evidence attached\. Mark each again with it: termfleet-asks ready\|done <id> --evidence "<screenshot path or test output>"\.$/);
  if (evidence) {
    const ids = evidence[1].split(', ');
    return new Set(ids).size === ids.length ? { ids, kind: 'evidence' } : null;
  }
  return null;
}

/** Noam's view: items by project and topic, newest first. */
export function itemsView({ project = null, topic = null, includeClosed = false, source = null } = {}, { dir = ledgerDir() } = {}) {
  const { items, escalations } = loadLedger({ dir });
  const scoped = [...items.values()]
    .filter((it) => (!project || it.project === project) && (!topic || it.topics.includes(topic)) && (!source || it.source === source));
  const list = scoped
    .filter((it) => includeClosed || it.locked || !['done', 'dropped', 'context'].includes(it.status))
    .sort((a, b) => b.n - a.n);
  const sources = new Set(scoped.map(it => it.source));
  const scope = new Map(scoped.map(it => [it.id, it]));
  const history = escalations.filter(event => sources.has(event.source));
  const actionable = history.flatMap(event => {
    const references = escalationReferences(event.reason);
    if (!references || !Number.isFinite(event.at)) return [];
    const current = references.ids.map(id => scope.get(id)).filter(it => it && it.source === event.source
      && Number.isFinite(it.at) && it.at <= event.at && !it.locked
      && (references.kind === 'evidence' ? ['done', 'ready'].includes(it.status) && !it.evidence.length
        : !['done', 'ready', 'dropped', 'context', 'answered'].includes(it.status)));
    if (!current.length) return [];
    return [{ at: event.at, source: event.source, itemIds: current.map(it => it.id),
      reason: current.map(it => `${it.id} [${it.status}]`).join(', ') }];
  });
  // Historical metadata remains inspectable without leaking a reason containing
  // another topic's words. The complete immutable events remain in loadLedger.
  return { items: list, escalations: actionable, historicalEscalations: history.map(({ at, source }) => ({ at, source })) };
}

export function itemsText(view, { max = 30 } = {}) {
  if (!view.items.length) return 'No items in Noam\'s list here.';
  const byProject = new Map();
  for (const it of view.items.slice(0, max)) { const k = it.project; if (!byProject.has(k)) byProject.set(k, []); byProject.get(k).push(it); }
  const out = [];
  for (const [p, list] of byProject) {
    out.push(`${p}:`);
    for (const it of list) out.push(`  ${it.id} [${it.locked ? 'locked' : it.status}${it.open.length ? `: open ${it.open.join('; ')}` : ''}]${it.topics.length ? ` (${it.topics.join(', ')})` : ''} "${clip(it.words, 140)}"`);
  }
  if (view.items.length > max) out.push(`(${view.items.length - max} more)`);
  for (const e of view.escalations.slice(-3)) out.push(`Needs attention: current unresolved requests: ${e.reason}`);
  return out.join('\n');
}

// What the two honest labels of the chat need (approved chat design, 17 Nov 2026; D11, D105). Pure: stored records in, facts out.
//   - a per-task check verdict: the bot ends the reply of the turn that handled ONE finished task with [checked: <one sentence>];
//     the sentence and its time are stored on that task's record. With no stored verdict the card says "Not checked yet".
//   - the time of the last good provider reading, so a backup claim whose limit reading ran out reads "not known since <time>".
import { replyParts } from '../app/reply-content.mjs';

const CHECK_LINE = /[ \t]*\[checked:\s*([^\]\n]*)\][ \t]*/gi;

/** The bot's [checked: ..] lines leave the chat text; their sentences are returned. Code blocks are never touched. */
export function takeCheckedBlock(text) {
  const checks = [];
  const out = replyParts(String(text || '')).map((part) => (part.code ? part.text : part.text.replace(CHECK_LINE, (_hit, raw) => {
    const sentence = String(raw).replace(/\s+/g, ' ').trim().slice(0, 240);
    if (sentence) checks.push(sentence);
    return '';
  }))).join('');
  return checks.length ? { text: out.replace(/\n{3,}/g, '\n\n').trim(), checks } : { text: String(text || ''), checks };
}

const isCompletion = (event) => event?.identity?.kind === 'completion';

/** Stores the verdict on the task the turn handled. One task and one sentence only: anything else cannot say which task was checked. */
export function applyTaskChecks(helperEvents, eventIds, checks, now) {
  const ids = (eventIds || []).filter((id) => isCompletion(helperEvents?.[id]));
  if (ids.length !== 1 || (checks || []).length !== 1) return 0;
  helperEvents[ids[0]].check = { text: checks[0], at: now };
  return 1;
}

const finishedAtOf = (event) => {
  const done = Date.parse(event?.sourceReceipt?.completedAt);
  return Number.isFinite(done) ? done : Number(event?.at) || null;
};
const startedAtOf = (event) => {
  const started = Number(event?.identity?.incarnation);
  return event?.identity?.incarnation && Number.isFinite(started) && started > 0 ? started : null;
};
const checkOf = (event) => (event?.check && typeof event.check.text === 'string' && event.check.text ? { text: event.check.text, at: Number(event.check.at) || null } : null);
const titleOf = (event) => /terminal agent for "([^"]{1,200})"/.exec(String(event?.text || ''))?.[1] || '';

/** eventId -> the times and verdict the record really has for that finished task. */
export function taskCardFacts(helperEvents) {
  const out = {};
  for (const [eventId, event] of Object.entries(helperEvents || {})) {
    if (!isCompletion(event)) continue;
    out[eventId] = { startedAt: startedAtOf(event), finishedAt: finishedAtOf(event), check: checkOf(event) };
  }
  return out;
}

/** Tasks that finished since local midnight, newest first. */
export function doneTodayRows(helperEvents, now = Date.now()) {
  const n = new Date(now), midnight = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  return Object.entries(helperEvents || {})
    .filter(([, event]) => isCompletion(event))
    .map(([eventId, event]) => ({ eventId, title: titleOf(event), finishedAt: finishedAtOf(event), check: checkOf(event) }))
    .filter((row) => row.finishedAt >= midnight && row.finishedAt <= now)
    .sort((a, b) => b.finishedAt - a.finishedAt);
}

/**
 * D11: a bot shown on its backup is a claim about its main provider's limit. Once that limit reading has run out (or is gone)
 * nobody knows the main provider's state: the claim is stale and the screen says "not known since <time of the last good reading>".
 */
export function providerReading({ provider, active, limit, readingAt, now }) {
  const at = Math.max(Number(limit?.at) || 0, Number(readingAt) || 0) || null;
  const onBackup = Boolean(active && provider && active !== provider);
  const inForce = Boolean(limit && Number(limit.limitedUntil) > now);
  return { stale: onBackup && !inForce, at };
}

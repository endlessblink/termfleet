// Send door, steps 2 and 4 (approved desktop release, 26 Nov): a bot's send to its own finished helper continues that helper's
// conversation instead of leaving the request to a new helper. Codex only (his Claude rule stays as it is), always through the door
// (the delivery entry is asked first, under the turn's cause), always recorded: a refusal is stored with its reason.
//   - The card still exists (its run ended): the terminal service resumes the same conversation in that card.
//   - The card was closed: the app's start path opens a visible card that resumes the same conversation.
// One live writer per conversation is the terminal service's own check; a still-running agent is never resumed.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The latest record of this bot's helper in that card, or null. */
export function finishedHelper(botFolder, paneId) {
  let helpers = [];
  try { helpers = JSON.parse(readFileSync(join(botFolder, 'helpers.json'), 'utf8')); } catch { return null; }
  return (Array.isArray(helpers) ? helpers : []).filter((h) => h?.paneId === paneId).at(-1) || null;
}

/** Why this finished helper cannot be continued, or null when it can (Codex, a saved conversation). */
export function continueRefusal(helper, notFound = null) {
  if (!helper) return notFound || 'No terminal matches, and it is not a finished helper of this bot.';
  if (!helper.sessionId) return 'This finished helper has no saved conversation to continue.';
  if (helper.provider === 'claude') return 'This finished helper is Claude. It cannot be continued: his rule lets the terminal service revive a Claude agent only when it was running when the service stopped. Start a new helper and say it could not be continued.';
  if (helper.provider !== 'codex') return `A finished ${helper.provider || 'unknown'} helper cannot be continued.`;
  return null;
}

export async function continueFinishedHelper({ who, text, command, reqs, delivery, ownerWords, requirements, found, caller,
  noteDelivery, recordHelper, framedMessage, requestDaemon, here, stageChildTask, receiptMs = 25000 }) {
  const paneId = found?.pane?.id || who, helper = finishedHelper(caller.botFolder, paneId), task = String(text).trim().slice(0, 120);
  const from = caller.kind === 'bot' ? { id: `bot:${caller.botId}`, bot: caller.name } : null;
  const framed = framedMessage(text, from, { ownerWords, requirements, delivery });
  // Reading the service's list changes nothing. A closed card gets the message as a task file, staged before the send is asked so
  // the delivery entry stores its exact path and content digest: the only file a "told to read the file" receipt may name.
  const listed = await requestDaemon({ type: 'listSessions' }).catch(() => null);
  const card = listed?.ok === true ? (listed.value?.sessions || []).find((s) => s.id === paneId) : undefined;
  const staged = listed?.ok === true && !card && helper && !continueRefusal(helper) ? stageChildTask(framed) : null;
  const handed = staged ? { taskFile: staged, taskDigest: createHash('sha256').update(readFileSync(staged)).digest('hex') } : {};
  const asked = noteDelivery({ state: 'asked', delivery, pane: paneId, provider: helper?.provider || null, sessionId: helper?.sessionId || null,
    cwd: helper?.cwd || null, to: 'a finished helper', words: String(text).trim().slice(0, 600), kind: command, owes: reqs.ids.length > 0, task, requestIds: reqs.ids, ...handed });
  if (asked && asked.ok !== true) return { ok: false, message: asked.reason || 'The message could not be recorded, so nothing was sent.' };
  const refuse = (reason) => { noteDelivery({ delivery, state: 'refused', reason, told: true }); return { ok: false, message: `NOT sent: ${reason}` }; };
  const why = continueRefusal(helper, found?.error || null);
  if (why) return refuse(why);
  if (listed?.ok !== true) return refuse('The terminal service could not be asked, so nothing was sent.');
  let pane = paneId;
  if (card) {
    if (card.lastExit == null) return refuse('Its agent still runs but could not be identified, so nothing was typed. No automatic restart or resend was attempted.');
    const r = await requestDaemon({ type: 'ensureManagedAgentSession', id: paneId, cwd: helper.cwd || null, launch: { version: 1, provider: 'codex', task: framed, model: null, resume: helper.sessionId } });
    if (r?.ok !== true || r.value?.type === 'error') return refuse(`The terminal service did not continue it: ${r?.error || r?.value?.message || 'no answer'}.`);
  } else {
    const run = spawnSync(process.execPath, [join(here, 'termfleet-child.mjs'), 'spawn', '--provider', 'codex', '--resume', helper.sessionId,
      '--why', 'continue a finished helper whose card was closed', '--cwd', helper.cwd || process.cwd(), '--task-file', staged, '--title', `continued: ${task.slice(0, 40)}`],
    { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', env: process.env });
    let made = {}; try { made = JSON.parse(String(run.stdout || '').trim().split('\n').filter((l) => l.startsWith('{')).pop() || '{}'); } catch { made = {}; }
    if (run.status !== 0 || !made.childPaneId) return refuse(`Its card was closed and a card continuing it could not be opened: ${made.detail || made.reason || 'the app did not answer'}.`);
    pane = made.childPaneId;
  }
  noteDelivery({ delivery, state: 'typed' });
  recordHelper({ paneId: pane, sessionId: helper.sessionId, provider: 'codex', task, cwd: helper.cwd || null, followed: true, continuedFrom: paneId });
  for (const end = Date.now() + receiptMs; Date.now() < end; await sleep(1000)) {
    const entry = noteDelivery({ delivery, state: 'received', sessionId: helper.sessionId });
    if (entry?.state === 'received') return { ok: true, pane, received: true, message: `Continued the finished helper in ${pane === paneId ? 'its own card' : 'a new card (its card was closed)'}: the same conversation, and it received the message.` };
  }
  return { ok: true, pane, received: false, message: `Continued the finished helper in ${pane === paneId ? 'its own card' : 'a new card'}; its record does not show the message yet. Do not resend automatically.` };
}

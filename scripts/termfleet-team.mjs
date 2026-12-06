#!/usr/bin/env node
// TF-096: every agent in TermFleet is a teammate that can see the others, hand
// one of them work, read its answer, and start helpers of its own — the way Grok
// Bot's bots message each other and manage coding agents. There is no single
// lead: any agent can use this. Terminals stay visible cards (FEATURE-64).
//
//   termfleet-team list                      who is here, what each is doing
//   termfleet-team read <who> [--last N]     an agent's latest messages (or its screen)
//   termfleet-team send <who> <text>         hand work over (queued if it is busy;
//                                            --interrupt stops its current turn first)
//                                            --owner-words latest|<id> attaches Noam's own
//                                            message (as TermFleet recorded it) so the
//                                            receiver can act on his approval without asking again
//                                            --req R-12,R-13 names Noam's items (TF-102): his exact words for
//                                            them, plus his open and approved words on the same topic, go
//                                            with it (required inside a bot; --no-req "<why>" for a plain
//                                            question). Host submission is unverified; receipt and a checked
//                                            result remain owed. Unsupported work is refused without a grant.
//   termfleet-team send <who> --observe <text>  coordination only: mentioning request IDs does not
//                                            assign them or enroll/follow a helper; still sends input
//                                            and requires the usual delivery receipt
//   termfleet-team verify [<id>]             check a "Noam's own words" record (no id: list recent)
//   termfleet-team ask <who> <text>          send, wait for the answer, print it
//   termfleet-team wait <who>                wait for its current turn to finish
//   termfleet-team start --provider P --model M --effort LEVEL --why T --task T [--cwd D | --project-id ID] [--title X]
//                                            --project-id ID without a task starts from Noam's own request words
//                                            choose one: --task T, --task-file F or --file F
//                                            a new helper terminal (termfleet-child); takes --req too,
//                                            answers Codex's hook review for TermFleet's own hooks, and
//                                            fails unless the agent really started its task (--no-wait skips)
//   termfleet-team routine add --time 09:00 --days daily|weekdays|sun-thu|0,1,2
//                          --message T [--for <who>]   a scheduled message (default: you)
//                          [--name T --about T --does T --how T --why T]   plain words the chat explains it with
//   termfleet-team routine explain <id> [--name T] [--about T] [--does T] [--how T] [--why T]
//   termfleet-team routine edit <id> --message T      change what the routine sends (your own routine)
//   termfleet-team routine list [--for <who>] | routine remove <id>
//   termfleet-team watch add|remove|list <folder>   (inside a bot) new code there wakes it
//   termfleet-team follow <who> [--why T]  (inside a bot) save completion observation; wake and answer remain unconfirmed
//   termfleet-team unfollow <who> | --all  (inside a bot) stop being woken by that agent (or by every one I follow)
//   termfleet-team close <who>             close a terminal YOU started (a bot's helper, or your own child
//                                          terminal), once it is done; refused while it works, waits
//                                          for Noam, or has unsaved work of its own
//   termfleet-team close self              close YOUR OWN terminal once your work is done, checked and
//                                          saved; it closes right after this reply is saved
//   termfleet-team review-assignment <claim-id>  current bot turn acknowledges an existing task; no new grant
//   termfleet-team report <assignmentId> [--json]  request the supported fixed host check and
//                                            original-chat readback; unsupported results remain owed
//   termfleet-team identity --json         read your current caller identity without inspecting environment values
//
// <who> is a teammate's name, a terminal id, a unique part of one, or a project name.
// Add --json for machine-readable output; --file F reads the text from a file.
import './lib/turn-env-apply.mjs'; // S2.95: this turn's values, before anything reads the environment
import { readStarters } from './lib/helper-starter.mjs';
import { modelChoicesForPanes } from './lib/helper-model-choice.mjs';
import { agentLabel } from '../termcontrol/app/housekeeping.mjs';
import { readBotJson } from '../termcontrol/bridge/provider-state.mjs';
import { updateBotState } from '../termcontrol/bridge/bot-stores.mjs';
import { mutateHelperHistory } from './lib/helper-history.mjs';
import { newAgentTask } from './lib/new-agent-task.mjs';
import { readFileSync, realpathSync, writeSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  fleetPanes, resolvePane, stateOf, stuckNote, recentMessages, delegate, waitForReply, framedMessage,
} from '../termcontrol/bridge/orchestrate.mjs';
import { keepsRecord } from '../termcontrol/bridge/deliveries.mjs';
import { endFollows, endSentFollow } from '../termcontrol/bridge/follows.mjs';
import { resolveCaller, stageChildTask } from './termfleet-child.mjs';
import { resolveProviderCommand } from './lib/provider-config.mjs';
import { assertProviderLaunch } from './lib/provider-launch-policy.mjs';
import { findOwnerWords, recentOwnerWords } from '../termcontrol/bridge/owner-words.mjs';
import { Routines, describeDays } from '../termcontrol/bridge/routines.mjs';
import { screenOf } from '../termcontrol/bridge/liveness.mjs';
import { appendFileSync, existsSync, writeFileSync as writeFile } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import { resolveBotCaller, ownerProviderSnapshotCurrent } from './lib/bot-caller.mjs';
import { askStart, settleStart, noteHandOff, noteDelivery } from './lib/start-door.mjs';
import { validOwnerFollowAssignment, captureOwnerFollowCheckpoint } from '../termcontrol/bridge/owner-follow-completion.mjs';
import { createAssignmentScopeStore } from './lib/assignment-scope.mjs';
import { readAssignmentScopeSources } from './lib/scope-sources.mjs';
import { paneSidecarPath } from './lib/agent-status-paths.mjs';
import { agentInputRequest, inputReach, serviceRefusal } from '../termcontrol/bridge/agent-input.mjs';

/** Inside a bot (TF-096 part 6): its chat shows what it handed over and to whom. */
function botFolder(env = process.env, callerOptions = {}) {
  const caller = resolveBotCaller(env, callerOptions);
  if (!caller) return null;
  const dir = caller.botFolder;
  return existsSync(dir) ? dir : null;
}
/** The follow written with this send is over: it was answered here, or the message never went in. */
export function endOwnFollow(delivery, reason, env = process.env) {
  const dir = botFolder(env);
  if (!dir) return false;
  try { return mutateHelperHistory(join(dir, 'helpers.json'), (list) => { const { list: next, count } = endSentFollow(list, delivery, reason); return { next: count ? next : null, value: count }; }) > 0; } catch { return false; }
}
export function recordInBot(entry, env = process.env, callerOptions = {}) {
  const dir = botFolder(env, callerOptions);
  if (!dir) return false;
  // The bridge is the only writer of chat files (a second writer loses lines). Sent synchronously
  // so a note is in the chat before this command moves on; the caller key goes by stdin, never argv.
  const token = env.TERMFLEET_BOT_CALLER_TOKEN;
  if (!/^[0-9a-f]{64}$/.test(token || '')) return false;
  const base = env.TERMFLEET_BOT_BRIDGE_URL || `http://127.0.0.1:${env.TC_PORT || '7810'}`;
  let target;
  try { target = new URL(base); } catch { return false; }
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1') return false;
  const sent = spawnSync('curl', ['-sS', '--max-time', '5', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'POST',
    '-H', 'content-type: application/json', '-H', '@-', '--data-binary', JSON.stringify(entry), `${target.origin}/api/bot/chat-note`],
    { input: `x-termfleet-bot-caller: ${token}\n`, encoding: 'utf8', timeout: 8000 });
  return sent.status === 0 && String(sent.stdout).trim() === '200';
}
/** Prepare a fresh delivery checkpoint before any terminal input, never from a follow/watch alone. */
export function prepareOwnerFollowAssignment({ caller, bot, pane, requestIds, framed, checkpoint, id = randomUUID() }) {
  const scope=caller?.workflowScope,claim=bot?.ownerTaskReturn,grant=claim?.helperReturn;
  if(scope?.kind!=='owner-request-v1' || pane?.provider!=='codex')return null;
  if(bot.id!==caller.botId || bot.generationId!==caller.generationId || bot.paused===true
    || caller.provider!=='codex' || caller.sessionId!==grant?.sessionId || !ownerProviderSnapshotCurrent(bot,grant)
    || bot.inflight?.issuingTurnId!==caller.issuingTurnId || JSON.stringify(bot.inflight?.workflowScope)!==JSON.stringify(scope)
    || claim?.taskAssignmentVersion!==1 || claim.state!=='executing' || claim.claimId!==scope.claimId
    || claim.messageId!==scope.originMessageId || claim.generationId!==caller.generationId
    || grant?.state!=='granted' || grant.issuingTurnId!==caller.issuingTurnId
    || grant.originMessageId!==claim.messageId || grant.generationId!==caller.generationId
    || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt<=Date.now()
    || JSON.stringify(claim.requestIds)!==JSON.stringify(requestIds) || JSON.stringify(scope.requestIds)!==JSON.stringify(requestIds)
    || !checkpoint?.source || checkpoint.initializing || checkpoint.kind || typeof framed!=='string')throw new Error('Exact prospective follow authority or lifecycle checkpoint is unavailable; nothing was sent.');
  const assignment={version:1,kind:'owner-follow-delivery-v1',id,accepted:true,botId:caller.botId,claimId:claim.claimId,
    ownerMessageId:claim.messageId,generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,requestIds:[...requestIds],
    paneId:pane.id,provider:pane.provider,sessionId:pane.sessionId,deliveryId:(framed.match(/\[delivery (D-[0-9a-f]{8})\]/g)||[]).length===1 ? framed.match(/\[delivery (D-[0-9a-f]{8})\]/)[1] : null,
    framedSha256:createHash('sha256').update(framed).digest('hex'),checkpoint:{source:checkpoint.source,cursor:checkpoint.cursor,activeTurn:checkpoint.activeTurn??null,activeStartedAt:checkpoint.activeStartedAt??null}};
  const helper={paneId:pane.id,provider:pane.provider,sessionId:pane.sessionId,followed:true,followAssignment:assignment,
    parentCaller:{generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,taskClaimId:claim.claimId}};
  if(!validOwnerFollowAssignment(helper,pane))throw new Error('Exact prospective follow identity is unavailable; nothing was sent.');
  return assignment;
}
export function recordHelper(helper, env = process.env, callerOptions = {}) {
  const dir = botFolder(env, callerOptions);
  if (!dir) return false;
  try{return mutateHelperHistory(join(dir,'helpers.json'),list=>{
    // Revalidate after lock acquisition, not against an earlier CLI snapshot.
    const caller=resolveBotCaller(env,callerOptions);
    if(!caller || caller.botFolder!==dir)throw Error('The helper caller changed.');
    if(helper.followAssignment && list.some(row=>row?.followAssignment?.id===helper.followAssignment.id))throw Error('Duplicate follow receipt.');
    const at=Date.now(),currentBot=caller.workflowScope?.kind==='owner-request-v1' ? readBotJson(dir) : null;
    const taskClaimId=caller.workflowScope?.kind==='owner-request-v1' && currentBot?.ownerTaskReturn?.taskAssignmentVersion===1
      && currentBot.ownerTaskReturn.claimId===caller.workflowScope.claimId && currentBot.ownerTaskReturn.state==='executing'
      ? currentBot.ownerTaskReturn.claimId : null;
    if(helper.followAssignment && (!taskClaimId || helper.followAssignment.claimId!==taskClaimId || helper.followAssignment.botId!==caller.botId))throw Error('The follow claim changed.');
    const completionEnrollment=helper.completionEnrollment || (helper.provider==='codex' ? adapterFor(helper).completionEnrollment(helper,at) : null);
    const row={...helper,at,...(completionEnrollment ? {completionEnrollment} : {}),
      ...(caller.generationId && caller.issuingTurnId ? {parentCaller:{generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,...(taskClaimId ? {taskClaimId} : {})}} : {})};
    if(helper.followAssignment && !validOwnerFollowAssignment(row,{id:row.paneId,provider:row.provider,sessionId:row.sessionId}))throw Error('Invalid follow receipt.');
    return {next:[...list,row],value:true};
  });}catch{return false;}
}

/** Scoped handoff preparation. Original words prove provenance; the private host
 * grant supplies typed permission. Existing runtimes remain unsupported. New
 * helpers use the exclusive native preparation path before any terminal effect.
 */
export function reserveScopedAssignment({ flags, ownerWords, requestIds, deliveryId, checkout, prompt, pane = null }, { env = process.env } = {}) {
  if (flags['continuation-scope'] === undefined) return null;
  if (flags['continuation-scope'] !== 'scoped-local-coding-v1') throw new Error('Unsupported continuation scope.');
  const ownerRef = ownerWords?.id || flags['scope-owner-ref'];
  if (flags.observe || typeof ownerRef !== 'string' || !requestIds.length) throw new Error('Scoped work requires the original authenticated owner reference and its exact canonical requests.');
  const caller = resolveBotCaller(env);
  if (!caller?.generationId || !caller.botFolder) throw new Error('Scoped work requires a current generation-bound bot caller.');
  const directory = join(caller.botFolder, 'assignment-scopes');
  const store = createAssignmentScopeStore({ directory, readAuthority: input => readAssignmentScopeSources(caller,
    { ...input, target: pane ? { paneId: pane.id, provider: pane.provider ?? null, sessionId: pane.sessionId ?? null,
      incarnationId: pane.incarnationId ?? null, runtimeRunId: pane.runtimeRunId ?? null } : null }, { env }) });
  const reservation = store.reserve({ deliveryId, ownerRef, requestIds, checkout: realpathSync(checkout), prompt });
  return { reservation, reservationPath: join(directory, deliveryId + '.json'),
    allowed: reservation.authorization.interpretedScope && !pane,
    reason: pane ? 'An existing terminal has no enforced scoped launch binding. No scoped work was sent.'
      : 'The original owner reference was saved, but current authenticated typed scope admission is unavailable. No scoped work was sent.' };
}
import { requestDaemon, defaultDaemonSocket } from './termfleetctl.mjs';
import { briefItems, briefBlock, newDeliveryId, normId, idsIn, record as recordRequirement, loadLedger } from '../termcontrol/bridge/requirements.mjs';
import { confirmReceipt, confirmStarted, trustDecision } from '../termcontrol/bridge/delivery.mjs';
import { recordActionEvidence } from '../termcontrol/bridge/events-db.mjs';
import { recordTeamDelivery } from '../termcontrol/bridge/action-evidence.mjs';
import { adapterFor } from '../termcontrol/bridge/feed.mjs';
import { mkdirSync } from 'node:fs';
import { botTerminalLimit, liveBotTerminals, startFolderProblem } from './lib/spawn-guards.mjs';

// A transport reply is not an acknowledgement that the daemon admitted input.
async function writeAgentInput(pane, data) {
  const result = await requestDaemon(agentInputRequest(pane, data), defaultDaemonSocket());
  if (result?.ok !== true || result?.error || result?.value?.ok !== true || result?.value?.error) {
    const said = result?.error || result?.value?.error;
    throw Error(`${serviceRefusal(said) ? `NOT sent: ${serviceRefusal(said)}` : said || 'Agent input acknowledgement is unavailable'}. Do not resend automatically.`);
  }
  return result;
}

/** How the receipt checks see the fleet (real daemon and records; tests pass their own). */
export const receiptDeps = (expected = null) => ({
  panes: fleetPanes,
  screen: (id) => screenOf(id, 40),
  transcript: (p) => { try { return adapterFor(p)?.transcriptPath(p) || null; } catch { return null; } },
  write: async (id, data) => {
    const matches=(await fleetPanes()).filter(p=>p.id===id);
    if(matches.length!==1)throw Error('Exact agent connection is unavailable; receipt input was not sent.');
    const pane=expected ? await refreshSendTarget(expected,async()=>matches) : matches[0];
    return writeAgentInput(pane,data);
  },
});

/** Noam's items in the sender's own conversation that nobody has taken yet (TF-102). */
export function untakenItems({ env = process.env, selfId = null } = {}) {
  let items;
  try { items = [...loadLedger().items.values()]; } catch { return []; }
  if (/^[0-9a-f]{12}$/.test(String(env.TERMFLEET_BOT_ID || ''))) return items.filter((it) => it.source === `bot:${env.TERMFLEET_BOT_ID}` && it.status === 'new');
  if (!selfId) return [];
  let session = '';
  try { session = String(JSON.parse(readFileSync(paneSidecarPath(selfId), 'utf8'))?.sessionId || ''); } catch { session = ''; }
  return session ? items.filter((it) => it.status === 'new' && String(it.source).includes(session)) : [];
}

/**
 * Which of Noam's items a hand-off is for: --req R-1,R-2 and any R-n named in the text.
 * A bot must always name them (or say why not with --no-req); so must an agent that holds
 * untaken items. Returns { ids } or { error }.
 */
export function requirementIds(flags, text, { env = process.env, selfId = null, untaken = untakenItems, ownerWords = null, itemsOf = (msgId) => { try { return [...loadLedger().items.values()].filter((it) => it.msgId === msgId).map((it) => it.id); } catch { return []; } } } = {}) {
  if (flags.observe === true) {
    const error = observationProblem(flags);
    return error ? { error } : ownerWords ? { error: '--observe cannot carry owner words.' } : { ids: [] };
  }
  const listed = typeof flags.req === 'string' ? flags.req.split(',').map((x) => normId(x)) : [];
  if (listed.some((x) => !x)) return { error: '--req takes item ids like R-12,R-13 (termfleet-asks items shows them).' };
  // Passing his own message on (--owner-words) carries the items that message was split into.
  const fromOwner = ownerWords?.id ? itemsOf(ownerWords.id) : [];
  const ids = [...new Set([...listed, ...idsIn(text), ...fromOwner])];
  if (ids.length) return { ids };
  if (ownerWords) return { ids: [] };   // a message from before the ledger: his words still travel
  if (flags['no-req'] === true) return { error: '--no-req needs a reason, e.g. --no-req "only asking whether it is free".' };
  if (typeof flags['no-req'] === 'string') return { ids: [] };
  const open = untaken({ env, selfId });
  const inBot = /^[0-9a-f]{12}$/.test(String(env.TERMFLEET_BOT_ID || ''));
  if (inBot || open.length) {
    const hint = open.length ? ` Noam's items not taken yet: ${open.slice(0, 6).map((it) => `${it.id} "${String(it.words).slice(0, 60)}"`).join('; ')}.` : '';
    return { error: `Name the items of Noam's this hand-off is for, so his exact words go with it: --req R-<n>[,R-<n>].${hint} If it is not work on his items (a plain question), add --no-req "<why>".` };
  }
  return { ids: [] };
}

// Longest a bot may block its only lane waiting on a terminal; after that it follows instead.
const BOT_WAIT_S = Number(process.env.TERMFLEET_BOT_WAIT_S) || 20;
const here = dirname(fileURLToPath(import.meta.url));
const out = (text) => writeSync(1, `${text}\n`);
const fail = (text, code = 1) => { settleStart('refused', { reason: text }); writeSync(2, `${text}\n`); process.exit(code); };
/** The terminal exists but something about it could not be saved: the entry says it started, and why that is not the whole story. */
const failCreated = (pane, text, code) => { settleStart('started', { pane, reason: text }); writeSync(2, `${text}\n`); process.exit(code); };
// The keeper said no before anything was published, only because it cannot verify launches here.
const KEEPER_CANNOT_VERIFY = new Set(['exclusive_launch_not_configured', 'exclusive_launch_snapshot_unavailable']);

// On/off switches never take the next word: `--dry-run "text"` once swallowed the text,
// so the switch was off and a test message went to a real terminal (2026-10-21).
const SWITCHES = new Set(['interrupt', 'json', 'all', 'dry-run', 'no-wait', 'observe', 'worktree']);

export function observationProblem(flags, command = 'send') {
  if (flags.observe !== true) return null;
  if (command !== 'send') return '--observe is supported only for send; it does not start or follow work.';
  if (['req', 'owner-words', 'interrupt'].some(key => Object.hasOwn(flags, key))) {
    return '--observe cannot be combined with --req, --owner-words or --interrupt.';
  }
  return null;
}

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (SWITCHES.has(key) || next === undefined || next.startsWith('--')) flags[key] = true;
      else if (key === 'image') { flags.image = [...(flags.image || []), next]; i++; }
      else { flags[key] = next; i++; }
    } else positional.push(a);
  }
  return { positional, flags };
}

/**
 * A short plain name for a terminal a bot starts (complaint #17, 2026-10-26: all 5 running
 * terminals had none, three read just "politic-fighter"): --name, else the task's first real
 * sentence, skipping the framing around it.
 */
export function terminalName(given, task) {
  const pick = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  if (pick(given)) return pick(given).slice(0, 40);
  for (let line of String(task || '').split('\n')) {
    line = line.replace(/^\s*\[(?:Message from|Noam's|delivery)[^\]]*\]\s*/i, '').replace(/^\s*(?:Goal|Task|#+)\s*:?\s*/i, '').replace(/^\s*Noam\s*:\s*/i, '').trim();
    if (!line || /^read \S+ and carry out/i.test(line) || /^\(/.test(line) || /^\[/.test(line)) continue;
    // Cut at a sentence end only: a colon or semicolon cut "Noam: the sounds are bad" down to "Noam".
    const sentence = line.split(/(?<=[.!?])\s/)[0].replace(/[.!?:;,]+$/, '');
    const words = sentence.split(' ');
    let out = '';
    for (const w of words) { if ((out + ' ' + w).trim().length > 40) break; out = (out + ' ' + w).trim(); }
    return (out || sentence.slice(0, 40)).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();
  }
  return '';
}

/** The --image paths, each checked to be a picture file that exists. */
export function pictureFlags(flags) {
  const list = [].concat(flags.image || []).filter((p) => typeof p === 'string');
  for (const p of list) {
    if (!p.startsWith('/') || /\s/.test(p) || !/\.(png|jpe?g|gif|webp)$/i.test(p)) fail(`--image needs the full path of a picture file (png, jpg, gif, webp) without spaces: ${p}`);
    if (!existsSync(p)) fail(`--image: no such file: ${p}`);
  }
  return list;
}

function textArg(positional, flags) {
  if (typeof flags.file === 'string') return readFileSync(flags.file, 'utf8');
  return positional.join(' ');
}

const short = (s, n = 90) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// Agents whose input goes through the exact identity proof (agent-input.mjs); others keep their own path.
const TYPED_AGENTS = new Set(['codex', 'claude']);

/** What a starter sees for a helper: a live agent that cannot be typed into is "unreachable" with the reason,
 * never "idle" (lost connection, 29 Nov). Closed and sleeping helpers keep their own state. */
export function shownState(pane) {
  const state = stateOf(pane);
  if (state === 'closed' || pane?.sleeping || !TYPED_AGENTS.has(pane?.provider)) return state;
  const reach = inputReach(pane);
  return reach.ok ? state : `unreachable (${reach.reason})`;
}

export function describe(pane, selfId) {
  const who = pane.id === selfId ? ' (you)' : '';
  const parent = pane.parentPaneId ? `  started by ${pane.parentPaneId}` : '';
  return [
    `${pane.id}${who}`,
    `  ${pane.profile?.name ? `${pane.profile.name}${pane.profile.job ? ` (${pane.profile.job})` : ''} · ` : ''}${pane.project} · ${pane.provider} · ${shownState(pane)}${parent}`,
    pane.model ? `  Model: ${pane.model} · effort: ${pane.effort}${pane.modelChoiceConfirmed ? '' : ' (requested; not confirmed by launcher)'}` : null,
    stateOf(pane) === 'stuck' ? `  ${stuckNote(pane)}` : null,
    pane.goal ? `  Goal: ${short(pane.goal)}` : null,
    pane.statedTask ? `  Task: ${short(pane.statedTask)}` : null,
  ].filter(Boolean).join('\n');
}

async function target(query, selfId) {
  const panes = await fleetPanes();
  const found = resolvePane(panes, query, { selfId });
  if (found.error) fail(found.error);
  return { pane: found.pane, panes };
}

/** A saved pane is an address, not permission to type into its next process. */
export async function refreshSendTarget(expected, look = fleetPanes) {
  const matches = (await look()).filter(pane => pane.id === expected.id);
  const pane = matches.length === 1 ? matches[0] : null;
  const refuse = why => { throw Error(`NOT sent: the original agent connection is unavailable or changed. Why: ${why}. No automatic restart or resend was attempted.`); };
  if (!pane) refuse(matches.length ? 'more than one terminal has that address' : 'its terminal is no longer on the map');
  if (pane.provider !== expected.provider || pane.sessionId !== expected.sessionId || pane.runtimeRunId !== expected.runtimeRunId
    || Boolean(pane.sleeping) !== Boolean(expected.sleeping)
    || (expected.providerPresence?.pid && (pane.providerPresence?.pid !== expected.providerPresence.pid
      || pane.providerPresence?.startTime !== expected.providerPresence.startTime)))
    refuse('its terminal now runs a different agent process or conversation than when this send started');
  if (stateOf(pane) === 'closed') refuse('its agent has ended');
  // Told at once and with the reason, before anything is typed: the same answer the helper's shown state uses.
  const reach = pane.sleeping || !TYPED_AGENTS.has(pane.provider) ? { ok: true } : inputReach(pane);
  if (!reach.ok) refuse(reach.reason);
  if (stateOf(pane) === 'unknown') refuse('its state could not be read');
  return pane;
}

/** Read-only attribution, never a new execution or approval grant. */
export async function readCallerIdentity(caller, { readState } = {}) {
  if (caller.kind !== 'bot') return { kind: 'terminal', paneId: caller.paneId || null };
  if (!caller.generationId || !caller.issuingTurnId) throw Error('Current bot turn identity is unavailable.');
  const read = readState || (await import('./lib/bot-caller.mjs')).readBotCallerState;
  const state = read(caller.botFolder);
  if (state?.id !== caller.botId || state.generationId !== caller.generationId
    || (state.active || state.provider) !== caller.provider || state.inflight?.issuingTurnId !== caller.issuingTurnId)
    throw Error('Current bot turn identity changed; no identity was confirmed.');
  return { kind: 'bot', botId: caller.botId, generationId: caller.generationId,
    issuingTurnId: caller.issuingTurnId, provider: caller.provider, paneId: null };
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'help' || command === '--help' || command === '-h') return out(USAGE);
  const { positional, flags } = parseArgs(rest);
  if (flags['scope-owner-ref'] !== undefined && flags['continuation-scope'] === undefined) fail('--scope-owner-ref requires the explicit scoped launch profile.', 3);
  if (flags['continuation-scope'] !== undefined && !['start', 'send', 'ask'].includes(command)) fail('Scoped work is supported only at an explicit handoff boundary.', 3);
  const observationError = observationProblem(flags, command);
  if (observationError) fail(observationError, 2);
  const caller = resolveCaller();
  if (caller.kind === 'bot' && flags.from !== undefined) fail('A bot cannot choose a terminal caller with --from.', 2);
  if (flags.from !== undefined && flags.from !== caller.paneId) fail('The requested sender does not match this terminal caller.', 2);
  if (caller.kind === 'bot') {
    process.env.TERMFLEET_BOT_ID = caller.botId;
    process.env.TERMFLEET_BOT_NAME = caller.name;
  }
  const selfId = typeof flags.from === 'string' ? flags.from : caller.paneId || null;
  const json = flags.json === true;

  if (command === 'report') {
    if(caller.kind!=='bot'||positional.length!==1||Object.keys(flags).some(key=>key!=='json'))fail('Use report with one original assignment from the current bot turn; no result or proof may be supplied.',3);
    const {reportOwnerAssignment}=await import('./lib/owner-report-client.mjs');
    const receipt=await reportOwnerAssignment(positional[0]);
    out(JSON.stringify(receipt));if(!receipt.ok)process.exit(3);return;
  }

  if (command === 'review-assignment') {
    if(caller.kind!=='bot' || positional.length!==1 || Object.keys(flags).some(key=>key!=='json'))fail('Use review-assignment with one original task claim from the current bot turn.',3);
    const {reviewOwnerAssignment}=await import('./lib/owner-assignment-client.mjs');
    const receipt=await reviewOwnerAssignment(positional[0]);
    out(JSON.stringify(receipt));if(!receipt.ok)process.exitCode=3;return;
  }

  if (command === 'identity') return out(JSON.stringify(await readCallerIdentity(caller), null, 2));


  if (command === 'context') {
    const { fleetContextHealth } = await import('./lib/context-health.mjs');
    const health = await fleetContextHealth();
    if (!health.length) return out('No agent terminals with context data.');
    if (json) return out(JSON.stringify(health, null, 2));
    const lines = health.map(h => {
      const bar = h.level === 'critical' ? '🔴' : h.level === 'elevated' ? '🟡' : '🟢';
      const name = h.name || h.paneId.slice(-8);
      const pct = `${Math.round(h.percent)}%`;
      return `${bar} ${name} (${h.provider}) ${pct} context used`;
    });
    return out(lines.join('\n'));
  }
  if (command === 'list') {
    const panes = modelChoicesForPanes((await fleetPanes()).filter((p) => flags.all === true || p.alive), readStarters());
    if (json) return out(JSON.stringify(panes.map((p) => ({ id: p.id, name: p.profile?.name || null, job: p.profile?.job || null, project: p.project, provider: p.provider, model: p.model, effort: p.effort, modelChoiceConfirmed: p.modelChoiceConfirmed, state: stateOf(p), shownState: shownState(p), reachable: shownState(p) === stateOf(p), goal: p.goal, task: p.statedTask, parentPaneId: p.parentPaneId, self: p.id === selfId })), null, 2));
    if (!panes.length) return out('No agents are running.');
    return out(panes.map((p) => describe(p, selfId)).join('\n\n'));
  }

  if (command === 'read') {
    const { pane } = await target(positional[0], null);
    const messages = recentMessages(pane, { last: Number(flags.last) || 6 });
    // A plain terminal (or an agent with no saved conversation yet) has no messages
    // to read: show what its screen says instead.
    const screen = messages.length ? null : await screenOf(pane.id, Number(flags.lines) || 30);
    if (json) return out(JSON.stringify({ id: pane.id, state: stateOf(pane), messages, screen }, null, 2));
    out(describe(pane, selfId));
    for (const m of messages) out(`\n[${m.kind === 'assistant' ? 'agent' : 'person'}${m.at ? ` ${m.at}` : ''}]\n${m.text}`);
    if (screen != null) out(`\n[screen]\n${screen || '(empty)'}`);
    return;
  }

  if (command === 'send' || command === 'ask') {
    const [who, ...words] = positional;
    // --owner-words latest|<id>: attach Noam's own message, as the bridge recorded it.
    // Checked first, so a missing record never interrupts or reaches anyone.
    let ownerWords = null;
    if (flags['owner-words'] !== undefined) {
      const ref = typeof flags['owner-words'] === 'string' ? flags['owner-words'] : 'latest';
      ownerWords = findOwnerWords(ref, { botId: process.env.TERMFLEET_BOT_ID || null });
      if (!ownerWords) fail(ref === 'latest' && !process.env.TERMFLEET_BOT_ID
        ? 'Use a message id: "latest" works inside a bot. termfleet-team verify lists them.'
        : `No message from Noam matches "${ref}". termfleet-team verify lists the recorded ones.`);
    }
    // --image <path> (repeatable): the picture goes on its own line, which the sender pastes on its
    // own so Claude and Codex both attach it (a path inside the words stays text).
    const pictures = pictureFlags(flags);
    let text = [textArg(words, flags) || (ownerWords ? 'Noam\'s message below is for you.' : (pictures.length ? 'Pictures for you (attached).' : '')), ...pictures].join('\n');
    if (!text.trim()) fail('Nothing to send.');
    if (flags.observe) text = '[Coordination only: this does not transfer ownership or assign mentioned requests. It is not an instruction from Noam.]\n' + text;
    // TF-102: the hand-off names Noam's items, and his exact words for them (plus his open and
    // approved words on the same topic) are attached; the receipt mark proves it arrived.
    const reqs = requirementIds(flags, text, { selfId, ownerWords });
    if (reqs.error) fail(reqs.error);
    const delivery = newDeliveryId();
    let requirements = null;
    if (reqs.ids.length) {
      const brief = briefItems(reqs.ids);
      if (brief.error) fail(brief.error);
      requirements = briefBlock(brief, { delivery });
    }
    // --dry-run: print exactly what the receiver would get, send nothing.
    if (flags['dry-run'] === true) {
      const sender = process.env.TERMFLEET_BOT_NAME ? { id: `bot:${process.env.TERMFLEET_BOT_ID || ''}`, bot: process.env.TERMFLEET_BOT_NAME } : (selfId ? { id: selfId } : null);
      return out(framedMessage(text, sender, { ownerWords, requirements, delivery }));
    }
    // Send door, steps 2 and 4 (approved desktop release, 26 Nov): a send to this bot's finished helper continues that helper's own
    // conversation (same hand-off, no new helper); a refusal is recorded at the door with its reason, never only printed.
    const live = await fleetPanes(), found = resolvePane(live, who, { selfId });
    if ((found.error || ['closed'].includes(stateOf(found.pane))) && botFolder() && !flags.observe) {
      const { continueFinishedHelper } = await import('./lib/continue-helper.mjs');
      const result = await continueFinishedHelper({ who, text, command, reqs, delivery, ownerWords, requirements, found, selfId,
        caller, noteDelivery, recordHelper, framedMessage, requestDaemon, here, stageChildTask });
      if (!result.ok) fail(result.message, 3);
      return out(json ? JSON.stringify({ ok: true, id: result.pane, delivery, continued: true, received: result.received }) : result.message);
    }
    if (found.error) fail(found.error);
    const originalPane = found.pane, panes = live;
    let pane = originalPane;
    // A plain shell terminal has no agent to receive and queue a message; typing text into it
    // as commands is a safety bug. Refuse the send entirely.
    if (pane.provider === 'shell') fail(`Cannot send to ${pane.profile?.name || pane.project || pane.id} (${pane.id}): it is a plain shell with no agent. Text typed into it would run as commands. Hand it over first, or start an agent in it.`);
    // The assignment contract (S2.31): for bots in the rollout table, a busy agent never gets an unrelated instruction typed into its running work.
    if (caller.kind === 'bot' && caller.botFolder) {
      try {
        const { contractGate } = await import('./lib/contract-send.mjs');
        const { chatStore } = await import('../termcontrol/bridge/chat-store.mjs');
        const chat = chatStore(caller.botFolder).text().split('\n').filter(Boolean).slice(-300).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        const gate = contractGate({ caller, pane, chat, text, reqIds: reqs.ids, flags });
        if (gate.action === 'refuse') { recordInBot({ role: 'handoff', pane: pane.id, to: agentLabel(pane.profile?.name || pane.project), text: gate.message.slice(0, 600) }); fail(gate.message, 3); }
        if (gate.action === 'queue') out(gate.message);
      } catch (error) { if (/NOT sent/.test(String(error?.message))) throw error; /* a contract fault never blocks a send */ }
    }
    try {
      const scoped = reserveScopedAssignment({ flags, ownerWords, requestIds: reqs.ids, deliveryId: delivery, checkout: pane.cwd, pane });
      if (scoped && !scoped.allowed) fail(scoped.reason, 3);
    } catch (error) { fail(`Scoped work was not sent: ${error.message}`, 3); }
    const name = agentLabel(pane.profile?.name || pane.project);
    // One message, one delivery entry: recorded before any input; whether the agent received it is looked up in its own record.
    const owes = Boolean(botFolder()) && !flags.observe && (command === 'ask' || reqs.ids.length > 0);
    const askDelivery = (work = false) => {
      const entry = noteDelivery({ state: 'asked', delivery, pane: pane.id, provider: pane.provider || null, sessionId: pane.sessionId || null, cwd: pane.cwd || null, to: name, words: text.trim().slice(0, 600), kind: command, owes: work, task: terminalName(null, text) || String(text).trim().slice(0, 120), requestIds: reqs.ids });
      if (entry && entry.ok !== true) fail(entry.reason || 'The message could not be recorded, so nothing was sent.', 3);
    };
    const ownerCaller=resolveBotCaller();
    if(flags.observe && ownerCaller?.workflowScope?.kind==='owner-request-v1')fail('Owner-request workflows cannot send through observation mode. Nothing was sent.',3);
    if(ownerCaller?.workflowScope?.kind==='owner-request-v1') {
      // This branch precedes Escape, prompt handling, local writes and follow enrollment.
      if(flags.interrupt===true || pictures.length)fail('This owner dispatch does not support interruption or pictures. Nothing was sent.',3);
      askDelivery();
      const {dispatchOwnerReport}=await import('./lib/owner-report-client.mjs');
      const result=await dispatchOwnerReport({assignmentId:ownerCaller.workflowScope.claimId,paneId:pane.id,
        deliveryId:delivery,requestIds:reqs.ids,text,...(ownerWords?{ownerWordsId:ownerWords.id}:{})});
      noteDelivery({delivery,state:!result.ok&&result.notSent===true?'refused':'typed',reason:result.message,...(result.ok?{}:{told:true})});
      if(!result.ok)fail(`${result.message}${result.notSent===true?'':' Do not resend automatically.'}`,3);
      return out(json?JSON.stringify({...result,id:pane.id,delivery,items:reqs.ids}):result.message);
    }
    // A bot runs outside the terminals; its messages say which bot sent them.
    const bot = caller.kind === 'bot' ? { id: `bot:${caller.botId}`, bot: caller.name } : null;
    const from = bot || panes.find((p) => p.id === selfId) || (selfId ? { id: selfId } : null);
    askDelivery(owes);
    pane = await refreshSendTarget(originalPane).catch((error) => { noteDelivery({ delivery, state: 'refused', reason: error.message, told: true }); throw error; });
    if (flags.interrupt === true && !pane.sleeping) {
      // Esc stops the running turn in Claude, Codex and OpenCode; the message then
      // starts a fresh one instead of waiting in the queue (Grok Bot's "interrupt").
      await writeAgentInput(pane,'\u001b');
      await new Promise((r) => setTimeout(r, 600));
    }
    // A startup question on screen (Claude's folder trust, Codex's hook review) is answered or
    // reported first: typed text and Enter went into it and chose "No, exit" (2026-10-23).
    if (['claude', 'codex'].includes(pane.provider) && !pane.sleeping) {
      const startup = trustDecision(await screenOf(pane.id, 40), { cwd: pane.cwd || null });
      if (startup?.error) noteDelivery({ delivery, state: 'refused', reason: startup.error, told: true });
      if (startup?.error) fail(`NOT sent to ${pane.profile?.name || pane.project} (${pane.id}). ${startup.error}`, 3);
      if (startup?.press) {
        pane = await refreshSendTarget(originalPane);
        await writeAgentInput(pane,startup.press);
        await new Promise((r) => setTimeout(r, 200));
        pane = await refreshSendTarget(originalPane);
        await writeAgentInput(pane,'\r');
        await new Promise((r) => setTimeout(r, 2500));
        out(startup.note);
      }
    }
    pane = await refreshSendTarget(originalPane);
    // A fresh owner follow records its own pre-send checkpoint, never the old helper's incarnation.
    const followCaller=!flags.observe ? resolveBotCaller() : null;
    const followAssignment=pane.provider==='codex' && followCaller?.workflowScope?.kind==='owner-request-v1'
      ? prepareOwnerFollowAssignment({caller:followCaller,bot:readBotJson(followCaller.botFolder),pane,
        requestIds:reqs.ids,framed:framedMessage(text,from,{ownerWords,requirements,delivery}),checkpoint:captureOwnerFollowCheckpoint(pane)}) : null;
    // The follow that wakes this bot is written BEFORE any input, so a kill while waiting cannot leave a working agent nobody follows.
    // It is active only once the delivery entry says the agent received the message, and not while this command waits for the answer itself.
    const follows = !flags.observe && !followAssignment && Boolean(botFolder());
    const follow = (extra = {}) => recordHelper({ paneId: pane.id, sessionId: pane.sessionId || null, provider: pane.provider || null, task: String(text).trim().slice(0, 200), cwd: pane.cwd || null, followed: true, ...extra });
    const sentAs = process.env.TERMFLEET_BOT_CALLER_TOKEN ? { sentAs: delivery } : {};
    const asked = command === 'ask' && follows;
    if (asked && !follow({ ...sentAs, activeAt: Date.now() + 60_000 })) { noteDelivery({ delivery, state: 'refused', reason: 'The follow could not be saved.', told: true }); fail('The follow could not be saved before sending, so nothing was sent.', 3); }
    const since = Date.now();
    const wasBusy = pane.turn === 'working' || pane.producing === true;
    const sent = await delegate(pane, text, { from, ownerWords, requirements, delivery });
    if (sent.error) {
      // Nothing was typed: refused. An outcome nobody could see stays typed until the agent's own record, or the bound, decides.
      noteDelivery({ delivery, state: sent.notSent === true ? 'refused' : 'typed', reason: sent.message || sent.error, told: true });
      if (asked && sent.notSent === true) endOwnFollow(delivery, 'not-delivered');
      recordTeamDelivery(recordActionEvidence, { bot_id: process.env.TERMFLEET_BOT_ID, terminal_id: pane.id, session_id: pane.sessionId || null, delivery, request_ids: reqs.ids, state: 'failed' });
      // The terminal service answers a refused input with a bare code; the starter reads it in words (29 Nov).
      const said = sent.message || sent.error;
      fail(serviceRefusal(said) ? `NOT sent to ${name} (${pane.id}): ${serviceRefusal(said)}.` : said);
    }
    noteDelivery({ delivery, state: sent.held ? 'held' : 'typed' });
    const unchecked = !keepsRecord(pane.provider);
    // Delivered means received: the mark is in its own conversation. A message
    // held for a busy Codex agent goes in, with any others, the moment its turn ends.
    const receipt = sent.held
      ? { received: false, queued: true, notes: [], message: 'the message is saved in its queue. Receipt and a returned answer are not confirmed.' }
      : await confirmReceipt(pane, { token: `[delivery ${delivery}]`, wasBusy, since, timeoutMs: (Number(flags['receipt-timeout']) || 25) * 1000, deps: receiptDeps(pane) });
    if (unchecked && receipt.reason === 'turn-unproven') { receipt.unverified = true; receipt.message = 'it began a turn, but this agent keeps no record of its own, so whether it read the message cannot be checked. Do not send it again for that reason.'; noteDelivery({ delivery, state: 'typed', turnStarted: true, told: true }); }
    for (const note of receipt.notes) out(note);
    recordTeamDelivery(recordActionEvidence, { bot_id: process.env.TERMFLEET_BOT_ID, terminal_id: pane.id, session_id: pane.sessionId || null, delivery, request_ids: reqs.ids, state: receipt.received ? 'received' : receipt.queued ? 'queued' : 'failed' });
    // The bridge looks in the receiver's record itself; what it stored is the answer. (Not a bot: there is no entry, only this check.)
    if (receipt.received) { const entry = noteDelivery({ delivery, state: 'received', sessionId: receipt.sessionId }); if (entry && entry.state !== 'received') Object.assign(receipt, { received: false, queued: true, message: 'its record could not be confirmed yet.' }); }
    if (!receipt.received && !receipt.queued) {
      noteDelivery({ delivery, state: receipt.reason === 'trust-prompt' ? 'refused' : 'typed', reason: receipt.message, told: true });
      if (asked && receipt.reason === 'trust-prompt') endOwnFollow(delivery, 'not-delivered');
      recordInBot({ role: 'handoff', pane: pane.id, to: name, text: `NOT delivered: ${receipt.message}`.slice(0, 600) });
      fail(`NOT delivered to ${name} (${pane.id}). ${receipt.message}`, 3);
    }
    if (reqs.ids.length) recordRequirement(reqs.ids.map((id) => ({ e: 'assign', id, pane: pane.id, delivery, by: from?.id || selfId || null })));
    // "Handed to" is drawn by the delivery entry when the agent received it, never for a message that was only held or typed.
    if (receipt.queued && follows && !asked && !follow(sentAs)) fail('Input may be queued, but its observation receipt could not be saved. The answer remains owed; do not resend automatically.', 3);
    if (followAssignment && !recordHelper({paneId:pane.id,sessionId:pane.sessionId,provider:pane.provider,task:String(text).trim().slice(0,200),cwd:pane.cwd||null,followed:true,followAssignment,completionEnrollment:followAssignment.checkpoint}))fail('Input may have been sent, but its exact follow receipt was not durably confirmed. Do not resend automatically.',3);
    const items = reqs.ids.length ? ` with Noam's items ${reqs.ids.join(', ')}` : '';
    if (command === 'send') return out(json ? JSON.stringify({ ok: true, id: pane.id, received: receipt.received, queued: Boolean(receipt.queued), ...(receipt.unverified ? { unverified: true } : {}), delivery, items: reqs.ids }) : receipt.received
      ? `Sent to ${name} (${pane.id})${items}; it received it.`
      : sent.held ? `Held for ${name} (${pane.id})${items}: ${receipt.message}`
      : receipt.unverified ? `Typed into ${name} (${pane.id})${items}: ${receipt.message}`
      : `Typed into ${name} (${pane.id})${items}, NOT read yet: ${receipt.message}`);
    // A bot that waits silently looks stuck (paper-bot_dev sat 10 minutes on "Checking
    // something"): inside a bot, wait at most 20 seconds, then follow the agent instead. A bot
    // has one lane; a 2-minute wait made Noam's next message wait behind it (median 124 s, 2026-10-26).
    const inBot = Boolean(botFolder());
    const limit = inBot ? Math.min(Number(flags.timeout) || BOT_WAIT_S, BOT_WAIT_S) : Number(flags.timeout) || 600;
    const result = await waitForReply(pane.id, { since, timeoutMs: limit * 1000 });
    const waited = inBot && result.error && /time/i.test(`${result.error} ${result.note || ''}`);
    if (asked && !waited) endOwnFollow(delivery, 'answered');
    if (waited) {
      // Only held or typed, not read: the follow starts when its entry says received.
      if (receipt.queued && !receipt.unverified) return out(`${pane.profile?.name || pane.project || pane.id} has not read the message yet: it is stored in its queue. Receipt and an answer are not confirmed; the follow starts only when its own record shows the read. The answer remains owed.`);
      return out(`${pane.profile?.name || pane.project || pane.id} has no confirmed answer after ${limit} seconds. An observation receipt is saved; a wake and a checked answer are not confirmed. The answer remains owed.`);
    }
    if (owes && !result.error) noteHandOff({ pane: pane.id, state: 'finished' }); // the answer is in front of the bot: its reply is the report
    if (json) return out(JSON.stringify(result.error ? result : { state: result.state, reply: result.reply, note: result.note || null }, null, 2));
    if (result.error) fail(result.note || result.error, 2);
    if (result.note) out(result.note);
    return out(result.reply ? result.reply.text : 'It finished without a written answer; use read to look.');
  }

  if (command === 'wait') {
    const { pane } = await target(positional[0], null);
    const inBotWait = Boolean(botFolder());
    const waitLimit = inBotWait ? Math.min(Number(flags.timeout) || BOT_WAIT_S, BOT_WAIT_S) : Number(flags.timeout) || 600;
    const result = await waitForReply(pane.id, { since: 0, timeoutMs: waitLimit * 1000 });
    if (inBotWait && result.error && /time/i.test(`${result.error} ${result.note || ''}`)) {
      if (!recordHelper({ paneId: pane.id, sessionId: pane.sessionId || null, provider: pane.provider || null, task: pane.title || pane.project || '', cwd: pane.cwd || null, followed: true })) fail('The observation receipt could not be saved. No wake or answer was confirmed.', 3);
      return out(`${pane.profile?.name || pane.project || pane.id} has no confirmed answer after ${waitLimit} seconds. An observation receipt is saved; a wake and a checked answer are not confirmed. The answer remains owed.`);
    }
    if (json) return out(JSON.stringify(result, null, 2));
    if (result.error) fail(result.note || result.error, 2);
    if (result.note) out(result.note);
    return out(result.reply ? result.reply.text : `${pane.project} is ${result.state}.`);
  }

  if (command === 'start') {
    const byProject = typeof flags['project-id'] === 'string' ? flags['project-id'] : null;
    const ownWords = byProject && !['task', 'task-file', 'file'].some(key => flags[key] !== undefined);
    // The requests this start serves go with the ask: the bridge decides by the turn's cause (TF-217) and says whether saved findings are stale.
    const askedIds = (() => { try {
      const words = typeof flags.task === 'string' ? flags.task : ['task-file', 'file'].map((k) => typeof flags[k] === 'string' ? readFileSync(flags[k], 'utf8') : '').join('\n');
      const owner = flags['owner-words'] === undefined ? null : findOwnerWords(String(flags['owner-words']), { botId: caller.kind === 'bot' ? caller.botId : null });
      return requirementIds(flags, words, { selfId, ownerWords: owner }).ids || [];
    } catch { return []; } })();
    const entry = askStart({ form: flags['continuation-scope'] !== undefined ? 'scoped' : ownWords ? 'own-words' : 'task', provider: typeof flags.provider === 'string' ? flags.provider : null,
      project: byProject, cwd: typeof flags.cwd === 'string' ? flags.cwd : null, why: typeof flags.why === 'string' ? flags.why : null, task: terminalName(flags.name, typeof flags.task === 'string' ? flags.task : flags.title) || null, requestIds: askedIds });
    if (entry?.refused) fail(`Not started: ${entry.refused}`, 4);
    if (flags['project-id'] !== undefined && !byProject) fail('--project-id needs the id of a saved project.', 2);
    if (byProject) {
      if (flags.cwd !== undefined || flags['continuation-scope'] !== undefined) fail('--project-id chooses the folder: leave out --cwd and --continuation-scope.', 2);
      try { const { resolveProject } = await import('../termcontrol/bridge/projects.mjs'), { readWorkspace } = await import('../termcontrol/bridge/inventory.mjs'); flags.cwd = resolveProject(readWorkspace(), byProject).cwd; flags.near = flags.cwd; }
      catch (error) { fail(`Not started: ${error.message}`, 2); }
    }
    if (ownWords) {
      // The task is Noam's own request words, nothing else. In a turn that holds his claim the keeper verifies the launch itself;
      // where it cannot (it has no launch source, or cannot see this turn), the same words start through the ordinary launch.
      const scope = botFolder() ? resolveBotCaller()?.workflowScope : null, claimed = scope?.kind === 'owner-request-v1' ? scope : null;
      // Explicit choices use the ordinary launch contract; the keeper reservation has a fixed profile.
      if (claimed && flags.provider === 'codex' && flags.req === undefined && flags.model === undefined && flags.effort === undefined) {
        const { startOwnerAssignment } = await import('./lib/owner-report-client.mjs');
        const receipt = await startOwnerAssignment(claimed.claimId, byProject);
        if (receipt.ok || !KEEPER_CANNOT_VERIFY.has(receipt.code)) {
          // A reserved card is not a started terminal: the entry stays asked until the keeper's own receipt is seen.
          if (receipt.ok) settleStart('asked', { pane: receipt.paneId, assignmentId: claimed.claimId, reason: receipt.message });
          else if (receipt.notSent === true || receipt.received === false && receipt.state !== 'unknown') settleStart('refused', { reason: receipt.message });
          else settleStart('asked', { reason: receipt.message });
          out(JSON.stringify(receipt)); if (!receipt.ok) process.exit(3); return;
        }
      }
      const ids = claimed?.requestIds?.length ? claimed.requestIds : requirementIds(flags, '', { selfId }).ids || untakenItems({ selfId }).map(item => item.id);
      if (!ids.length) fail('Not started: no request of his to start from. Name it with --req R-<n>, or give the work with --task.', 2);
      const brief = briefItems(ids); if (brief.error) fail(brief.error);
      flags.req = ids.join(','); flags.task = brief.named.map(item => item.words).join('\n\n');
      if (typeof flags.why !== 'string') flags.why = 'a start by project with his own request words';
    }
    const taskInputs = ['task', 'task-file', 'file'].filter(key => flags[key] !== undefined);
    if (taskInputs.length !== 1) fail('Start needs exactly one of --task, --task-file or --file.', 2);
    const taskInput = taskInputs[0];
    if (typeof flags[taskInput] !== 'string' || !flags[taskInput].trim()) fail('The task input must not be empty.', 2);
    let taskText = taskInput === 'task' ? flags.task : readFileSync(flags[taskInput], 'utf8');
    if (!taskText.trim()) fail('The task file must contain a nonempty task.', 2);
    // One bot runs at most a few terminals at once (default 3): past that it closes one first.
    const ownDir = botFolder();
    if (ownDir) {
      let helpers = [], bot = null;
      try { helpers = JSON.parse(readFileSync(join(ownDir, 'helpers.json'), 'utf8')); } catch { helpers = []; }
      try { bot = readBotJson(ownDir); } catch { bot = null; }
      const limit = botTerminalLimit({ bot });
      const running = liveBotTerminals(helpers, await fleetPanes());
      if (running.length >= limit) fail(`Not started: you already run ${running.length} terminals (${running.join(', ')}) and the limit is ${limit}. Close one you are done with (termfleet-team close <who>) or wait for one to finish, then start again.`, 4);
    }
    // A bot never starts a terminal in the home folder, the root, or a folder with no project in it.
    if (ownDir) {
      const where = typeof flags.cwd === 'string' && flags.cwd ? flags.cwd : process.cwd();
      const problem = startFolderProblem(where, { botsHome: process.env.TC_BOTS_HOME || join(process.env.HOME || '', 'TermFleet', 'bots') });
      if (problem) fail(`Not started: ${problem} Use the real project folder (the one with its code), for example the folder named in the request or its repository, and run termfleet-team start again with --cwd <that folder>. If you do not know which, tell Noam you need the project folder instead of guessing.`, 2);
    }
    // TF-102: the task carries Noam's items in his words and a receipt mark, so the start is
    // confirmed only once the new agent has really begun (not stuck on a startup prompt).
    const startPictures = pictureFlags(flags);
    // Every terminal gets a plain name: on its map card and in TermControl's list (complaint #17).
    const startName = terminalName(flags.name, taskText);
    if (startName && typeof flags.title !== 'string') flags.title = startName;
    let worktreeMeta = null;
    if (flags.files || flags.worktree === true) {
      const { checkFileScopeConflicts, createHelperWorktree, parseFileClaims } = await import('./lib/parallel-worktree.mjs');
      const targetCwd = typeof flags.cwd === 'string' && flags.cwd ? flags.cwd : process.cwd();
      const claimed = parseFileClaims(flags.files);
      if (claimed.length && ownDir && flags.worktree !== true) {
        let helpers = [];
        try { helpers = JSON.parse(readFileSync(join(ownDir, 'helpers.json'), 'utf8')); } catch { helpers = []; }
        const liveIds = new Set((await fleetPanes()).filter((p) => p.alive).map((p) => p.id));
        const check = checkFileScopeConflicts({ cwd: targetCwd, files: claimed, helpers, livePaneIds: liveIds });
        if (!check.ok) fail(`Not started: ${check.error}`, 4);
      }
      if (flags.worktree === true) {
        const wt = createHelperWorktree(targetCwd, { name: startName || 'helper' });
        if (wt.error) fail(`Not started: ${wt.error}`, 2);
        flags.cwd = wt.worktreePath;
        worktreeMeta = { baseRepo: wt.baseRepo, worktree: wt.worktreePath, branch: wt.branch, ...(claimed.length ? { files: claimed } : {}) };
      } else if (claimed.length) {
        worktreeMeta = { files: claimed };
      }
    }
    // Reject explicitly; silently rewriting a prohibited choice hides the denial.
    try { assertProviderLaunch(flags.provider, { surface: 'team-start' }); }
    catch (error) { fail(error.message, 4); }
    const ownerWords = flags['owner-words'] === undefined ? null : findOwnerWords(String(flags['owner-words']), { botId: caller.kind === 'bot' ? caller.botId : null });
    if (flags['owner-words'] !== undefined && !ownerWords) fail('No verified original owner message matches this start request.', 3);
    const reqs = taskText ? requirementIds(flags, taskText, { selfId, ownerWords }) : { ids: [] };
    if (reqs.error) fail(reqs.error);
    const delivery = taskText ? newDeliveryId() : null;
    // Saved findings older than the last change of the code: the helper re-reads the current state before it continues (TF-217).
    if (taskText && entry?.stale) taskText = `Saved findings for ${entry.stale.ids.join(', ')} are older than the last code change${entry.stale.codeAt ? ` (${new Date(entry.stale.codeAt).toISOString().slice(0, 16)}Z)` : ' or than a day'}: re-read the current state first, then continue.\n\n${taskText}`;
    if (taskText) {
      if (flags['continuation-scope'] !== undefined) {
        const brief = briefItems(reqs.ids); if (brief.error) fail(brief.error);
        taskText = `${taskText.trim()}\n\nRestricted local assignment: edit, build, test and verify only in the authorized checkout. Network, plugins, hooks, external tools, delegation, later terminal input and post-exit shells are unavailable. Use headless checks only; never open a window on the operator's screen. Report the actual result and any limitation in your final answer. Do not update external request stores or claim a deployment.\nCanonical request items:\n${brief.named.map(item => `- ${item.id}: ${item.words}`).join('\n')}\n[delivery ${delivery}]`;
      } else {
      const brief = reqs.ids.length ? briefItems(reqs.ids) : null;
      if (brief?.error) fail(brief.error);
      taskText = newAgentTask(taskText, brief, delivery);
      }
    }
    let scoped = null;
    try {
      if (flags['continuation-scope'] !== undefined && startPictures.length) throw new Error('Scoped work cannot send later terminal input.');
      scoped = reserveScopedAssignment({ flags, ownerWords, requestIds: reqs.ids, deliveryId: delivery,
        checkout: flags.cwd || process.cwd(), prompt: taskText });
      if (scoped && !scoped.allowed) fail(scoped.reason, 3);
    } catch (error) { fail(`Scoped work was not started: ${error.message}`, 3); }
    const args = ['spawn'];
    for (const key of ['provider', 'model', 'effort', 'cwd', 'title', 'goal', 'near', 'why']) if (typeof flags[key] === 'string') args.push(`--${key}`, flags[key]);
    if (scoped) {
      if (flags.model || flags.effort || flags.near || flags.goal) fail('Scoped work uses the fixed native launch profile; model, effort, near and goal overrides are unsupported.', 3);
      args.push('--scope-reservation', scoped.reservationPath, '--no-start-app');
    }
    if (taskText) {
      const file = stageChildTask(taskText);
      args.push('--task-file', file);
    }
    const enrollmentStartedAt = Date.now();
    const spawnEnv = flags.provider === 'agy'
      ? {
          ...process.env,
          TC_CONFIG_DIR: process.env.TC_CONFIG_DIR || join(homedir(), '.config', 'termcontrol'),
          MASTER_PLAN_HOME: process.env.MASTER_PLAN_HOME || join(homedir(), '.local', 'share', 'master-plan'),
          TERMFLEET_AGY_COMMAND: resolveProviderCommand('agy').command,
        }
      : process.env;
    const run = spawnSync(process.execPath, [join(here, 'termfleet-child.mjs'), ...args], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', env: spawnEnv });
    process.stdout.write(run.stdout || '');
    let made = {};
    try { made = JSON.parse(String(run.stdout || '').trim().split('\n').filter((l) => l.startsWith('{')).pop() || '{}'); } catch { made = {}; }
    // The app refused the start and said why (12 Nov 2026: "Claude launch denied: owner-approval-required" on every
    // new Claude helper since 11 Nov). This used to wait 90 seconds for a task that could not begin and then say only
    // "did NOT start", so no caller ever saw the reason (Noam R-27297). Say it at once.
    if (made.ok === false && (made.detail || made.reason)) {
      const why = String(made.detail || made.reason).slice(0, 400);
      recordInBot({ role: 'handoff', pane: made.childPaneId || null, to: 'a new terminal agent', text: `NOT started: ${why}`.slice(0, 600) });
      fail(`The new terminal was NOT started. The app refused it: ${why}`, 3);
    }
    if (made.childPaneId) {
      // Child creation owns provider selection (including the default). Optional
      // caller flags are not evidence of what actually launched. Scoped creation
      // has its separate fixed-Codex native contract and never uses this receipt.
      if (ownDir && !scoped && (run.status !== 0 || made.ok !== true
        || !['codex', 'claude', 'opencode', 'agy', 'shell'].includes(made.provider)
        || flags.provider && made.provider !== flags.provider))
        failCreated(made.childPaneId, `Terminal ${made.childPaneId} was created, but its agent identity was not confirmed. Preserve it and inspect its creation receipt before continuing; do not start another worker.`, 3);
      if (worktreeMeta?.worktree) {
        const { recordWorktreeOwner } = await import('./lib/branch-disposition.mjs');
        if (!recordWorktreeOwner(worktreeMeta.baseRepo, { ...worktreeMeta, paneId: made.childPaneId })) failCreated(made.childPaneId, `Terminal ${made.childPaneId} was created, but its branch ownership could not be saved. Preserve its worktree and inspect the linkage before continuing.`, 3);
      }
      if (startName) {
        try {
          const { profiles } = await import('../termcontrol/bridge/profiles.mjs');
          if (!profiles.get(made.childPaneId)?.name) profiles.save(made.childPaneId, { ...(profiles.get(made.childPaneId) || {}), name: startName });
        } catch { /* the card title still carries the name */ }
      }
      const registered = recordHelper({ paneId: made.childPaneId, provider: scoped ? 'codex' : made.provider || null, task: String(flags.task || flags.title || '').slice(0, 300), cwd: flags.cwd || null,
        ...(worktreeMeta || {}),
        completionEnrollment: { kind: 'new-session', registeredAt: enrollmentStartedAt } });
      if (ownDir && !registered) failCreated(made.childPaneId, `Terminal ${made.childPaneId} was created, but its bot ownership receipt could not be saved. Do not start another worker; inspect this linkage first.`, 3);
      recordInBot({ role: 'handoff', pane: made.childPaneId, to: 'a new terminal agent', text: String(flags.task || flags.title || '').slice(0, 600) });
      settleStart('asked', { pane: made.childPaneId });
      if (taskText && flags['no-wait'] !== true) {
        const started = await confirmStarted(made.childPaneId, { token: `[delivery ${delivery}]`, timeoutMs: (Number(flags['start-timeout']) || 90) * 1000, deps: receiptDeps() });
        for (const note of started.notes) out(note);
        recordTeamDelivery(recordActionEvidence, { bot_id: process.env.TERMFLEET_BOT_ID, terminal_id: made.childPaneId, delivery, request_ids: reqs.ids, state: started.started ? 'received' : 'failed', started: started.started });
        if (!started.started) {
          recordHelper({ paneId: made.childPaneId, ended: true, endReason: 'start-timeout' });
          recordInBot({ role: 'handoff', pane: made.childPaneId, to: 'a new terminal agent', text: `NOT started: ${started.message}`.slice(0, 600) });
          fail(`The new terminal (${made.childPaneId}) did NOT start its task. ${started.message}`, 3);
        }
        if (reqs.ids.length) recordRequirement(reqs.ids.map((id) => ({ e: 'assign', id, pane: made.childPaneId, delivery, by: caller.kind === 'bot' ? `bot:${caller.botId}` : selfId || null })));
        settleStart('started', { pane: made.childPaneId });
        out(`It started its task${reqs.ids.length ? ` with Noam's items ${reqs.ids.join(', ')}` : ''}.`);
        // The task file cannot carry a picture; once it is running, each one is pasted in on its own.
        if (startPictures.length) {
          const { sendToPane } = await import('../termcontrol/bridge/send.mjs');
          const matches = (await fleetPanes()).filter(p => p.id === made.childPaneId);
          if (matches.length !== 1) fail('The pictures were NOT sent: the new agent connection was not confirmed. Do not resend automatically.', 3);
          const pane = await refreshSendTarget(matches[0]);
          const sent = await sendToPane(pane, ['Pictures for this task, from Noam (attached):', ...startPictures].join('\n'));
          out(sent.error ? `The pictures were NOT sent: ${sent.error}` : `Sent ${startPictures.length} picture${startPictures.length === 1 ? '' : 's'} to it.`);
        }
      }
    }
    if (made.childPaneId && run.status === 0) settleStart('started', { pane: made.childPaneId });
    else settleStart('refused', { reason: 'The start command ended without a confirmed terminal. Check the map before starting again.' });
    process.exit(run.status ?? 1);
  }

  if (command === 'follow') {
    // Following registers observation; it does not prove a parent can be woken.
    if (!botFolder()) fail('Following works inside a bot.');
    const { pane } = await target(positional[0], null);
    const why = String(flags.why || pane.title || pane.project || '').slice(0, 300);
    if (!recordHelper({ paneId: pane.id, sessionId: pane.sessionId || null, provider: pane.provider || null, task: why, cwd: pane.cwd || null, followed: true })) fail('The observation receipt could not be saved; following was not confirmed.', 3);
    noteHandOff({ pane: pane.id, kind: 'follow', state: 'started', task: why });
    return out(`Observation receipt saved for ${pane.profile?.name || pane.project || pane.id} (${pane.id}). A wake and a checked answer are not confirmed.`);
  }

  if (command === 'unfollow') {
    // Noam 2026-10-21: bots kept reporting other bots' work he never asked about.
    const dir = botFolder();
    if (!dir) fail('Unfollowing works inside a bot.');
    const file = join(dir, 'helpers.json');
    let list = [];
    try { list = JSON.parse(readFileSync(file, 'utf8')); } catch { list = []; }
    let paneId = null, name = 'every agent you follow';
    if (flags.all !== true) {
      const query = positional.join(' ').trim();
      if (!query) fail('Say whom to unfollow, or use --all.');
      // A closed terminal is no longer in the fleet, so its id is matched straight from the list.
      const known = list.find((h) => h?.paneId === query);
      if (known) paneId = known.paneId;
      else { const { pane } = await target(query, null); paneId = pane.id; name = pane.profile?.name || pane.project || pane.id; }
      if (known) name = known.task || known.paneId;
    }
    let count;
    try{count=mutateHelperHistory(file,current=>{
      if(resolveBotCaller()?.botFolder!==dir)throw Error('The helper caller changed.');
      const result=endFollows(current,{paneId,all:flags.all===true});
      return {next:result.count?result.list:null,value:result.count};
    });}catch{fail('The follow change could not be confirmed; it was not acknowledged.',3);}
    if (!count) return out(flags.all === true ? 'You were not following anyone.' : `You were not following ${name}.`);
    noteHandOff({ pane: flags.all === true ? '*' : paneId, state: 'lost', reason: 'The bot stopped following it.' });
    return out(`Stopped following ${name}${count > 1 && flags.all === true ? ` (${count})` : ''}: its turns will not wake you.`);
  }

  if (command === 'close') {
    const dir = botFolder();
    const { runCloseCommand } = await import('./lib/team-close-command.mjs');
    const { markSelfClose } = await import('./lib/self-close-handoff.mjs');
    const r = await runCloseCommand({ query: positional.join(' ').trim(), flags, caller, dir, markSelf: paneId => markSelfClose(paneId),
      look: fleetPanes, resolvePane, stateOf, refreshCaller: resolveCaller, noteHandOff,
      record: entry => dir ? recordInBot(entry) : undefined });
    if (json) return out(JSON.stringify(r));
    return r.ok ? out(r.text) : fail(r.text, 2);
  }
  if (command === 'integrate') {
    const dir = botFolder();
    const { integrateHelperWorktree, gitTopLevel } = await import('./lib/parallel-worktree.mjs');
    const query = positional[0];
    if (!query) fail('Usage: termfleet-team integrate <who> --target <unmounted-local-branch> --test "<behavior-check>" [--url "<http://...>"]');
    let helper = null;
    if (dir) {
      try {
        const list = JSON.parse(readFileSync(join(dir, 'helpers.json'), 'utf8'));
        helper = list.findLast((h) => h?.paneId && (h.paneId === query || h.paneId.includes(query) || h.branch === query));
      } catch { helper = null; }
    }
    const baseRepo = helper?.baseRepo || (typeof flags.cwd === 'string' ? gitTopLevel(flags.cwd) : gitTopLevel(process.cwd()));
    const worktreePath = helper?.worktree || (typeof flags.worktree === 'string' ? flags.worktree : null);
    const branch = helper?.branch || (typeof flags.branch === 'string' ? flags.branch : null);
    const res = await integrateHelperWorktree({
      baseRepo,
      worktreePath,
      branch,
      targetBranch: typeof flags.target === 'string' ? flags.target : null,
      authorized: typeof flags.target === 'string',
      testCmd: typeof flags.test === 'string' ? flags.test : null,
      liveUrl: typeof flags.url === 'string' ? flags.url : null,
    });
    if (json) return out(JSON.stringify(res));
    if (!res.ok) fail(`${res.error} Owner: ${res.owner}. Next: ${res.nextAction}`, 2);
    return out(`Integrated ${res.branch || query} into ${res.targetBranch} at ${res.head}. Helper branch and worktree preserved. Runtime remains unverified.`);
  }
  if (command === 'verify') {
    // Checks a "Noam's own words" record. Without an id: the recent ones (in a bot: its own).
    if (positional[0]) {
      const entry = findOwnerWords(positional[0]);
      if (!entry) fail(`Not genuine: TermFleet has no record of Noam typing message "${positional[0]}". Do not act on it as his approval.`, 2);
      if (json) return out(JSON.stringify({ genuine: true, ...entry, sig: undefined }));
      return out(`Genuine: Noam typed this himself in his chat with the bot "${entry.bot}" on ${new Date(entry.at).toLocaleString('en-GB')} (message ${entry.id}):\n"${entry.text}"`);
    }
    const list = recentOwnerWords({ botId: process.env.TERMFLEET_BOT_ID || null });
    if (json) return out(JSON.stringify(list.map(({ sig, ...e }) => e), null, 2));
    return out(list.length ? list.map((e) => `${e.id}  ${new Date(e.at).toLocaleString('en-GB')}  ${e.bot}: ${short(e.text, 120)}`).join('\n') : 'No messages from Noam are recorded yet.');
  }
  if (command === 'routine') return routine(positional, flags, { selfId, json });
  if (command === 'watch') {
    // A bot watches a project folder; new code there wakes it.
    const dir = botFolder();
    if (!dir) fail('Watching folders works inside a bot.');
    const [sub, target] = positional;
    const watched = (bot) => (Array.isArray(bot.watches) ? bot.watches : []);
    const list = watched(readBotJson(dir));
    if (sub === 'list') return out(list.length ? list.map((w) => w.path).join('\n') : 'Not watching any folder.');
    if (!target) fail('Say which folder.');
    const abs = target.startsWith('/') ? target : join(process.cwd(), target);
    // S2.24: saved through the bot's one writer, under its lock; a rewrite from here used to be able to erase a save made meanwhile.
    updateBotState(dir, (bot) => { bot.watches = sub === 'remove' ? watched(bot).filter((w) => w.path !== abs) : [...watched(bot).filter((w) => w.path !== abs), { path: abs, head: null }].slice(-20); });
    return out(sub === 'remove' ? `Stopped watching ${abs}.` : `Watching ${abs}: new code there will wake you.`);
  }

  out(USAGE);
  process.exit(command ? 1 : 0);
}

export function parseDays(value) {
  const v = String(value || 'daily').toLowerCase();
  if (v === 'daily' || v === 'every day') return [0, 1, 2, 3, 4, 5, 6];
  if (v === 'weekdays' || v === 'mon-fri') return [1, 2, 3, 4, 5];
  if (v === 'sun-thu') return [0, 1, 2, 3, 4];
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return v.split(',').map((d) => d.trim()).map((d) => (/^\d$/.test(d) ? Number(d) : names.indexOf(d.slice(0, 3)))).filter((d) => d >= 0 && d <= 6);
}

async function routine(positional, flags, { selfId, json }) {
  const [sub, ...words] = positional;
  const store = new Routines();
  const owner = async () => {
    // Inside a bot, its own schedules belong to the bot (TF-096 part 7).
    if (typeof flags.for !== 'string' && process.env.TERMFLEET_BOT_ID && !selfId) return { id: `bot:${process.env.TERMFLEET_BOT_ID}` };
    if (typeof flags.for !== 'string') return selfId ? { id: selfId } : fail('Run this inside a TermFleet terminal, or say --for <who>.');
    const found = resolvePane(await fleetPanes(), flags.for);
    return found.error ? fail(found.error) : found.pane;
  };
  if (sub === 'add') {
    const pane = await owner();
    const text = typeof flags.message === 'string' ? flags.message : textArg(words, flags);
    const told = Object.fromEntries(['name', 'about', 'does', 'how', 'why'].filter((k) => typeof flags[k] === 'string').map((k) => [k, flags[k]]));
    const made = store.create({ pane: pane.id, text, days: parseDays(flags.days), time: String(flags.time || ''), createdBy: selfId, ...told });
    if (made.error) fail(made.error);
    const r = made.routine;
    return out(json ? JSON.stringify(made.note ? { ...r, note: made.note } : r, null, 2) : `Scheduled ${r.id}: ${describeDays(r.days)} at ${r.time}. Next run ${new Date(r.nextRunAt).toLocaleString()}.${made.note ? `\n${made.note}` : ''}`);
  }
  if (sub === 'list' || !sub) {
    const pane = await owner();
    const items = store.forPane(pane.id);
    if (json) return out(JSON.stringify(items, null, 2));
    return out(items.length ? items.map((r) => `${r.id}  ${describeDays(r.days)} ${r.time}  ${r.enabled ? 'on' : 'paused'}  ${short(r.text, 60)}`).join('\n') : 'No schedules.');
  }
  // E-25: a bot changes what its own routine sends (for one, a file the routine reads moved).
  if (sub === 'edit') {
    const text = typeof flags.message === 'string' ? flags.message : textArg(words.slice(1), flags);
    const done = store.edit(words[0], { text });
    if (done.error) fail(done.error);
    return out(json ? JSON.stringify(done.routine, null, 2) : `Changed ${done.routine.id}.`);
  }
  // The plain words a routine is explained by in the chat; its creator writes them (reminder.html, his pick R-36035).
  if (sub === 'explain') {
    const told = Object.fromEntries(['name', 'about', 'does', 'how', 'why'].filter((k) => typeof flags[k] === 'string').map((k) => [k, flags[k]]));
    const done = store.explain(words[0], told);
    if (done.error) fail(done.error);
    return out(json ? JSON.stringify(done.routine, null, 2) : `Explained ${done.routine.id}${done.routine.name ? `: ${done.routine.name}` : ''}.`);
  }
  if (sub === 'remove') {
    const removed = store.remove(words[0]);
    if (removed.error) fail(removed.error);
    return out('Removed.');
  }
  fail(`Unknown routine command "${sub}".`);
}

const USAGE = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');

const startedAsCommand = (() => {
  try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return true; }
})();
if (startedAsCommand) {
  main(process.argv.slice(2)).then(() => process.exit(0), (error) => fail(`${String(error?.message || error)}${error?.reason ? ` Why: ${error.reason}.` : ''}`));
}

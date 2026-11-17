#!/usr/bin/env node
import { pauseAlarmStep } from './pause-alarm.mjs';
import { buildTerminalProgress } from './terminal-progress.mjs';
import { writeUnaskedAudit } from './unasked-terminals.mjs';
import { runSweep } from './catch-all-sweep.mjs';
import { asyncAnswerText } from './async-answer.mjs';
import { createMaintenanceAdmission, maintenanceRefusal } from './maintenance-admission.mjs';
// TermControl bridge — read-only phase. Serves the fleet list, per-pane chat,
// and the phone app itself. Binds to localhost by default; TC_HOST=0.0.0.0 to
// reach it from a phone on the same network.
import http from 'node:http';
import { createTrialIntegration } from '../trial-control/integration.mjs';
import { TRIAL_BOT_ID } from '../trial-control/switch.mjs';
import { withNewBaseBot } from './trial-list.mjs';
import { validIds, clearEvents } from './request-clear.mjs';
import { routeTrialUrl, configuredBotIds, withNewBaseBots, seedBotRecordDirectory, moveApproved } from './trial-bots.mjs';
import { projectBotArtifacts, readBotArtifact } from './bot-artifacts.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { retrieveActionEvidence } from './action-evidence.mjs';
import { issueBotCaller, resolveBotCaller, BOT_CALLER_TOKEN_ENV } from '../../scripts/lib/bot-caller.mjs';
import { createOwnerReportDispatcher } from './owner-report-dispatcher.mjs';
import {createOwnerCheckedReporter,createOwnerReportReceiver} from './owner-checked-report.mjs';
import {createOwnerReportRecoveryObserver} from './owner-report-recovery.mjs';
import {createExclusiveOwnerLauncher,exclusiveLaunchListenerReady} from './owner-exclusive-launch.mjs';
import {ownerReportPlanPolicy,withOwnerReportPlanStore} from './plan-completion.mjs';
import { trustDecision } from './delivery.mjs';
import { handleBotRequirementsCommand, loadStrictRequirementsLedger } from './bot-requirements-command.mjs';
import { interruptOwnedHelpers } from './helper-stop.mjs';
import { createContinuationReviewObserver } from './continuation-review-observer.mjs';
import { createAuthenticatedScopeIntake, createAuthenticatedScopeLookup } from './authenticated-scope-intake.mjs';
import { createFileContinuationRunner, canResumeFileContinuationOwner } from './continuation-file-runner.mjs';
import { linkObservedHelper } from './helper-link.mjs';
import { getTokenSummary } from './token-monitor.mjs';
import { canvasSidebarView, listPanes, reconcileLivePanes, readWorkspace, inventoryVersion } from './inventory.mjs';
import { rolloutForStart, promptToken, completionLifecycle } from './adapters/codex.mjs';
import { claudeTranscript, PATHS } from './paths.mjs';
import { readFeed } from './feed.mjs';
import { handleAuthRoutes, currentUser as authenticatedUser, requireAuth, isLocalRecoveryRequest } from './auth.mjs';
import { ownerUser } from './accounts.mjs';
import { SiteConsentHost, discoverSiteConsentServers } from './site-consent-host.mjs';
import { createSiteConsentHttp } from './site-consent-http.mjs';
import { createSiteConsentLaunch, localConsentPreparation, CONSENT_BOT } from './site-consent-launch.mjs';
import { findOwnerWords } from './owner-words.mjs';
import { checkStalledBots } from './stall-wake.mjs';
import { durationsFromBots, usualMinutes } from './eta.mjs';
import { agentLabel, isPlainPurpose } from '../app/housekeeping.mjs';
import { checkCanary, readCanary, CANARY_EVERY_MS } from './canary.mjs';
import { sendToPane, answerPrompt, answerScreenChoice, sendCustomAnswer, sendKey, liveSessionIds, toggleMultiChoice, submitMultiChoice, answerMultiChoice, inputBoxText } from './send.mjs';
import { requestClose } from '../../scripts/lib/close-request.mjs';
import { hasVerifiedHelperClosure, recordHelperClosure } from '../../scripts/lib/helper-close-disposition.mjs';
import { createBotBatchSnapshot } from './bot-batch-snapshot.mjs';
import { createBotBatch } from './bot-batch.mjs';
import { botClosePlan, closeBotItems, removeBot } from './bot-close.mjs';
import { cleanupPlan, cleanupScreenState, closeIdleTerminals, descendantsOf, processTable, cardlessSessions, autoCloseFinished, helperRoles, startedByCommand, rememberStarters, finishedHelperToken, cleanHelperWorktree, pruneStaleSidecars } from './idle-cleanup.mjs';
import { projectInteractiveQuestions } from './interactive-questions.mjs';
import { appendAction, paneLogFile } from './action-log.mjs';
import { parentsByPane, fleetPanes, stateOf } from './orchestrate.mjs';
import { deliverHeld, sweepStranded, strandedText, recordHeldQuarantineStatus } from './held-messages.mjs';
import { agentsByPane } from './inventory.mjs';
import { unsavedWork, filesTheAgentChanged } from '../../scripts/lib/team-close.mjs';
import { adapterFor } from './feed.mjs';
import { readPrefs, writePrefs, byProject, moveInOrder } from './prefs.mjs';
import { liveness, lastLine, screenOf, projectPaneLiveness } from './liveness.mjs';
import { requestDaemon, defaultDaemonSocket } from '../../scripts/termfleetctl.mjs';
import { pendingAsk, screenPermissionAsk, matchesAsk, questionResults } from './asks.mjs';
import { deskRoot, readDesk } from './desk.mjs';
import { ChoiceReceipts } from './choice-receipts.mjs';
import { visibleScreenOf, liveScreenOf } from './screen.mjs';
import { createStartupWatch } from './startup-watch.mjs';
import { readSessionStatus, subscribeSessionEventHeads, applyVendorStatus, stalledFor, conversationMtime } from './session-status.mjs';
import { readUsageLimits } from './usage-limits.mjs';
import { assertProviderLaunch, providerLaunchStatus, readClaudeOwnerGrant, setClaudeOwnerGrant } from '../../scripts/lib/provider-launch-policy.mjs';
import { commandsFor, probeCommands } from './commands.mjs';
import { visits } from './visits.mjs';
import { listFolders } from './list-folders.mjs';
import { findMedia } from './bot-questions.mjs';
import { withSleepingLives, sweepSleep, sleepPane, wakePane, workProcesses, treeRss, readSettings, writeSettings, listSleeping, isSleeping as sleepMarked, setKeepAwake, isKeepAwake, sleepVerdict } from './sleep.mjs';
import { filesIn, matchFiles } from './files.mjs';
import { resolveLocalImage, resolveLocalFile } from './local-image.mjs';
import { resolveView } from './question-view.mjs';
import { PASTE_ROOTS, readCopiedPictureFiles } from './clipboard-files.mjs';
import { projectCatalog, resolveProject, projectLaunchArgs, projectLaunchReady, projectLaunchCapabilityPath, PROJECT_PROVIDERS, legacyProjectChoice } from './projects.mjs';
import { spawnArgs } from './spawn.mjs';
import { applyEnglishTerms } from './english-terms.mjs';
import { transcribe, prepareTranscriber, recentTranscriptionTimings, MAX_AUDIO_BYTES } from './transcribe/index.mjs';
import { readWordFixes, addWordFix, removeWordFix, applyWordFixes, wordFixHint } from './word-fixes.mjs';
import { safeUrl, crossSiteWrite } from './guard.mjs';
import { readBody, firstFile, saveImage, saveFile } from './uploads.mjs';
import { handlePriority } from './priority.mjs';
import { Rooms } from './rooms.mjs';
import { createSendOnce } from './send-once.mjs';
import { contextFill } from './context-fill.mjs';
import { Routines, describeDays } from './routines.mjs';
import { profiles, rulesMessage } from './profiles.mjs';
import { Bots, runBrain, PROVIDERS as BOT_PROVIDERS, modelChoices } from './bots.mjs';
import { taskCardFacts, doneTodayRows } from './task-check.mjs';
import { runSide } from './side-reply.mjs';
import { knownFolders, startFolder, subfolders, makeFolder } from './bot-folders.mjs';
import { listSkills, approveSkill, rejectSkill, suggestSkill, checkSkill } from './skills.mjs';
import { BotBrowser, BROWSER_PORT } from './bot-browser.mjs';
import { sweepWindows, setTakeover, clearTakeover, handBackText, readWindows } from './bot-windows.mjs';
import { report as agentHealthReport } from '../../scripts/termfleet-agent-health.mjs';
import { checkBotEvents, helperState, retireTerminalPrompt, screenStillAsks, beginPromptObservation, isCurrentPromptObservation } from './bot-events.mjs';
import { promptObservation } from './prompt-lifecycle.mjs';
import { startWatchdog } from './watchdog.mjs';
import { invariantSweep } from './invariants.mjs';
import { recoverBotHelpers } from './helper-recovery.mjs';
import { Push } from './push.mjs';
import { usageAlerts } from './usage-alerts.mjs';
import { createProviderState } from './provider-state.mjs';
import { createDockIcon } from './dock-icon.mjs';
import { collectWaiting, createWaitingNotifier } from './waiting.mjs';
import { asksForFile, isRealRequest, askTitle, dismissAsk, itemsByAsk, statusFromItems } from '../../scripts/termfleet-asks.mjs';
import { botAsksFromItems } from './bot-request-panel.mjs';
import { createAsksSidecarWriter, defaultAsksDir } from './asks-sidecar.mjs';
import { itemsView, replyDetails, record as recordRequirement, loadLedger as loadRequirementLedger, dropDismissedAsk } from './requirements.mjs';
import { recordOwnerWords } from './owner-words.mjs';
import { tryNowItems } from './bot-testing.mjs';
import { readInstalledPromotion } from './release-installation.mjs';

// Host-selected file provenance, separate from the process-loaded runtime digest.
const installRoot = process.env.TERMFLEET_INSTALL_ROOT || path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'termfleet');
let installationRead = null;
function installedPromotion() {
  // Share concurrent reads, but never cache a completed observation across requests.
  if (!installationRead) installationRead = readInstalledPromotion({ installRoot }).finally(() => { installationRead = null; });
  return installationRead;
}
import { getStats as agentEventStats, observeEvents, queryEvents, logEvent, lastActivity, recordActionEvidence, queryActionEvidence, pendingActionDeliveries } from './events-db.mjs';
import { createAutomaticActionBarrier } from './automation-pause.mjs';
import { prepareAutomaticBotDelivery, createAutomaticBotDeliveryResolver, automaticBotDeliveryReceipt } from './automatic-bot-delivery.mjs';
import { createManualHelperReturnObserver } from './helper-manual-return.mjs';
import { createHelperCompletionObserver } from './helper-completion-observer.mjs';
import { createHelperCompletionPublisher } from './helper-completion-publication.mjs';
import { createCompletionObservation } from './completion-observation.mjs';
import { createDeliveryReconciler, createDeliveryObserver } from './delivery-reconciliation.mjs';
import { createTerminalHealth, healthPanes, recoverTerminal, HEALTH_INTERVAL_MS } from './terminal-health.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const automaticConfig = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config/termcontrol');
const automatic = createAutomaticActionBarrier({file:path.join(automaticConfig,'automatic-actions.paused'),
  operationsDir:path.join(automaticConfig,'automatic-operations'),
  settleDelivery:createAutomaticBotDeliveryResolver({botsDir:path.join(automaticConfig,'bots')})});
const automaticInterval = (action, ms, label) => automatic.schedule(action, {ms,label,
  onError:error=>console.error(`[automatic ${label}]`,error.message)});
const automaticTimeout = (action, ms, label) => automatic.schedule(action, {ms,label,once:true,
  set:setTimeout,clear:clearTimeout,onError:error=>console.error(`[automatic ${label}]`,error.message)});
const maintenanceAdmission = createMaintenanceAdmission();
const currentUser = (req) => authenticatedUser(req, { readOnly: maintenanceAdmission.snapshot().sealed });
let maintenanceDrain = null;
const actionEvidenceRuntime = { pid: process.pid, loaded_at: new Date().toISOString(), get automatic_actions(){return {...automatic.status(),maintenance:maintenanceDrain};},
  get maintenance_admission(){const automaticNow=automatic.status();return {...maintenanceAdmission.snapshot(),
    registered_callbacks_active:automaticNow.active.length, retained:automaticNow.retained.length, deliveries:automaticNow.deliveries.length, timers:automaticNow.timers,
    bot_replies:bots.running.size, bot_sides:[...bots.sides.values()].filter(side=>side.busy).length};},
  source_sha256: createHash('sha256').update(['owner-exclusive-launch.mjs', 'owner-launch-profile.mjs', 'owner-checked-report.mjs', 'owner-report-recovery.mjs', 'owner-report-diagnostics.mjs', 'plan-completion.mjs', '../../scripts/lib/plan-progress-recipe.mjs', '../../scripts/lib/private-process-boundary.mjs', '../../scripts/lib/private-check-gate.mjs', 'agent-input.mjs', 'owner-report-source.mjs', 'owner-report-intent.mjs', 'owner-report-dispatcher.mjs', '../../scripts/lib/owner-report-client.mjs', 'automatic-bot-delivery.mjs', 'invariants.mjs', '../../scripts/health-watcher.mjs', '../../scripts/link-check.mjs', '../../scripts/lib/health-watch.mjs', 'helper-stop.mjs', '../../scripts/lib/deployed-reply-producer.mjs', '../../scripts/lib/deployed-reply-evidence.mjs', '../../scripts/collect-deployed-reply.mjs', '../../scripts/lib/branch-disposition.mjs', '../../scripts/lib/team-close.mjs', '../../scripts/lib/parallel-worktree.mjs', '../../scripts/lib/helper-close-disposition.mjs', '../../scripts/lib/helper-history.mjs', '../../scripts/lib/owner-assignment.mjs', '../../scripts/lib/question-task-binding.mjs', '../../scripts/lib/owner-assignment-client.mjs', '../../scripts/termfleet-team.mjs', '../app/internal-message.mjs', 'server.mjs', 'reply-contract.mjs', '../app/reply-content.mjs', 'bot-checklist.mjs', 'folder-access.mjs', 'work-order.mjs', '../trial-control/legacy.mjs', '../trial-control/switch.mjs', '../../scripts/lib/reliability-gate.mjs', '../../scripts/lib/reliability-intake.mjs', '../../scripts/lib/fix-proof.mjs', 'maintenance-admission.mjs', 'auth.mjs', 'bot-artifacts.mjs', 'feed.mjs', 'progress-publication.mjs', 'bots.mjs', 'bot-testing.mjs', 'coordination-reports.mjs', 'coordination-report-recovery.mjs', 'release-installation.mjs', 'side-reply.mjs', 'events-db.mjs', 'action-evidence.mjs', 'compact-action-evidence.mjs', 'token-monitor.mjs', 'provider-context.mjs', 'readable-replies.mjs', 'requirements.mjs', 'helper-link.mjs', '../../scripts/lib/bot-caller.mjs', 'bot-events.mjs', 'helper-completions.mjs', 'helper-completion-observer.mjs', 'owner-follow-completion.mjs', 'helper-manual-return.mjs', 'interactive-questions.mjs', '../app/interactive-question-contract.mjs', 'question-context.mjs', '../app/internal-check-state.mjs', 'helper-continuation.mjs', 'helper-continuation-diagnostics.mjs', 'continuation-review-authority.mjs', 'continuation-review-observer.mjs', 'continuation-file-authority.mjs', 'continuation-file-runner.mjs', '../../scripts/lib/restricted-cli-profile.mjs', 'assignment-scope-intake.mjs', 'authenticated-scope-intake.mjs', 'bot-requirements-command.mjs', '../../scripts/lib/requirements-advisory.mjs', 'waiting.mjs', 'adapters/codex.mjs', 'send.mjs', 'delivery-reconciliation.mjs', 'bot-questions.mjs', 'send-once.mjs', 'orchestrate.mjs', '../../scripts/lib/agent-status-paths.mjs', 'held-messages.mjs', 'session-status.mjs', 'helper-recovery.mjs', 'idle-cleanup.mjs', 'automation-pause.mjs', 'rooms.mjs', 'routines.mjs', 'bot-batch.mjs', 'bot-close.mjs', 'bot-batch-snapshot.mjs'].map(name => fs.readFileSync(path.join(here, name), 'utf8')).join('\n')).digest('hex') };
const appDir = process.env.TC_APP_DIR || path.join(here, '..', 'app');
const choiceReceipts = new ChoiceReceipts(path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'choice-receipts.json'));
// The deployed provider form needs consented acceptance before this path opens.
const customAnswersVerified = process.env.TC_VERIFIED_CUSTOM_ANSWERS === '1';

/** Changes whenever the app file does, so a phone can tell it is out of date. */
function appVersion() {
  try {
    const { mtimeMs, size } = fs.statSync(path.join(appDir, 'index.html'));
    return `${Math.round(mtimeMs)}-${size}`;
  } catch {
    return 'unknown';
  }
}

const PORT = Number(process.env.TC_PORT || 7810);
const HOST = process.env.TC_HOST || '127.0.0.1';
const MAX_AGE = Number(process.env.TC_MAX_AGE_HOURS || 24) * 3600 * 1000;

const json = (res, code, body) => {
  if (res.req && maintenanceAdmission.refused(res.req)) { code=503; body=maintenanceRefusal(); }
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
};

function speechTimingHeader(res, timings = {}) {
  const stages = { upload: 'uploadMs', queue: 'queueMs', startup: 'workerStartupMs',
    warmup: 'warmupMs', decode: 'decodeMs', detect: 'detectMs', inference: 'inferenceMs', total: 'requestMs' };
  res.setHeader('Server-Timing', Object.entries(stages)
    .filter(([, key]) => Number.isFinite(timings[key]))
    .map(([name, key]) => `${name};dur=${Math.max(0, timings[key]).toFixed(1)}`).join(', '));
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

// Home-screen icon + manifest: the phone fetches these without the sign-in cookie.
const PUBLIC_APP_FILES = new Set(['/app/manifest.webmanifest', '/app/icon-192.png', '/app/icon-512.png', '/app/icon-maskable-512.png', '/app/apple-touch-icon.png', '/app/favicon-32.png']);

function serveStatic(res, name) {
  const file = path.join(appDir, name);
  if (!file.startsWith(appDir) || !fs.existsSync(file)) return json(res, 404, { error: 'not found' });
  const body = fs.readFileSync(file);
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
    // Phones hold on to a page for a long time. Without this you keep using
    // last week's app and every fix looks like it never shipped.
    'cache-control': 'no-store, must-revalidate',
    pragma: 'no-cache',
    expires: '0',
  });
  res.end(body);
}


/**
 * A pane record outlives its terminal: closed panes keep their status file, so
 * the phone would list terminals that no longer exist (and, since they are also
 * gone from the workspace, without their project emoji). The daemon is the
 * authority on what is actually running, so the list is filtered against it.
 * If the daemon cannot be reached we show everything rather than an empty
 * screen, and say so.
 */

/** Last resort for a terminal nothing else has news of: when its process began. */
function startedAt(pid) {
  try { return pid ? fs.statSync(`/proc/${pid}`).ctimeMs : 0; } catch { return 0; }
}

// Every request and timer asks for the terminal list (about 23 callers), and each build reads
// thousands of status files, transcripts and screens. Built separately for each, the bridge sat at
// 100% CPU and the phone stuck on "loading" (Noam 2026-10-24, twice). One build is shared for 1.5 s,
// and callers arriving during a build wait for it; { fresh: true } always reads now.
let panesShared = null, panesBuilding = null;
const PANES_SHARE_MS = 1500;
async function currentPanes({ fresh = false } = {}) {
  if (!fresh && panesShared && Date.now() - panesShared.at < PANES_SHARE_MS) return panesShared.value;
  if (!fresh && panesBuilding) return panesBuilding;
  const build = buildCurrentPanes().then((value) => { panesShared = { at: Date.now(), value }; return value; }).finally(() => { if (panesBuilding === build) panesBuilding = null; });
  if (!fresh) panesBuilding = build;
  return build;
}

async function currentBotClosePlan(bot) {
  const inventory = await currentPanes({ fresh: true });
  // The presentation inventory merges session IDs. Only an explicit, fresh raw
  // daemon list can prove absence without hiding duplicate or unknown entries.
  let absentFromDaemon = () => false;
  try {
    const result = await requestDaemon({ type: 'listSessions' }, defaultDaemonSocket());
    const sessions = result?.value?.sessions;
    if (result?.ok === true && Array.isArray(sessions) && sessions.every(s => s && typeof s.id === 'string')) {
      absentFromDaemon = paneId => !sessions.some(s => s.id === paneId);
    }
  } catch { /* Unknown daemon state cannot consume a closure receipt. */ }
  let enrolled = [];
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id), 'helpers.json'), 'utf8'));
    if (Array.isArray(saved)) enrolled = saved;
  } catch { /* Unknown enrollment cannot consume a closure receipt. */ }
  return botClosePlan({ bot, panes: inventory.panes, routines: routines.forPane(`bot:${bot.id}`), watches: bots.watches(bot.id),
    helperClosed: helper => {
      const matching = enrolled.filter(h => h?.paneId === helper.paneId);
      const panes = inventory.panes.filter(p => p.id === helper.paneId);
      return inventory.daemon === true && absentFromDaemon(helper.paneId) && panes.length <= 1 && !panes.some(p => p.alive !== false)
        && matching.length === 1 && JSON.stringify(matching[0]) === JSON.stringify(helper)
        && hasVerifiedHelperClosure(bots.folder(bot.id), helper);
    } });
}

async function buildCurrentPanes() {
  // Age is now the phone's own filter (today / 3 days / week / all), applied to
  // lastActiveAt, so the bridge sends every terminal that has a card on the map.
  const workspace = readWorkspace();
  const snapshot = { view: canvasSidebarView(workspace), inventoryVersion: inventoryVersion(workspace) };
  const panes = listPanes({ maxAgeMs: null, workspace });
  const { reachable, byId } = await liveness();
  if (!reachable) {
    return {
      panes: panes.map((p) => {
        const pane = applyVendorStatus({ ...p, ...readSessionStatus(p) });
        const ask = pendingAsk(pane);
        return projectPaneLiveness({ ...pane, attention: ask ? { kind: ask.kind, title: ask.title } : null }, { reachable, byId });
      }),
      daemon: false, ...snapshot,
    };
  }

  // Sleeping terminals (their programs ended to free memory) keep their card and row.
  withSleepingLives(byId);
  const livePanes = reconcileLivePanes(panes, byId, workspace);
  // S2.106: an agent terminal that has not begun has no status of its own; what it waits on is only on its screen.
  const startupScreens = new Map();
  await Promise.all(livePanes
    .filter((p) => ['codex', 'claude'].includes(p.provider) && byId.get(p.id)?.alive === true && byId.get(p.id)?.sleeping !== true && !(p.sessionId || readSessionStatus(p)?.sessionId))
    .map(async (p) => { try { const screen = await screenOf(p.id, 40); if (screen) startupScreens.set(p.id, screen); } catch { /* unreadable now */ } }));
  const withLife = livePanes
    .map((p) => {
      const life = byId.get(p.id);
      const pane = applyVendorStatus({ ...p, ...readSessionStatus(p) });
      const ask = startupScreens.has(p.id) ? pendingAsk(pane, { screen: startupScreens.get(p.id) }) : pendingAsk(pane);
      // Last time the terminal was used: the later of what its agent last
      // reported and the last time its own output grew. 0 when unknown.
      const lastActiveAt = Math.max(Number(p.updatedAt) || 0, conversationMtime(p), life.quietForMs != null ? Date.now() - life.quietForMs : 0) || startedAt(life.pid);
      // The same, counting output only when it kept moving: an idle agent's lone repaint is not use (R-7214).
      const lastWorkedAt = Math.max(Number(p.updatedAt) || 0, conversationMtime(p), life.busyQuietForMs != null ? Date.now() - life.busyQuietForMs : 0) || startedAt(life.pid);
      return projectPaneLiveness({
        ...pane,
        lastActiveAt,
        lastWorkedAt,
        // Record activity is an idle-age baseline, not proof of a crash or finished turn.
        // Fresh output, pending tools, working turns and approvals protect against cleanup.
        recordAt: conversationMtime(p) ? Math.max(Number(p.updatedAt) || 0, conversationMtime(p)) : 0,
        pid: life.pid ?? null,
        startedAt: startedAt(life.pid) || null,
        // "Working" with no output and no conversation change for a long time is
        // how a hung run looks; say so instead of showing a calm "working".
        stalledForMs: stalledFor(pane, life, lastActiveAt, Date.now(), conversationMtime(p)),
        // How full the agent's working memory is; predicts a squeeze or a handover.
        contextPercent: contextFill(pane)?.percent ?? null,
        producing: life.producing,
        quietForMs: life.quietForMs,
        // What the agent last said about itself, kept honest by what the
        // terminal is actually doing.
        live: pane.sessionAuthority ? pane.sessionViewV2.lifecycle : life.producing ? 'producing' : pane.turn === 'waiting' ? 'waiting' : 'quiet',
        // The fleet only needs enough information to lead the operator to the
        // right terminal. The full prompt and choices stay in /api/feed.
        attention: ask ? { kind: ask.kind, title: ask.title } : null,
        ...(life.sleeping ? { sleeping: true, sleptAt: life.sleptAt, live: 'sleeping', turn: 'idle', producing: false } : {}),
        keepAwake: isKeepAwake(p.id),
      }, { reachable, byId });
    });

  const named = profiles.all();
  return { panes: withLife.map((p) => (named[p.id] ? { ...p, profile: named[p.id] } : p)), daemon: true, ...snapshot };
}

const sleepingDir = path.join(os.homedir(), '.local', 'share', 'terminal-workspace', 'sleeping');
const isSleeping = (id) => fs.existsSync(path.join(sleepingDir, `${String(id).replace(/[^A-Za-z0-9._-]/g, '_')}.json`));

// Who started each open terminal, remembered (R-7214). Not for test bridges' own folders.
const startersFile = path.join(os.homedir(), '.local', 'share', 'terminal-workspace', 'cleanup-starters.json');
function readStarters() { if (process.env.TC_CONFIG_DIR) return {}; try { return JSON.parse(fs.readFileSync(startersFile, 'utf8')); } catch { return {}; } }
function writeStarters(map) {
  if (process.env.TC_CONFIG_DIR) return;
  try { fs.writeFileSync(`${startersFile}.tmp`, JSON.stringify(Object.fromEntries(map))); fs.renameSync(`${startersFile}.tmp`, startersFile); } catch { /* next look tries again */ }
}

// A Codex terminal whose conversation id was never recorded is matched to its conversation
// record by how it was started (R-7214), so the cleanup sees when it last really worked and
// which files it changed. Found records are kept; a miss is retried after half an hour.
const codexRecords = new Map();
function withCodexRecord(p, table) {
  if (p.provider !== 'codex' || p.sessionId || !p.pid || !p.cwd) return p;
  let hit = codexRecords.get(p.id);
  if (!hit || (!hit.found && Date.now() - hit.at > 30 * 60_000)) {
    const found = rolloutForStart({ cwd: p.cwd, startedAt: Number(p.startedAt) || startedAt(p.pid), token: promptToken(table.find((x) => x.pid === p.pid)?.cmd) });
    hit = { found, at: Date.now() };
    codexRecords.set(p.id, hit);
  }
  if (!hit.found) return p;
  let mtime = 0;
  try { mtime = fs.statSync(hit.found.file).mtimeMs; } catch { return p; }
  return { ...p, sessionId: hit.found.sessionId, recordAt: Math.max(Number(p.recordAt) || 0, mtime), lastActiveAt: Math.max(Number(p.lastActiveAt) || 0, mtime), lastWorkedAt: Math.max(Number(p.lastWorkedAt) || 0, mtime) };
}

/** What "Clean up idle terminals" offers, judged now; `starters` says who started each terminal. */
async function idleCleanupPlan({fresh=false}={}) {
  const { panes: onMap,daemon } = await currentPanes({fresh});
  if(!daemon)return {offer:[],keep:[],starters:new Map(),checkedAt:Date.now()};
  const table = processTable();
  // Every bot's full helpers list: the short one in its summary loses old start records (R-7214).
  const fullBots = bots.list().map((b) => {
    let helpers = b.helpers || [];
    let helpersVerified = false;
    try { helpers = JSON.parse(fs.readFileSync(path.join(bots.folder(b.id), 'helpers.json'), 'utf8')); helpersVerified = Array.isArray(helpers); } catch { /* display fallback never authorizes auto-close */ }
    return { ...b, helpers, helpersVerified };
  });
  const { starters: helperOf, followers } = helperRoles(fullBots);
  const cleanWorktrees = new Map();
  const finishedToken = (pane) => {
    try {
      if (pane.provider !== 'codex' || pane.turn !== 'idle' || pane.pendingTools || pane.producing || pane.attention) return null;
      const owners = fullBots.filter(b => b.helpersVerified && b.helpers.some(h => h.paneId === pane.id && !h.followed));
      if (owners.length !== 1) return null;
      const owner = owners[0], helper = owner.helpers.filter(h => h.paneId === pane.id && !h.followed).at(-1);
      const bot = bots.read(owner.id);
      const key = JSON.stringify([pane.id, String(helper.at || helper.startedAt || ''), 'codex', pane.sessionId]);
      const enrollment = bot?.helperEnrollments?.[key];
      if (!enrollment?.lastResult || bot.blocked || bot.inflight) return null;
      const receipt = Object.values(bot.helperEvents || {}).some(e => e.state === 'delivered' && e.identity?.kind === 'completion' && e.identity.botId === owner.id && e.identity.paneId === pane.id && e.identity.incarnation === String(helper.at) && e.identity.sessionId === pane.sessionId && e.identity.turnId === enrollment.lastResult.turnId);
      if (!receipt) return null;
      // Read failures must not silently project as an empty list of work or questions.
      const readRows = file => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
      readRows(path.join(bots.reqDir(), 'ledger.jsonl'));
      const items = [...loadRequirementLedger({ dir: bots.reqDir() }).items.values()];
      const chat = readRows(path.join(bots.folder(owner.id), 'chat.jsonl'));
      const questionsClear = !projectInteractiveQuestions(chat).some(q => q.status === 'pending') && !chat.some(m => m.role === 'terminal-ask' && m.pane === pane.id && !m.settled);
      return finishedHelperToken({ pane, ownerId: owner.id, helper, enrollment, lifecycle: completionLifecycle(pane, enrollment), items, questionsClear, worktreeClean: () => {
        if (!cleanWorktrees.has(pane.cwd)) cleanWorktrees.set(pane.cwd, cleanHelperWorktree(pane.cwd));
        return cleanWorktrees.get(pane.cwd);
      }, resultDelivered: receipt });
    } catch { return null; }
  };
  const workspace = readWorkspace();
  const parents = parentsByPane(workspace);
  // Terminals still running with no card on the map: invisible to Noam, so listed too.
  const owned = new Set();
  for (const tab of workspace?.tabs || []) for (const t of tab.terminals || []) if (t?.id) owned.add(t.id);
  const { byId } = await liveness();
  const cardless = owned.size ? cardlessSessions({ liveById: byId, ownedIds: owned, agents: agentsByPane(), isSleeping,
    lastUsed: (p) => conversationMtime(p), commandOf: (pid) => table.find((x) => x.pid === pid)?.cmd || '' }) : [];
  const panes = [...onMap, ...cardless.map((p) => ({ ...p, startedAt: startedAt(p.pid) || null }))].map((p) => withCodexRecord(p, table));
  const found = new Map();
  for (const p of panes) {
    const bot = helperOf.get(p.id);
    if (bot) found.set(p.id, { name: bot.name, botId: bot.id });
    else if (parents.get(p.id)) found.set(p.id, { name: 'an agent', paneId: parents.get(p.id) });
    else if (p.startedBy) found.set(p.id, { name: p.startedBy });
    else if (startedByCommand(byId.get(p.id)?.command) || startedByCommand(table.find((x) => x.pid === p.pid)?.cmd)) found.set(p.id, { name: 'an agent' });
  }
  const starters = rememberStarters(readStarters(), found, new Set(panes.map((p) => p.id)));
  writeStarters(starters);
  const screens=new Map();
  for(const p of panes){
    if(!['codex','claude','opencode'].includes(p.provider))continue;
    p.pendingTools=readSessionStatus(p).pendingTools;
    let screen=null;try{screen=await screenOf(p.id);}catch{}
    screens.set(p.id,cleanupScreenState(p,screen));
  }
  const plan = cleanupPlan({
    panes, isSleeping,screenState:p=>screens.get(p.id)??null, finishedToken,
    startedBy: (p) => starters.get(p.id)?.name || null,
    startedByBot: (p) => Boolean(starters.get(p.id)?.botId),
    processes: (p) => descendantsOf(p.pid, table),
    followedByBot: (p) => followers.get(p.id)?.name || null,
    // Only work the terminal itself made: an agent's own record, or for a plain shell the
    // files changed while it was in use. Others' edits in a shared folder never count.
    unsaved: (p) => unsavedWork(p.cwd, Number(p.startedAt) || 0, undefined, filesTheAgentChanged(p), (Number(p.lastActiveAt) || Date.now()) + 60_000),
  });
  return { ...plan, starters };
}

// Noam 2026-10-22 (Q1): terminals an agent or bot started close by themselves once finished and
// safe; (Q3) each close is a quiet line in the starter's activity log, never a notification.
// Only the real service sweeps: test bridges (their own config folder) never close anything.
async function sweepFinishedHelpers() {
  if(automatic.paused)return {closed:0,paused:true};
  const plan = await idleCleanupPlan();
  try {
    const openIds = new Set([...plan.offer.map((p) => p.id), ...plan.keep.map((p) => p.id)]);
    pruneStaleSidecars({ dir: path.join(os.homedir(), '.local', 'share', 'terminal-workspace', 'agent-status'), openIds });
  } catch { /* best-effort sidecar pruning */ }
  return autoCloseFinished({ plan, requestClose:automatic.guard(requestClose,(id)=>({label:'close-finished-helper',reference:{pane_id:String(id)}})), canClose:async(item)=>{
    const fresh=await idleCleanupPlan({fresh:true});
    return fresh.offer.find(p=>p.id===item.id&&p.startedBy===item.startedBy&&p.provider===item.provider&&p.sessionId===item.sessionId&&p.pid===item.pid)?.completionToken || null;
  }, log: (text, item, ok) => {
    if (!ok) return;
    const who = plan.starters.get(item.id) || {};
    const entry = { at: Date.now(), actor: 'termfleet', kind: 'terminal', text, auto: true, paneId: item.id };
    try {
      if (who.botId) appendAction(path.join(bots.folder(who.botId), 'actions.jsonl'), entry);
      else appendAction(paneLogFile(who.paneId || item.id), entry);
    } catch (error) { console.error('[auto-cleanup]', error.message); }
    console.log('[auto-cleanup]', text);
  } });
}
if (!process.env.TC_CONFIG_DIR && !process.env.TC_NO_AUTO_CLEANUP) {
  let sweeping = false;
  automaticInterval(() => {
    if (sweeping) return;
    sweeping = true;
    return sweepFinishedHelpers().catch((error) => console.error('[auto-cleanup]', error.message)).finally(() => { sweeping = false; });
  }, 60_000, 'helper-cleanup');   // every minute, so a bot's finished terminal closes soon after its 5 idle minutes
}

// Sleep for idle agents (Noam 2026-10-22: 'שהם לא יגנבו הרבה זיכרון במצב idle'). Every minute,
// an agent terminal idle past the setting (20 minutes by default) that is not working, not
// waiting for Noam, not in front of him and runs nothing of its own goes to sleep; a quiet line
// in its activity log says so. Test bridges (their own config folder) never sleep anything.
const daemonAsk = (request) => requestDaemon(request, defaultDaemonSocket());
function lastVisitAt(id) {
  try { const all = JSON.parse(fs.readFileSync(visits.file, 'utf8')); return Math.max(0, ...Object.values(all).map((v) => Number(v?.[id]) || 0)); } catch { return 0; }
}
export async function sweepIdleAgents() {
  if(automatic.paused)return {slept:[],freedBytes:0,paused:true};
  const { panes, daemon } = await currentPanes();
  if (!daemon) return { slept: [], freedBytes: 0 };
  const table = processTable();
  return sweepSleep({
    panes, visitedAt: lastVisitAt,
    processes: (p) => workProcesses(p.pid, table),
    sleep: automatic.guard((p) => sleepPane(p, { ask: automatic.guard(daemonAsk, { label: 'sleep-idle-agent-daemon-request', reference: { pane_id: p.id } }), rssOf: (x) => treeRss(x.pid, table) }), (p) => ({ label: 'sleep-idle-agent', reference: { pane_id: p.id } })),
    log: (pane, r) => {
      const mb = Math.round((r.freedBytes || 0) / 1048576);
      try { appendAction(paneLogFile(pane.id), { at: Date.now(), actor: 'termfleet', kind: 'terminal', text: `Went to sleep while idle; freed about ${mb} MB. It wakes when opened or sent a message.`, auto: true, paneId: pane.id }); } catch { /* the sleep itself succeeded */ }
      console.log('[sleep]', pane.id, `${mb} MB`);
    },
  });
}
if (!process.env.TC_CONFIG_DIR && !process.env.TC_NO_AUTO_SLEEP) {
  let sleeping = false;
  automaticInterval(() => {
    if (sleeping) return;
    sleeping = true;
    return sweepIdleAgents().catch((error) => console.error('[sleep]', error.message)).finally(() => { sleeping = false; });
  }, 60_000, 'idle-sleep');
}

const sendOnce = createSendOnce({dir:path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'send-receipts')});

// Bots (TF-096): managers that run outside the terminals and direct terminal agents.
const push = new Push();
const botBrowser = new BotBrowser();
// Codex bots cannot open the browser from inside their safety box; they ask us.
automaticInterval(() => botBrowser.serveRequests(), 1000, 'browser-requests');
// A bot's window closes when its task ends; this catches tasks that ended by a crash.
automaticInterval(() => sweepWindows({ port: BROWSER_PORT }), 15000, 'browser-cleanup');
// The daily agent counts are read from big conversation records, so they are updated
// in a separate low-priority process: a few minutes the first time, seconds after.
let healthRun = null;
function refreshAgentHealth() {
  if (automatic.paused || healthRun || process.env.TC_NO_AGENT_HEALTH) return;
  healthRun = spawn('nice', ['-n', '15', process.execPath, fileURLToPath(new URL('../../scripts/termfleet-agent-health.mjs', import.meta.url))], { stdio: 'ignore' });
  const child = healthRun;
  return new Promise(resolve=>{
    child.once('exit',()=>{healthRun=null;resolve({ok:true});});
    child.once('error',()=>{healthRun=null;resolve({ok:false,notSent:true,error:'Health subprocess did not start.'});});
  });
}
automaticTimeout(refreshAgentHealth, 90_000, 'agent-health-start');
automaticInterval(refreshAgentHealth, 60 * 60_000, 'agent-health');
// S2.3: one note at 80% and one at 85% per usage window (D86, D70).
{
  const providerState = createProviderState();
  automaticInterval(() => {
    let biggestUser = null;
    try { biggestUser = getTokenSummary().byBot.filter((b) => b.botName && b.botName !== 'unknown').sort((x, y) => (y.inputTokens + y.outputTokens) - (x.inputTokens + x.outputTokens))[0]?.botName || null; } catch { /* the note goes without a name */ }
    const { notes, state } = usageAlerts(readUsageLimits(), providerState.alerts(), { biggestUser });
    if (!notes.length) return;
    providerState.setAlerts(state);
    for (const note of notes) push.notify(note).catch((error) => console.error('[usage alert]', error.message));
  }, 5 * 60_000, 'usage-alerts');
}
// Keep the established receipt authority shared with the ordinary agent CLIs.
// Private tests inject a separate authority without changing runtime routing.
const botCallerOptions = {};
const bots = new Bots({ panesNow: async () => (await currentPanes()).panes, callerIssuer: input => issueBotCaller(input, botCallerOptions), actionEvidence: { recordActionEvidence, queryActionEvidence },
  stopOwnedHelpers: snapshot => interruptOwnedHelpers(snapshot, {
    readFacts: async () => {
      const inventory = await currentPanes({ fresh: true });
      if (inventory.daemon !== true) throw Error('Terminal inventory unavailable');
      const bot = bots.read(snapshot.botId);
      const helpersAt = id => { try { const rows = JSON.parse(fs.readFileSync(path.join(bots.folder(id), 'helpers.json'), 'utf8')); if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || !row.paneId)) throw Error('Helper inventory unavailable'); return rows; } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
      const ids = fs.readdirSync(bots.dir).filter(id => /^[a-f0-9]{12}$/.test(id));
      return { bot, ownerMessageId: bots.strictTaskChat(snapshot.botId).findLast(row => row.role === 'operator')?.id || null,
        helpers: helpersAt(snapshot.botId), items: [...loadStrictRequirementsLedger(bots.reqDir()).items.values()],
        panes: inventory.panes, otherHelpers: ids.filter(id => id !== snapshot.botId).flatMap(helpersAt) };
    },
    interrupt: request => requestDaemon(request, defaultDaemonSocket()),
    record: (scope, outcomes) => {
      const bot = bots.read(scope.botId);
      if (bot?.generationId !== scope.generationId || bot.coordinationReportStopId !== scope.stopId) return;
      const requested = outcomes.filter(row => row.state === 'interrupt-requested').length;
      const unverified = outcomes.filter(row => row.state !== 'interrupt-requested').length;
      if (outcomes.length) bots.append(scope.botId, { role: 'note', text: `${requested} helper interruption${requested === 1 ? '' : 's'} requested; stopping is not yet confirmed.${unverified ? ` ${unverified} helper interruption${unverified === 1 ? '' : 's'} could not be verified.` : ''}`,
        helperStop: { version: 1, stopId: scope.stopId, outcomes } });
    },
  }),
  onScopeIntake: createAuthenticatedScopeIntake({ getBots: () => bots, readWorkspace }),
  continuationReviewObservation: (...args) => observeContinuationReview(...args),
  side: runSide, notify: (note) => { push.notify(note).catch((error) => console.error('[push]', error.message)); } });

// Dormant until the explicitly authorized, durable one-shot preparation call.
// This uses a fresh private host; it never changes the normal bot launcher.
const siteConsentRuntime = { pid: process.pid, loadedAt: new Date().toISOString(),
  sourceSha256: createHash('sha256').update(['server.mjs','site-consent-host.mjs','site-consent-http.mjs','site-consent-launch.mjs','../app/site-consent.js']
    .map(name=>fs.readFileSync(path.join(here,name))).join('\n')).digest('hex') };
let siteConsentHost = null, siteConsentHttp = null;
const siteConsentProxy = {
  cards: req => siteConsentHost?.cards(req) || {status:200,body:{ok:true,cards:[]}},
  answer: (req,body) => siteConsentHost?.answer(req,body) || {status:409,body:{ok:false,code:'no-pending-request'}},
  status: () => ({...(siteConsentHost?.status() || {phase:'idle',started:false,pending:false,nativeAccessGranted:false}),runtime:siteConsentRuntime}),
};
const prepareSiteConsent = createSiteConsentLaunch({
  // The old *setup* receipt is retained unchanged. LIVE-SETUP-FAILURE.json
  // proves its exact old host sent no turn. This is the one actual turn budget.
  marker:path.join(automaticConfig,'site-consent','b8db5750e8c9-turn-attempt.json'),
  lookup:ref=>findOwnerWords(ref), busy:()=>{
    if(stopping || draining || !bots.read(CONSENT_BOT) || bots.running.has(CONSENT_BOT))return true;
    // Recovery is pinned to the original proven pre-turn setup receipt, never
    // inferred from a new process having empty state. Do not reset either file.
    try {return createHash('sha256').update(fs.readFileSync(path.join(automaticConfig,'site-consent','b8db5750e8c9-attempt.json'))).digest('hex')
      !=='5f31561deeec37a0eefef479e16df7d9ba6c83f2f95d0f695fb4648797bbd8e7';}catch{return true;}
  },
  start:async beforeTurn=>{
    const owner=ownerUser();
    if(!owner?.id)throw Error('Owner account required.');
    const codexPath=process.env.TC_CODEX_BIN || 'codex';
    const {serverNames,serverTransports}=await discoverSiteConsentServers({codexPath,includeTransports:true});
    const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'termfleet-site-consent-'));
    siteConsentHost=new SiteConsentHost({ownerId:owner.id,botId:CONSENT_BOT,origin:'https://control.in-theflow.com',
      authenticate:currentUser,cwd,codexPath,serverNames,serverTransports,beforeTurn,
      onCard:()=>bots.append(CONSENT_BOT,{role:'bot',text:'The site-request host approval button is waiting at https://control.in-theflow.com/browser-consent . It grants no native browser or page access.'})});
    await siteConsentHost.start();
  },
});
// A finished agent wakes its bot unless a real maintenance pause is on (not an old uncertain delivery, which is never replayed).
bots.automaticOpen = () => automatic.maintenancePaused === false;
// A bot that finished and checked requests says so with [done: R-..] in its reply; only its own open items are closed (R-21650).
bots.requestsClosed = (botId, ids) => {
  const items = loadRequirementLedger({ dir: bots.reqDir() }).items;
  const own = ids.filter((id) => { const it = items.get(id); return it && it.source === `bot:${botId}` && !['done', 'answered', 'context', 'dropped'].includes(it.status); });
  if (!own.length) return;
  recordRequirement(own.map((id) => ({ e: 'status', id, status: 'answered', note: 'The bot finished and checked it and said so in its reply', by: 'bot' })), { dir: bots.reqDir() });
};
bots.sortApplied = (botId, kept, all) => {
  const cleared = all.filter((id) => !kept.includes(id));
  if (!cleared.length) return;
  const msgId = `tap-${Date.now().toString(36)}-sort`;
  recordOwnerWords({ id: msgId, at: Date.now(), botId: 'app', bot: 'TermControl', text: `[Noam tapped "Let an agent sort the old ones": cleared ${cleared.join(', ')}; kept ${kept.join(', ') || 'none'}]` });
  recordRequirement(clearEvents(cleared, { ownerMsg: msgId }));
};
const strictReviewRows = file => {
  if (fs.statSync(file).size > 32 * 1024 * 1024) throw Error('Review source exceeds bounded read.');
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
};
const observeContinuationReview = createContinuationReviewObserver({ automatic, bots, currentPanes,
  readHelpers: id => JSON.parse(fs.readFileSync(path.join(bots.folder(id), 'helpers.json'), 'utf8')),
  readChat: id => strictReviewRows(path.join(bots.folder(id), 'chat.jsonl')),
  loadItems: () => {
    strictReviewRows(path.join(bots.reqDir(), 'ledger.jsonl'));
    return [...loadRequirementLedger({ dir: bots.reqDir() }).items.values()];
  },
  readLifecycle: completionLifecycle,
  readQuestion: async pane => {
    const screen = visibleScreenOf(pane.id) ?? await screenOf(pane.id);
    return pendingAsk(pane, { screen }) || screenPermissionAsk(pane, screen);
  },
});
const findContinuationScope = createAuthenticatedScopeLookup({ getBots: () => bots, readWorkspace });
const fileContinuations = createFileContinuationRunner({ bots, run: runBrain, providerGate: assertProviderLaunch,
  findGrant: (id, _event, owner) => findContinuationScope({ botId: id, ownerRef: owner.id, generationId: bots.read(id)?.generationId }),
  observe: async (id, event) => {
    const observed = await observeContinuationReview(id, event);
    if (!observed) return null;
    const grant = findContinuationScope({ botId: id, ownerRef: observed.ownerMessageId, generationId: observed.botGeneration });
    if (!grant) return null;
    try {
      const project = resolveProject(readWorkspace(), grant.project.id);
      return { ...observed, cancelled: event.state === 'cancelled',
        project: { id: project.id, checkout: project.cwd, realpath: fs.realpathSync(project.cwd) } };
    } catch { return null; }
  },
});
// Bind original methods to preserve bot state; only automatic wake is guarded.
// D102: the follow-up after a finished helper is allowed only on recorded evidence (replaces the always-unknown default of D98).
bots.completionObservation = createCompletionObservation({ bots, automatic });
const automaticBots = new Proxy(bots,{get(target,key){const value=Reflect.get(target,key,target);return typeof value!=='function'?value:key==='wake'?automatic.guard(value.bind(target),(id)=>({label:'bot-wake',reference:{bot_id:String(id)}})):value.bind(target);}});

/** Bots join group chats like terminal agents do: as members with a chat to read. */
function botMembers() {
  return bots.list().map((b) => ({ id: `bot:${b.id}`, provider: 'bot', project: b.name, title: b.name, name: b.name, job: b.job, turn: b.state === 'working' ? 'working' : 'idle', producing: false, live: b.state === 'working' ? 'working' : 'quiet' }));
}
async function roomPanes() { return [...(await currentPanes()).panes, ...botMembers()]; }
// A turn cut off by a restart is picked up again.
automaticTimeout(() => bots.resumeInterrupted(), 3000, 'bot-resume');
// TF-096 part 7: events wake bots (helper finished, approval expired, new code).
const helperSeen = new Map();
let helperRecoveryRunning = false;
const reconcileDeliveries = createDeliveryReconciler({ pending: pendingActionDeliveries, record: recordActionEvidence,
  recordForPane: pane => ({ file: adapterFor(pane)?.transcriptPath(pane), provider: pane.provider, sessionId: pane.sessionId }) });
// Receipt evidence remains observable during a maintenance pause. This cadence
// cannot execute bot events and is cancelled/tracked by the ordinary drain.
const observeDeliveryReceipts = createDeliveryObserver({ automatic, currentPanes, reconcile: reconcileDeliveries });
const deliveryObservationTimer = setInterval(() => {
  observeDeliveryReceipts().catch(() => console.error('[action evidence] late receipt reconciliation unavailable'));
}, 30_000);
deliveryObservationTimer.unref?.();
automatic.registerTimer(() => clearInterval(deliveryObservationTimer));
const observeHelperCompletions = createHelperCompletionObserver({ automatic, bots, currentPanes, workspacePath:PATHS.workspace,
  readHelpers: id => JSON.parse(fs.readFileSync(path.join(bots.folder(id), 'helpers.json'), 'utf8')),
  readLifecycle: completionLifecycle });
const publishHelperCompletions = createHelperCompletionPublisher({ automatic, bots });
const recoverOwnerReports=createOwnerReportRecoveryObserver({automatic,bots,maintenanceAdmission,
  withStore:withOwnerReportPlanStore,report:createOwnerReportReceiver});
// S2.106 (Noam 12 Nov 2026, R-27298): every agent terminal that has not begun is watched, whoever started it.
// A startup question the rules allow is answered; one that is still not begun after two minutes is written down.
const startupWatchLog = path.join(automaticConfig, 'startup-watch.jsonl');
const watchStartups = createStartupWatch({ currentPanes,
  readScreen: (pane) => screenOf(pane.id, 40),
  answer: (pane, menu, key) => answerScreenChoice(pane, menu, key),
  record: (entry) => {
    try { fs.appendFileSync(startupWatchLog, `${JSON.stringify(entry)}\n`, { mode: 0o600 }); } catch { /* the watch still acts */ }
    console.log('[startup-watch]', entry.action, entry.pane, entry.reason || entry.note || '');
  } });
automaticInterval(() => watchStartups(), 10_000, 'startup-watch');
const observeManualHelperReturns = createManualHelperReturnObserver({ automatic, bots, currentPanes,
  readLifecycle: completionLifecycle,
  readQuestion: async pane => {
    const screen = visibleScreenOf(pane.id) ?? await screenOf(pane.id);
    return pendingAsk(pane, { screen }) || screenPermissionAsk(pane, screen) || null;
  } });
const helperCompletionObservationTimer = setInterval(() => {
  observeHelperCompletions()
    .catch(() => console.error('[helper completion] observation unavailable'))
    .then(() => publishHelperCompletions())
    .catch(() => console.error('[helper completion] publication unavailable'))
    .then(() => recoverOwnerReports())
    .catch(() => console.error('[helper completion] checked report recovery unavailable'))
    .then(() => observeManualHelperReturns())
    .catch(() => console.error('[helper completion] manual return observation unavailable'));
}, 30_000);
helperCompletionObservationTimer.unref?.();
automatic.registerTimer(() => clearInterval(helperCompletionObservationTimer));
// S2.70: not behind the paused gate on purpose. A pause that lasts is announced, once, in plain words.
let pauseAlarmState = {};
const pauseAlarmTimer = setInterval(() => {
  try {
    const alarm = pauseAlarmStep(automatic.status(), Date.now(), pauseAlarmState);
    pauseAlarmState = alarm.state;
    if (alarm.notify) push.notify(alarm.notify).catch((error) => console.error('[pause alarm]', error.message));
  } catch (error) { console.error('[pause alarm]', error.message); }
}, 60_000);
pauseAlarmTimer.unref?.();
// S2.78: every 3 hours, gather the real-chat scorecard and every audit into what-i-found.json; one push only for a new kind of finding.
async function catchAllSweep() {
  try {
    const cfg = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
    const { found, fresh } = await runSweep({ repo: new URL('../../', import.meta.url).pathname, cfgDir: cfg, file: path.join(cfg, 'what-i-found.json') });
    if (fresh.length && !found.clear && process.env.TC_NO_TERMINAL_HEALTH !== '1') push.notify({ title: 'TermFleet found something', body: found.lines.join(' ').slice(0, 200), url: '/' }).catch((error) => console.error('[catch-all]', error.message));
  } catch (error) { console.error('[catch-all]', error.message); }
}
if (process.env.TC_NO_TERMINAL_HEALTH !== '1') {
  setTimeout(catchAllSweep, 3 * 60_000).unref?.();
  setInterval(catchAllSweep, 3 * 3_600_000).unref?.();
}
async function botEvents() {
  if(automatic.paused)return;
  if (!bots.list().length) return;
  const current = await currentPanes();
  if(automatic.paused)return;
  if (current.daemon && !process.env.TC_CONFIG_DIR && process.env.TC_NO_TERMINAL_HEALTH !== '1' && !helperRecoveryRunning) {
    helperRecoveryRunning = true;
    try {
      await recoverBotHelpers({
        bots:automaticBots, panes: current.panes, items: itemsView().items,
        readAsk: async (pane) => pendingAsk(pane),
        readScreen: async (pane) => visibleScreenOf(pane.id) ?? await screenOf(pane.id),
        recheck: async (pane, work) => {
          const fresh = await currentPanes({ fresh: true });
          const live = fresh.panes.find((p) => p.id === pane.id);
          if (automatic.paused || !fresh.daemon || !live?.alive || live.sleeping || live.attention || live.pendingTools===true || live.producing || live.turn!=='idle' || live.sessionId !== pane.sessionId || live.provider !== pane.provider || pendingAsk(live) || stateOf(live)!=='idle') return false;
          const latest = itemsView().items;
          return work.every((item) => latest.some((it) => it.id === item.id && it.status === item.status && it.assigned?.at(-1)?.pane === pane.id && it.assigned.at(-1).at === item.assigned.at(-1).at));
        },
        // Busy Codex messages ordinarily wait until its turn ends. A stuck turn
        // never ends, so this guarded continuation uses the normal agent queue.
        nudge: automatic.guard((pane, text, bot) => sendToPane(pane, `[Automatic recovery from your owning bot ${bot.name}; not a new request from Noam]\n${text}`), (pane, text, bot) => ({ label: 'helper-recovery-nudge', reference: { pane_id: pane.id, bot_id: bot.id } })),
        log: (line) => console.error(line),
      });
    } finally { helperRecoveryRunning = false; }
  }
  await checkBotEvents({
    bots:automaticBots, panes: current.panes, available: current.daemon, seen: helperSeen,
    readAnswerReceipt: (paneId, askId) => choiceReceipts.get(paneId, askId),
    recoveryHandled: (botId, pane) => (bots.messages(botId) || []).some((m) => m.role === 'helper-recovery' && m.pane === pane.id && m.sessionId === pane.sessionId),
    readAsk: async (pane) => { const screen = visibleScreenOf(pane.id) ?? await screenOf(pane.id); return pendingAsk(pane, { screen }) || screenPermissionAsk(pane, screen); },
    readScreen: async (pane) => visibleScreenOf(pane.id) ?? await screenOf(pane.id),
  });
  // S2.76: list terminals nobody is on record as having asked for (never closes any).
  { const cfg = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
    writeUnaskedAudit({ panes: current.panes, file: path.join(cfg, 'unasked-terminals.json'), botsDir: path.join(cfg, 'bots'),
      requestsDir: path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'terminal-workspace', 'child-requests') }); }
  // Explicitly enabled file-only lane. It requires original host scope and
  // complete fresh blocker coverage; the advisory observer retains unknowns.
  // No unknown is promoted to clear to enable this path.
  if (process.env.TC_ENABLE_FILE_CONTINUATION === '1') {
    for (const summary of bots.list()) {
      if (automatic.paused || automatic.draining) break;
      const bot = bots.read(summary.id);
      const candidate = Object.entries(bot?.helperEvents || {}).find(([, event]) =>
        event.state === 'delivered' && event.continuation && !event.fileContinuation);
      if (candidate) {
        const result = await fileContinuations.execute(summary.id, candidate[0]);
        // Only newer input saved by send during this exact restricted turn may
        // resume here. Existing/automatic queues are never admitted by this path.
        if (canResumeFileContinuationOwner({ bots, id: summary.id, result,
          paused: automatic.paused, draining: automatic.draining,
          readChat: id => strictReviewRows(path.join(bots.folder(id), 'chat.jsonl')) })) {
          await bots.drain(summary.id);
        }
      }
    }
  }
  // Separate, explicitly enabled advisory lane. It never queues an ordinary
  // parent turn or authorizes helper input, approval settlement, or closure.
  if (process.env.TC_ENABLE_CONTINUATION_REVIEW === '1') {
    for (const summary of bots.list()) {
      if (automatic.paused) break;
      const bot = bots.read(summary.id);
      const candidate = Object.entries(bot?.helperEvents || {}).find(([, event]) =>
        event.state === 'delivered' && event.continuation && !event.review);
      if (candidate) await bots.reviewHelperContinuation(summary.id, candidate[0]);
    }
  }
  // Open requests with nothing running get one nudge after 15 quiet minutes (stall-wake.mjs).
  if (!process.env.TC_CONFIG_DIR && process.env.TC_NO_WATCHDOG !== '1') automatic.run(()=>checkStalledBots({ bots:automaticBots, panes: current.panes }),{label:'stalled-bot-check'});
}
automaticInterval(() => botEvents(), 30_000, 'bot-events');
// S2.18: the system tells Noam when it breaks. A plain timer on purpose: it must keep running while automatic actions are paused.
const invariantState = {};
const invariantTimer = setInterval(async () => {
  try { invariantSweep({ bots, panes: (await currentPanes()).panes, automatic, now: Date.now(), state: invariantState, notify: (note) => bots.notify?.(note) }); }
  catch (error) { console.error('[invariants]', error.message); }
}, 60_000);
invariantTimer.unref?.();
// Messages held for a Codex agent that was mid-turn go in together once that turn ends (held-messages.mjs).
automaticInterval(() => { if(automatic.paused)return;return currentPanes().then(async ({ panes, daemon }) => {
  if(automatic.paused)return;
  await deliverHeld({ panes, send: sendToPane,
    account:(reference,action)=>automatic.delivery(reference,action,{receipt:result=>result?.received ? 'held:'+reference.source_id : null}),
    resolveTarget: async(id)=>(await fleetPanes()).find(p=>p.id===id), log: (m) => console.error('[held]', m), notify:(s)=>{
    const text=strandedText(s);console.error('[held]',text);
    if(!bots.read(s.sender))return;
    bots.append(s.sender,{role:'stuck',pane:s.pane,text});automatic.run(()=>bots.wake(s.sender,text),{label:'held-message-wake',reference:{bot_id:s.sender,pane_id:s.pane}});
  } });
  // Messages whose terminal is gone or stuck are never left behind silently: the sender is told in words.
  if (daemon && !automatic.paused) sweepStranded({ panes, status:(event)=>recordHeldQuarantineStatus(event,recordActionEvidence), notify: (s) => {
    const text = strandedText(s);
    console.error('[held]', text);
    if (!bots.read(s.sender)) return;
    bots.append(s.sender, { role: 'stuck', pane: s.pane, text });
    automatic.run(()=>bots.wake(s.sender, text),{label:'stranded-message-wake',reference:{bot_id:s.sender,pane_id:s.pane}});
  } });
}); }, 15_000, 'held-delivery');
// Work that went quiet (a silent "working" terminal, a handed-over request nobody finished) is
// found every 15 minutes and kept in the event log. Test copies (TC_CONFIG_DIR) stay quiet.
if (!process.env.TC_CONFIG_DIR && process.env.TC_NO_WATCHDOG !== '1') { const watchdog=startWatchdog({ bots, panes: async () => {
  const current = await currentPanes();
  return !automatic.paused && current.daemon ? current.panes : [];
}, record: (finding, owners) => logEvent(finding.pane || 'watchdog', owners[0] || null, 'termcontrol', `watchdog-${finding.kind}`, finding) });automatic.registerTimer(()=>watchdog.stop()); }
// A message that waited for a plan to reset is answered once one does.
automaticInterval(() => bots.retryDue(), 60_000, 'bot-retry');

/**
 * TF-096 part 2: the operator's requests in one conversation, in his words, with
 * done / partial / open. Read from the conversation record (the last 8 MB).
 */
/**
 * TF-102: Noam's items (R-n) for one conversation, for the phone and the desktop panel:
 * his exact words, their status (locked = he confirmed it works), and what is still open.
 */
function requirementsFor(source, { project = null } = {}) {
  if (!source) return null;
  try {
    const list = itemsView({ source, project, includeClosed: true }).items.slice(0, 60);
    return list.length ? list.map((it) => ({ id: it.id, askN: it.askN, words: String(it.words).slice(0, 400), status: it.locked ? 'locked' : it.status, topics: it.topics, visual: Boolean(it.visual), open: it.open, note: String(it.note || '').slice(0, 200) })) : null;
  } catch { return null; }
}
const partsLine = (items) => {
  const doneish = items.filter((it) => ['done', 'ready', 'locked', 'answered', 'context', 'dropped'].includes(it.status)).length;
  const open = items.filter((it) => !['done', 'ready', 'locked', 'answered', 'context', 'dropped'].includes(it.status)).map((it) => it.id);
  return `Parts ${doneish} of ${items.length} done${open.length ? `, open ${open.join(' ')}` : ''}`;
};

function asksForTranscript(file, source = file) {
  // Only chat logs (.jsonl). An OpenCode pane's record is OpenCode's whole database
  // (GBs of binary); reading it every 4 s froze the bridge, so the phone app sat on
  // its splash screen (Noam 2026-10-20 "termcontrol לא עולה לי בסלולרי").
  if (!file || !String(file).endsWith('.jsonl')) return null;
  try {
    // Removed by Noam (dismissAsk) and short follow-ups (isRealRequest) are left out; numbers stay.
    const asks = asksForFile(file).filter((a) => isRealRequest(a.text) && !a.dismissed);
    // A bot's items are kept under "bot:<id>", a terminal's under its record.
    const items = requirementsFor(source) || [];
    const byAsk = itemsByAsk(asks, items);
    return asks.length ? asks.slice(-30).map((a) => {
      // A request with several parts shows each part (his words) and how many are done.
      const parts = byAsk.get(a.n) || [];
      const note = String(a.note || '').slice(0, 200);
      return { n: a.n, text: a.text.slice(0, 600), title: askTitle(a.text).slice(0, 300), status: statusFromItems(a, parts), note: parts.length > 1 ? `${partsLine(parts)}${note ? ` · ${note}` : ''}` : note, ...(parts.length ? { items: parts } : {}) };
    }) : null;
  } catch { return null; }
}

// Shared rooms deliver through the same path as a typed phone message.
function sendAutomaticDelivery(pane,text,reference) {
  const botTarget=String(pane.id).startsWith('bot:');
  const prepared=botTarget ? prepareAutomaticBotDelivery(pane,text,reference,bots.read(pane.id.slice(4))) : null;
  if (prepared) reference=prepared.reference;
  return automatic.delivery(reference,()=>{
    if (botTarget && (!prepared || bots.read(pane.id.slice(4))?.generationId!==reference.bot_delivery.generation_id))
      return {error:'Automatic delivery target bot is unverified.',notSent:true};
    if (!botTarget && (!reference.session_id || reference.pane_id!==pane.id
      || reference.provider!==pane.provider || reference.session_id!==pane.sessionId)) {
      return {error:'Automatic delivery target conversation is unverified.',notSent:true};
    }
    return botTarget ? bots.send(pane.id.slice(4),text,{sendId:prepared.sendId}) : sendToPane(pane,text);
  },{receipt:result=>{
      // This proves acceptance into the exact bot chat, not that a model read it.
      return botTarget ? automaticBotDeliveryReceipt(result,reference,bots.dir) : null;
      // Terminal "delivered" is a typing heuristic, never a verified input receipt.
    }});
}
const rooms = new Rooms({
  send: (pane, text) => (String(pane.id).startsWith('bot:') ? bots.send(pane.id.slice(4), text) : sendToPane(pane, text)),
  readFeed: (pane) => (String(pane.id).startsWith('bot:')
    ? { events: bots.messages(pane.id.slice(4)).filter((m) => m.role === 'bot' || m.role === 'operator').map((m) => ({ kind: m.role === 'bot' ? 'assistant' : 'user', at: m.at, text: m.text })) }
    : readFeed(pane, { limit: 30 })),
});
let roomPolling = false;
automaticInterval(async () => {
  if (automatic.paused || roomPolling || !rooms.data.rooms.some((room) => room.pending.length)) return;
  roomPolling = true;
  try { const panes=await roomPanes();if(!automatic.paused)await rooms.poll(panes,{send:sendAutomaticDelivery}); } catch (error) { console.error('[rooms]', error.message); } finally { roomPolling = false; }
}, 3000, 'room-poll');

// Scheduled messages go out through the same checked path as a typed one.
const routines = new Routines({ send: (pane, text) => (String(pane.id).startsWith('bot:') ? bots.send(pane.id.slice(4), text) : sendToPane(pane, text)) });
// Default-off: no private process or provider starts merely by mounting routes.
const trialDirectory = process.env.TC_TRIAL_DIR || path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'trial-health-coach');
const approvalFile = path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'new-base-approved.json');
const trialIntegration = createTrialIntegration({
  mayStart: () => moveApproved(approvalFile, TRIAL_BOT_ID),
  directory: trialDirectory,
  bots, routines, helperClosed: helper => hasVerifiedHelperClosure(bots.folder('92e6640f5c55'), helper),
});
await trialIntegration.resume().catch(() => console.error('[trial] retained ownership requires verification; ingress remains closed'));
// S2.6b: any other configured bot gets its own integration (own record folder, own switch), addressed by its id.
const trialIntegrations = new Map([[TRIAL_BOT_ID, trialIntegration]]);
for (const extraId of configuredBotIds(process.env.TC_NEW_BASE_BOTS).filter((id) => id !== TRIAL_BOT_ID)) {
  try {
    const bot = bots.read(extraId) || (() => { try { return JSON.parse(fs.readFileSync(path.join(bots.dir, 'archived', extraId, 'bot.json'), 'utf8')); } catch { return null; } })();
    if (!bot?.name) { console.error('[trial] configured bot', extraId, 'was not found; skipped'); continue; }
    const directory = seedBotRecordDirectory({ root: path.dirname(trialDirectory), botId: extraId, bot });
    const integration = createTrialIntegration({ mayStart: () => moveApproved(approvalFile, extraId), botId: extraId, botName: bot.name, title: bot.name.replace(/_dev$/, ''), directory, bots, routines, helperClosed: (helper) => hasVerifiedHelperClosure(bots.folder(extraId), helper) });
    await integration.resume().catch(() => console.error('[trial] retained ownership of', bot.name, 'requires verification; ingress remains closed'));
    trialIntegrations.set(extraId, integration);
  } catch (error) { console.error('[trial] could not set up', extraId, error.message); }
}
// D90 (Noam 31 Oct: "Only production!" "I want to use it on my phone asap"): when the machine's configuration says so,
// the new chat base takes over this bot at startup, through the same checked switch the page button uses.
// The attempt and its refusal reasons are written down; nothing is retried in a loop.
if (process.env.TC_TRIAL_AUTOSTART === '1') {
  const note = (value) => { try { fs.appendFileSync(path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'new-base-switch.log'), `${new Date().toISOString()} ${JSON.stringify(value)}\n`); } catch { /* log only */ } };
  try {
    let ready = await trialIntegration.control.readiness();
    // A switch cut short by a restart is recovered first (the same "Back to the old chat" step), then tried once more.
    if (!ready.enabled && (ready.reasons || []).some((r) => /not completed/i.test(r))) {
      await trialIntegration.control.command('off'); note({ recovered: 'back on the old chat' });
      ready = await trialIntegration.control.readiness();
    }
    if (process.env.TC_TRIAL_AUTOSTART_MODE === 'return-old') { await trialIntegration.control.command('off'); note({ returned: 'old chat', mode: (await trialIntegration.control.readiness()).mode }); }
    else if (process.env.TC_TRIAL_AUTOSTART_MODE === 'recover-only') note({ recoverOnly: true, mode: ready.mode, canStart: ready.canStart });
    else if (ready.enabled) note({ already: 'on' });
    else if (!ready.canStart) note({ refused: ready.reasons });
    else { await trialIntegration.control.command('on'); note({ switched: 'on', now: await trialIntegration.control.readiness().then((r) => r.enabled) }); }
  } catch (error) { note({ failed: String(error?.message || error).slice(0, 300) }); }
}
try { const again = bots.retryFixedHolds(); if (again.length) console.log('[bots] re-ran held messages whose cause is fixed:', again.map((x) => x.id).join(',')); } catch (error) { console.error('[bots] held-message retry failed:', error.message); }
// D90/D97: when the machine's configuration says so, the new chat base takes over the coach as soon as it is idle and ready
// (the same checked switch as the page button; nothing is forced while it is busy). One attempt per minute, every outcome written down.
// S2.6b: the same loop moves further bots, one at a time in the configured order (TC_NEW_BASE_MOVE_BOTS), each only after the one before it
// is on and only when the bot is idle and ready. Any failure stops the whole queue; nothing moves in parallel.
const moveQueue = [...(process.env.TC_NEW_BASE_MOVE === '1' ? [TRIAL_BOT_ID] : []), ...(process.env.TC_NEW_BASE_MOVE === '1' ? configuredBotIds(process.env.TC_NEW_BASE_MOVE_BOTS) : [])].filter((id) => trialIntegrations.has(id));
if (moveQueue.length) {
  const note = (value) => { try { fs.appendFileSync(path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'new-base-switch.log'), `${new Date().toISOString()} ${JSON.stringify(value)}\n`); } catch { /* log only */ } };
  let moving = false, position = 0, lastWhy = '', attempts = 0;
  automaticInterval(async () => {
    if (moving || position >= moveQueue.length) return; moving = true;
    const botId = moveQueue[position], integration = trialIntegrations.get(botId), tag = botId === TRIAL_BOT_ID ? {} : { bot: botId };
    if (attempts++ === 0) note({ checking: 'first attempt', ...tag });
    try {
      // Helpers of this bot whose terminals are gone from the live terminal list get their closure proof first (nothing is closed or touched).
      try {
        const folder = bots.folder(botId);
        const inventory = await Promise.race([currentPanes({ fresh: true }), new Promise((r) => setTimeout(() => r(null), 10_000))]);
        const live = inventory?.panes || [];
        if (inventory?.daemon) {
          let list = []; try { list = JSON.parse(fs.readFileSync(path.join(folder, 'helpers.json'), 'utf8')); } catch { /* this bot has no helpers */ }
          for (const h of list.filter((x) => x && !x.followed && !x.ended && !hasVerifiedHelperClosure(folder, x))) {
            if (!live.some((p) => p.id === h.paneId && p.alive !== false)) recordHelperClosure(folder, h, { version: 1, paneId: h.paneId, daemonAbsent: true, closedAt: Date.now(), requestId: randomUUID() });
          }
        }
        const botNow = bots.read(botId);
        if (botNow?.failedProviderSwitch && !botNow.providerSwitch && !bots.running.has(botId)) { delete botNow.failedProviderSwitch; bots.write(botNow); }
      } catch { /* the move simply waits */ }
      const ready = await integration.control.readiness();
      if (ready.enabled) { position++; attempts = 0; lastWhy = ''; return; }
      // Noam's rule: a bot moves only after he approved the screen it moves to.
      if (!moveApproved(path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'new-base-approved.json'), botId)) {
        if (lastWhy !== 'approval') { lastWhy = 'approval'; note({ waiting: ['Noam has not approved the new screen yet; nothing moves until he does.'], ...tag }); }
        return;
      }
      if (!ready.canStart) { const why = JSON.stringify((ready.reasons || []).map((r) => r.slice(0, 120))); if (why !== lastWhy) { lastWhy = why; note({ waiting: JSON.parse(why), ...tag }); } return; }
      note({ moving: 'start', ...tag });
      await integration.control.command('on');
      note({ moved: 'on', enabled: (await integration.control.readiness()).enabled, ...tag });
      position++; attempts = 0; lastWhy = '';
    } catch (error) { position = moveQueue.length; note({ failed: String(error?.message || error).slice(0, 300), ...(botId === TRIAL_BOT_ID ? {} : { bot: botId }) }); }
    finally { moving = false; }
  }, 60_000, 'new-base-move');
}
// Group actions reuse Close and recoverable Remove, with a frozen confirmation.
// No permanent folder deletion is exposed here.
const botBatchSnapshot = createBotBatchSnapshot({bots,routines,currentPanes,unsavedWork,filesTheAgentChanged});
const botBatch = createBotBatch({
  snapshot: botBatchSnapshot,
  close: async saved => {
    const results=[];
    // Recheck between awaited terminal closes; never extend to a new arrival.
    for (const item of saved.plan.items) {
      const fresh=await botBatchSnapshot(saved.id);
      const oldSession=saved.identity.sessions.find(p=>`terminal:${p.id}`===item.id);
      const newSession=fresh?.identity.sessions.find(p=>`terminal:${p.id}`===item.id);
      if(!fresh || fresh.blocked || fresh.identity.config!==saved.identity.config || fresh.identity.conversation!==saved.identity.conversation || (oldSession && JSON.stringify(oldSession)!==JSON.stringify(newSession))) {
        results.push({id:item.id,label:item.label,ok:false,error:fresh?.blocked || 'Its activity changed. Check it again.'});break;
      }
      const currentItem=fresh.plan.items.find(i=>i.id===item.id);
      if(!currentItem)continue;
      if(JSON.stringify(currentItem)!==JSON.stringify(item)){results.push({id:item.id,label:item.label,ok:false,error:'That activity changed. Check it again.'});break;}
      const result=await closeBotItems({botId:saved.id,ids:[item.id],plan:fresh.plan,bots,routines,requestClose});results.push(...result.results);
      if(!result.ok)break;
    }
    return {ok:results.every(r=>r.ok),results};
  },
  archive: async saved => {
    const fresh=await botBatchSnapshot(saved.id);
    if(!fresh || fresh.blocked || fresh.identity.config!==saved.identity.config || fresh.identity.conversation!==saved.identity.conversation || fresh.plan.items.some(i=>!saved.plan.items.some(old=>JSON.stringify(old)===JSON.stringify(i))) || fresh.identity.sessions.some(p=>!saved.identity.sessions.some(old=>JSON.stringify(old)===JSON.stringify(p))))return {ok:false,error:fresh?.blocked || 'Its activity changed while closing. It was not removed; check it again.'};
    // The final synchronous archive never replans or closes new activity.
    bots.append(saved.id,{role:'note',text:'Noam removed this bot with the selected group. Its chat and memory are archived and can be brought back.'});
    return bots.archive(saved.id);
  },
});
let routineTicking = false;
automaticInterval(async () => {
  if (automatic.paused || routineTicking || !routines.data.routines.some((r) => r.enabled && r.nextRunAt && r.nextRunAt <= Date.now())) return;
  routineTicking = true;
  try { const panes=await roomPanes();if(!automatic.paused)await routines.tick(panes,{send:sendAutomaticDelivery}); } catch (error) { console.error('[routines]', error.message); } finally { routineTicking = false; }
}, 30000, 'routine-poll');

async function readJson(req, max = 64 * 1024) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > max) throw Object.assign(new Error('Request too large.'), { code: 413 }); }
  maintenanceAdmission.assertCurrent(req);
  try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('Invalid request.'), { code: 400 }); }
}

const AGENT_PROVIDERS = new Set(['claude', 'codex', 'opencode']);

async function handleRooms(req, res, url) {
  if (url.pathname === '/api/rooms' && req.method === 'GET') {
    const { panes } = await currentPanes();
    const agents = [...botMembers().map((b) => ({ id: b.id, label: b.name, project: 'bot', provider: 'bot' })), ...panes.filter((p) => AGENT_PROVIDERS.has(p.provider))
      .map((p) => ({ id: p.id, label: p.title || p.name || p.project, project: p.project, provider: p.provider, color: p.color }))];
    return json(res, 200, { rooms: rooms.list(), agents });
  }
  let body;
  try { body = req.method === 'POST' ? await readJson(req) : {}; } catch (error) { return json(res, error.code || 400, { error: error.message }); }
  if (url.pathname === '/api/rooms' && req.method === 'POST') {
    const panes = await roomPanes();
    const ids = Array.isArray(body.panes) ? body.panes : [];
    const chosen = ids.map((id) => panes.find((p) => p.id === id && (AGENT_PROVIDERS.has(p.provider) || p.provider === 'bot'))).filter(Boolean);
    if (chosen.length !== ids.length) return json(res, 409, { error: 'One of those agents is no longer running. Refresh and pick again.' });
    const result = rooms.create(body.name, chosen);
    return json(res, result.error ? 400 : 200, result.error ? result : { ok: true, room: result.room });
  }
  if (url.pathname === '/api/rooms/delete' && req.method === 'POST') {
    const result = rooms.remove(body.id);
    return json(res, result.error ? 404 : 200, result);
  }
  if (url.pathname === '/api/room' && req.method === 'GET') {
    const room = rooms.get(url.searchParams.get('id'));
    if (!room) return json(res, 404, { error: 'That room no longer exists.' });
    const { panes } = await currentPanes();
    const members = room.members.map((m) => {
      const pane = panes.find((p) => p.id === m.pane);
      return { ...m, alive: Boolean(pane), working: Boolean(pane && (pane.producing || pane.turn === 'working')), waiting: room.pending.some((p) => p.pane === m.pane) };
    });
    return json(res, 200, { room: { id: room.id, name: room.name, members, messages: room.messages.slice(-200) } });
  }
  if (url.pathname === '/api/room/post' && req.method === 'POST') {
    const panes = await roomPanes();
    const result = await rooms.post(body.id, body.text, panes);
    return json(res, result.error ? 400 : 200, result);
  }
  return json(res, 404, { error: 'not found' });
}

const handle = async (req, res) => {
  const url = safeUrl(req);
  if (!url) return json(res, 400, { error: 'Bad request.' });
  if (crossSiteWrite(req)) return json(res, 403, { error: 'Cross-site request refused.' });

  // Share target without an active worker (first use): drop the upload, open the app.
  if (url.pathname === '/share' && req.method === 'POST') {
    for await (const _chunk of req) { /* Discard the unsupported share payload. */ }
    maintenanceAdmission.assertCurrent(req);
    res.writeHead(303, { location: '/?share=0', 'cache-control': 'no-store' });
    return res.end();
  }
  if (req.method === 'GET' && PUBLIC_APP_FILES.has(url.pathname)) return serveStatic(res, url.pathname.slice(5));
  // The notification worker must load before sign-in checks (it holds no data).
  if (url.pathname === '/sw.js') return serveStatic(res, 'sw.js');
  // A page on the PC that a question card links to (a comparison page, a mockup), opened on
  // the phone too (Noam 2026-10-24: "שתמיד יהיה לינק עם אופציות"). The link's own key for that
  // folder is the permission, so its pictures load too; it runs walled off (sandboxed), so the
  // page can never act as Noam on this app.
  if (url.pathname.startsWith('/view/') && req.method === 'GET') {
    const found = resolveView(url.pathname);
    if (!found) return json(res, 404, { error: 'That page is not available.' });
    const head = { 'content-type': found.type, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': 'sandbox allow-scripts allow-popups allow-forms' };
    // Videos play and seek in the chat, on the phone too (it asks for the file in pieces).
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (range && found.size) {
      let start = range[1] === '' ? Math.max(0, found.size - Number(range[2])) : Number(range[1]);
      let end = range[1] !== '' && range[2] !== '' ? Math.min(Number(range[2]), found.size - 1) : found.size - 1;
      if (!(start <= end) || start >= found.size) { res.writeHead(416, { 'content-range': `bytes */${found.size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${found.size}`, 'content-length': end - start + 1 });
      return fs.createReadStream(found.file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...head, 'content-length': found.size });
    return fs.createReadStream(found.file).pipe(res);
  }
  if (await handleAuthRoutes(req, res, url, { beforeEffect: () => maintenanceAdmission.assertCurrent(req) })) return;
  maintenanceAdmission.assertCurrent(req);
  if (res.writableEnded) return;

  // Event log endpoints: allow localhost without authentication (for agent hooks)
  const isLocalhost = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname);
  const remoteAddr = String(req.socket.remoteAddress || '');
  const isLocalConnection = remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';

  // Agent preparation is not an owner answer. Signed scope permits exactly one
  // request; no callback can be answered through this loopback-only endpoint.
  if(url.pathname==='/api/browser-consent/prepare') {
    if(!localConsentPreparation(req,url))return json(res,403,{ok:false,code:'local-explicit-preparation-required'});
    let body;try {body=await readJson(req,512);}catch{return json(res,400,{ok:false,code:'invalid-preparation'});}
    maintenanceAdmission.assertCurrent(req);
    const result=await prepareSiteConsent(body);
    return json(res,result.status,result.body);
  }

  // This is an attributed agent command, not a browser owner action. Never use
  // a cookie, body-selected bot/folder, or localhost alone as write authority.
  if(url.pathname==='/api/bot/assignment/start'&&req.method==='POST'){
    if(!isLocalhost||!isLocalConnection)return json(res,403,{ok:false,code:'exclusive_launch_local_required',received:false});
    let caller,body;
    try{caller=resolveBotCaller({[BOT_CALLER_TOKEN_ENV]:req.headers['x-termfleet-bot-caller']},botCallerOptions);if(!caller)throw Error('missing caller');}
    catch{return json(res,401,{ok:false,code:'exclusive_launch_caller_required',received:false});}
    try{body=await readJson(req,2048);}catch{return json(res,400,{ok:false,code:'exclusive_launch_invalid',received:false});}
    const launch=createExclusiveOwnerLauncher({bots,workspacePath:PATHS.workspace,callerOptions:botCallerOptions,
      requestSnapshot:request=>requestDaemon(request,defaultDaemonSocket()),assertAdmission:()=>maintenanceAdmission.assertCurrent(req),
      listenerReady:()=>exclusiveLaunchListenerReady(PATHS.workspace),
      reportPolicyFor:words=>{try{return withOwnerReportPlanStore(db=>ownerReportPlanPolicy(db,words));}catch{return null;}}});
    const result=await launch(caller,body);return json(res,result.ok?200:409,result);
  }

  if (url.pathname === '/api/bot/assignment/dispatch' && req.method === 'POST') {
    if(!isLocalhost || !isLocalConnection)return json(res,403,{ok:false,code:'dispatch_local_required',message:'Local attributed bot command required.'});
    let caller,body;
    try{caller=resolveBotCaller({[BOT_CALLER_TOKEN_ENV]:req.headers['x-termfleet-bot-caller']},botCallerOptions);if(!caller)throw Error('missing caller');}
    catch{return json(res,401,{ok:false,code:'dispatch_caller_required',message:'Current bot caller required.'});}
    try{body=await readJson(req,65536);}catch{return json(res,400,{ok:false,code:'dispatch_invalid',message:'Invalid bounded assignment dispatch.'});}
    const dispatch=createOwnerReportDispatcher({bots,currentPanes,
      assertAdmission:()=>maintenanceAdmission.assertCurrent(req),
      reportPolicyFor:words=>{try{return withOwnerReportPlanStore(db=>ownerReportPlanPolicy(db,words));}catch{return null;}},
      readPrompt:async(pane,phase)=>{
        const screen=await screenOf(pane.id,80),startup=trustDecision(screen,{cwd:pane.cwd||null});
        const ask=pendingAsk(pane,{screen})||screenPermissionAsk(pane,screen);
        const draft=inputBoxText(screen,'codex');
        return {clear:!startup && !ask && typeof draft==='string',draft};
      },
      write:request=>requestDaemon(request,defaultDaemonSocket()),
    });
    const result=await dispatch(caller,body);
    return json(res,result.ok?200:409,result);
  }

  if (url.pathname === '/api/bot/assignment/report' && req.method === 'POST') {
    if(!isLocalhost||!isLocalConnection)return json(res,403,{ok:false,code:'report_local_required'});
    let caller,body;
    try{caller=resolveBotCaller({[BOT_CALLER_TOKEN_ENV]:req.headers['x-termfleet-bot-caller']},botCallerOptions);if(!caller)throw Error('missing caller');}
    catch{return json(res,401,{ok:false,code:'report_caller_required'});}
    try{body=await readJson(req,2048);}catch{return json(res,400,{ok:false,code:'report_invalid'});}
    try{
      const result=withOwnerReportPlanStore(db=>createOwnerCheckedReporter({bots,db,assertAdmission:()=>maintenanceAdmission.assertCurrent(req)})(caller,body));
      return json(res,result.ok?200:409,result);
    }catch{return json(res,409,{ok:false,code:'checked_report_unverified',state:'owed',message:'Canonical registered report verifier authority is unavailable.'});}
  }

  if (url.pathname === '/api/bot/assignment/review' && req.method === 'POST') {
    if(!isLocalhost || !isLocalConnection)return json(res,403,{ok:false,message:'Local attributed bot command required.'});
    let caller,body;
    try {caller=resolveBotCaller({[BOT_CALLER_TOKEN_ENV]:req.headers['x-termfleet-bot-caller']},botCallerOptions);if(!caller)throw Error('missing caller');}
    catch{return json(res,401,{ok:false,message:'Current bot caller required.'});}
    try {body=await readJson(req,2048);}catch{return json(res,400,{ok:false,message:'Invalid task acknowledgment.'});}
    const result=bots.acknowledgeOwnerAssignment(caller,body);
    return json(res,result.ok?200:409,result);
  }

  // The only way a helper script adds a line to a bot chat: the bridge stays the single writer of chat files.
  if (url.pathname === '/api/bot/chat-note' && req.method === 'POST') {
    if (!isLocalhost || !isLocalConnection) return json(res, 403, { ok: false, error: 'Local bot command required.' });
    let caller;
    try {
      caller = resolveBotCaller({ [BOT_CALLER_TOKEN_ENV]: req.headers['x-termfleet-bot-caller'] }, botCallerOptions);
      if (!caller) throw Error('missing caller');
    } catch { return json(res, 401, { ok: false, error: 'Current bot caller required.' }); }
    let body;
    try { body = await readJson(req, 8192); } catch { return json(res, 400, { ok: false, error: 'Invalid note.' }); }
    if (!['handoff', 'note'].includes(body?.role) || typeof body.text !== 'string' || !body.text.trim()) return json(res, 400, { ok: false, error: 'Invalid note.' });
    const entry = { role: body.role, text: body.text.slice(0, 600) };
    if (typeof body.pane === 'string') entry.pane = body.pane.slice(0, 200);
    if (typeof body.to === 'string') entry.to = body.to.slice(0, 200);
    if (!bots.read(caller.botId)) return json(res, 404, { ok: false, error: 'Bot not found.' });
    bots.append(caller.botId, { id: randomUUID().replace(/-/g, '').slice(0, 12), at: Date.now(), ...entry });
    return json(res, 200, { ok: true });
  }

  if (url.pathname === '/api/bot/requirements/command' && req.method === 'POST') {
    const refuse = (status, code, message) => json(res, status, { ok: false, error: message, message, code, outcome: 'not_written' });
    if (!isLocalhost || !isLocalConnection) return refuse(403, 'requirements_local_caller_required', 'Local bot command required.');
    let caller;
    try {
      caller = resolveBotCaller({ [BOT_CALLER_TOKEN_ENV]: req.headers['x-termfleet-bot-caller'] }, botCallerOptions);
      if (!caller) throw Error('missing caller');
    } catch { return refuse(401, 'requirements_caller_denied', 'Current bot caller required.'); }
    let body;
    try { body = await readJson(req, 8192); }
    catch { return refuse(400, 'requirements_command_invalid', 'Invalid request command.'); }
    const result = handleBotRequirementsCommand({ caller, body, bots });
    return json(res, result.status, result.body);
  }

  if (isLocalhost && isLocalConnection) {
    if (req.method === 'GET' && url.pathname === '/api/events/stats') return json(res, 200, agentEventStats());

    if (req.method === 'GET' && url.pathname === '/api/events/query') {
      const filters = {};
      for (const [key] of url.searchParams) {
        if (['terminal_id', 'bot_name', 'provider', 'event_type', 'since', 'until', 'after_id', 'limit', 'order'].includes(key)) {
          filters[key] = url.searchParams.get(key);
        }
      }
      return json(res, 200, { events: queryEvents(filters) });
    }

    if (req.method === 'POST' && url.pathname === '/api/events/log') {
      let body;
      try { body = await readJson(req, 8 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
      const { terminal_id, bot_name, provider, event_type, payload } = body;
      if (!terminal_id || !event_type) return json(res, 400, { error: 'terminal_id and event_type are required' });
      const id = logEvent(terminal_id, bot_name || null, provider || 'unknown', event_type, payload || {});
      return json(res, 200, { ok: true, eventId: id });
    }
  }

  if (!currentUser(req)) {
    if (url.pathname.startsWith('/api/')) return json(res, 401, { error: 'unauthorised' });
    return requireAuth(res);
  }

  if(url.pathname==='/browser-consent' || url.pathname==='/browser-consent.js' || url.pathname.startsWith('/api/browser-consent/')) {
    const owner=ownerUser();
    if(!owner?.id)return json(res,503,{ok:false,code:'owner-unavailable'});
    siteConsentHttp ||= createSiteConsentHttp({host:siteConsentProxy,authenticate:currentUser,ownerId:owner.id,origin:'https://control.in-theflow.com'});
    if(await siteConsentHttp(req,res,url))return;
  }

  {
    const routed = routeTrialUrl(url);
    if (routed.invalid) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"Unknown bot"}'); return; }
    const target = routed.botId ? trialIntegrations.get(routed.botId) : trialIntegration;
    if (routed.botId && !target) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"This bot is not on the new chat base"}'); return; }
    if (await target.handle(req, res, routed.url)) return;
  }

  if (req.method === 'GET' && url.pathname === '/api/release-installation') {
    res.setHeader('Cache-Control', 'no-store');
    const result = await installedPromotion();
    return json(res, result.status === 'consistent' ? 200 : 503, result);
  }

  if (req.method === 'GET' && url.pathname === '/api/tokens/summary') {
    try { return json(res, 200, getTokenSummary()); }
    catch { return json(res, 503, { error: 'Token history is temporarily unavailable.' }); }
  }
  // Owner-authenticated metadata only. Exact bot scope is mandatory and cannot be overridden.
  if (req.method === 'GET' && url.pathname === '/api/action-evidence') {
    const bot_id = url.searchParams.get('bot_id');
    if (!bot_id || !/^[A-Za-z0-9_-]{1,100}$/.test(bot_id)) return json(res, 400, { error: 'A valid bot scope is required.' });
    const filters = { bot_id, limit: 20 };
    for (const key of ['request_id', 'message_id', 'terminal_id', 'session_id']) if (url.searchParams.has(key)) filters[key] = url.searchParams.get(key);
    try {
      return json(res, 200, { scope: { bot_id }, runtime: actionEvidenceRuntime, events: queryActionEvidence(filters),
        evidence: retrieveActionEvidence({ bot_id, query: scoped => queryActionEvidence({ ...scoped, ...filters, limit: scoped.limit }), requests: filters.request_id ? [{ id: filters.request_id, status: 'evidence_only' }] : [] }) });
    } catch { return json(res, 503, { error: 'Scoped action evidence is unavailable.' }); }
  }
  if(req.method==='GET' && url.pathname==='/api/session-events') {
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
    // retry: tells the browser to come back after 1 s if the stream drops (restart).
    res.write('retry: 1000\ndata: "rescan"\n\n');
    // A phone that vanished without closing leaves a socket nobody reads; drop it
    // instead of queueing events for it forever.
    const unsubscribe=subscribeSessionEventHeads(name=>{if(res.writableLength>1048576){res.destroy();return;}res.write(`data: ${JSON.stringify(name)}\n\n`);});
    const heartbeat=setInterval(()=>res.write(': heartbeat\n\n'),15000);
    req.on('close',()=>{unsubscribe();clearInterval(heartbeat);});return;
  }
  if (url.pathname === '/api/panes') {
    const inventory = await currentPanes();const daemon=inventory.daemon;const history=visits.read(currentUser(req).id);const panes=inventory.panes.map(p=>({...p,lastUsedAt:history[p.id] || null}));
    return json(res, 200, {
      generatedAt: new Date().toISOString(),
      version: appVersion(),
      daemon,
      view: inventory.view,
      inventoryVersion: inventory.inventoryVersion,
      usage: readUsageLimits(),
      panes,
      groups: byProject(panes, { groupRoots: new Map((readWorkspace()?.groups || []).filter((g) => g?.id && g.projectRoot).map((g) => [g.id, g.projectRoot])) }),
    });
  }

  // Share the same snapshot as the existing chat; do not rebuild the fleet per panel.
  // What is running for one bot, with its start time and the usual duration from past runs (R-21805).
  if (url.pathname === '/api/bot-processes' && req.method === 'GET') {
    const botId = String(url.searchParams.get('bot') || '');
    if (!botId || !bots.read(botId)) return json(res, 404, { processes: [] });
    const inventory = await currentPanes();
    const durations = durationsFromBots(path.dirname(bots.folder(botId)));
    const usual = usualMinutes(durations);
    // One terminal can receive several instructions: it is timed from the latest one, listed once.
    const latest = new Map();
    for (const h of bots.helpers(botId)) if (h?.paneId && Number(h.at) > 0 && (!latest.has(h.paneId) || Number(h.at) >= Number(latest.get(h.paneId).at))) latest.set(h.paneId, h);
    const processes = [...latest.values()].filter((h) => !h.ended).map((h) => {
      const pane = inventory.panes.find((p) => p.id === h.paneId);
      if (!pane || pane.alive === false || !['working', 'producing', 'needs-you', 'waiting', 'stuck', 'unknown'].includes(stateOf(pane))) return null;
      // The headline is the agent's short plain name; what it is doing right now is its own latest status line, never its raw task prompt.
      // The purpose is the agent's own plain goal line. A process with no readable purpose is unclear: it is not listed (R-21834).
      // Only the agent's own declared goal counts; a forwarded message of Noam's ("Noam asks: ...") or a cut-off sentence is not a purpose.
      const purpose = String(pane.sessionViewV2?.goal?.label || pane.sessionViewV2?.task?.label || pane.goal || '').replace(/\s+/g, ' ').trim();
      const agent = agentLabel(pane.profile?.name || h.name || '');
      // Headline: the agent's own plain goal, else the order's first open plain check (never Noam's own words), else just its name. It is always listed, with its bar and time.
      const orderCheck = String(bots.read(botId)?.workOrder?.checks?.find((c) => !c.met)?.text || '').replace(/\s+/g, ' ').trim();
      const headline = isPlainPurpose(purpose, agent) ? purpose : (isPlainPurpose(orderCheck, agent) ? orderCheck : '');
      const nowLine = pane.sessionAuthority && pane.sessionViewV2?.now && !pane.sessionViewV2.now.stale ? String(pane.sessionViewV2.now.label || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      const touched = Number(pane.updatedAt) || Date.parse(pane.updatedAt) || null;
      const progress = buildTerminalProgress({ turn: pane.turn, todos: pane.todos, now: nowLine, updatedAt: touched, turnEventAt: touched },
        { startedAt: Number(h.at), durations, alive: pane.alive !== false,
          // A quiet or unconfirmed terminal is still listed (R-25215/6): it says so instead of vanishing.
          paneState: stateOf(pane), stalledMs: Number(pane.stalledForMs) || 0 });
      return { paneId: h.paneId, name: agent, what: headline, now: nowLine, startedAt: Number(h.at), usualMinutes: usual?.minutes || 0, progress };
    }).filter(Boolean);
    return json(res, 200, { processes, needsYou: bots.pendingQuestionsFor(botId), doneToday: doneTodayRows(bots.read(botId)?.helperEvents) });
  }
  if (url.pathname === '/api/work-terminals' && req.method === 'GET') {
    const inventory = await currentPanes();
    return json(res, 200, { daemon: inventory.daemon, panes: inventory.panes.map(p => ({
      id:p.id, project:p.project, title:p.title, profile:p.profile, operatorGoal:p.operatorGoal,
      goal:p.goal, statedTask:p.statedTask,
      sessionAuthority:p.sessionAuthority, sessionViewV2:p.sessionViewV2,
      task:p.task, alive:p.alive, sleeping:p.sleeping, stalledForMs:p.stalledForMs,
      dashboardState:stateOf(p),
    })) });
  }

  if (url.pathname === '/api/routines' && req.method === 'GET') {
    return json(res, 200, { routines: routines.forPane(url.searchParams.get('pane')).map((r) => ({ ...r, label: describeDays(r.days) })) });
  }
  if ((url.pathname === '/api/routines' || url.pathname === '/api/routines/delete') && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    if (url.pathname === '/api/routines/delete') { const result = routines.remove(body.id); return json(res, result.error ? 404 : 200, result); }
    const panes = await roomPanes();
    if (!panes.some((p) => p.id === body.pane)) return json(res, 409, { error: 'That agent is no longer running.' });
    const result = routines.create(body);
    return json(res, result.error ? 400 : 200, result);
  }

  // A teammate's profile (TF-096): name, job, standing rules. New rules are
  // told to the agent once, through the same checked send as a typed message.
  if (url.pathname === '/api/profile' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    const { panes } = await currentPanes();
    const pane = panes.find((p) => p.id === body.pane);
    if (!pane) return json(res, 409, { error: 'That agent is no longer running.' });
    const saved = profiles.save(pane.id, body);
    if (saved.error) return json(res, 400, saved);
    let told = null;
    if (saved.rulesChanged && saved.profile?.rules && AGENT_PROVIDERS.has(pane.provider)) told = await sendToPane(pane, rulesMessage(saved.profile));
    return json(res, 200, { ok: true, profile: saved.profile, told: told ? Boolean(told.ok) : null, toldError: told?.error || null });
  }

  if (url.pathname === '/api/waiting' && req.method === 'GET') {
    const items = url.searchParams.get('fresh') === '1' || !waitingLooked ? await refreshWaiting() : waitingNow;
    return json(res, 200, { items });
  }
  // Bots (TF-096). Same sign-in gate as every route below it.
  if (url.pathname === '/api/bots' && req.method === 'GET') {
    const livePanes = await currentPanes().then((r) => r.panes || []).catch(() => []);
    // D90: once the new base runs a bot, that bot stays in the ordinary list and opens the new chat screen.
    if (!globalThis.__usualCache || Date.now() - globalThis.__usualCache.at > 60_000) {
      const first = bots.list()[0]?.id;
      globalThis.__usualCache = { at: Date.now(), minutes: first ? (usualMinutes(durationsFromBots(path.dirname(bots.folder(first))))?.minutes || 0) : 0 };
    }
    const usualForList = { minutes: globalThis.__usualCache.minutes }; // minutes a finished run usually took, read at most once a minute
    let listed = bots.list().map((b) => ({ ...b, ...helperState(b, livePanes, Date.now(), { bots }), helperUsualMinutes: usualForList?.minutes || 0 }));
    try { listed = withNewBaseBots(listed, [...trialIntegrations].map(([botId, integration]) => ({ botId, state: integration.control.read() })), bots.archived(), withNewBaseBot); } catch { /* the plain list stands */ }
    return json(res, 200, { botBatch: true, bots: listed, groups: bots.groups.list(), archived: bots.archived(), providers: BOT_PROVIDERS, models: Object.fromEntries(BOT_PROVIDERS.map((p) => [p, modelChoices(p)])), home: os.homedir(), skillsWaiting: listSkills().filter((k) => k.status === 'suggested').length });
  }
  // Where a bot works (Noam 2026-10-22): folders the fleet knows, browsing, and one empty new folder.
  if (url.pathname === '/api/bot/folders' && req.method === 'GET') {
    const under = url.searchParams.get('under');
    let known = [];
    if (!under) {
      const panes = await currentPanes().then((r) => r.panes || []).catch(() => []);
      known = knownFolders({ projects: projectCatalog(readWorkspace()), panes, bots: bots.list().filter((b) => !b.ownFolder) });
    }
    const view = subfolders(under || startFolder(known));
    if (view.error) return json(res, 400, view);
    return json(res, 200, { known, ...view, home: os.homedir() });
  }
  if (url.pathname === '/api/bot/folder/new' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 8 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    const made = makeFolder(body.under, body.name);
    if (made.error) return json(res, 400, made);
    return json(res, 200, { ok: true, ...made, ...subfolders(made.folder) });
  }
  // Phone notifications (TF-096 part 7).
  if (url.pathname === '/api/push/key' && req.method === 'GET') return json(res, 200, { publicKey: push.keys().publicKey });
  if (url.pathname === '/api/push/latest' && req.method === 'GET') return json(res, 200, { note: push.latest() });
  // S2.93 (Noam R-25932: "this is not clickable"): a tap on a chat button that did nothing, or a send that failed, is recorded by the
  // page so the cause is on file. Only the kind, a short reason and the button's own label; never message text.
  if (url.pathname === '/api/tap-trace' && req.method === 'POST') {
    let row = {};
    try { row = await readJson(req, 2048); } catch { row = {}; }
    const clean = (value, max) => String(value ?? '').replace(/[\r\n]+/g, ' ').slice(0, max);
    const entry = { at: Date.now(), kind: clean(row.kind, 24), why: clean(row.why, 80), button: clean(row.button, 40), where: clean(row.where, 40), width: Number(row.width) || 0 };
    if (['tap-lost', 'send-failed'].includes(entry.kind)) {
      const file = path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'tap-trace.jsonl');
      try { if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.renameSync(file, `${file}.1`); fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 }); } catch { /* a trace only */ }
    }
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/presence' && req.method === 'POST') {
    let state = {};
    try { state = await readJson(req, 2048); } catch { state = {}; }
    maintenanceAdmission.assertCurrent(req);
    push.seen();
    // Which browsers run the current page (no content): explains a phone that never signs up.
    const ua = String(req.headers['user-agent'] || '').replace(/[^\w ./;()-]/g, '').slice(0, 120);
    if (!globalThis.__presenceSeen) globalThis.__presenceSeen = new Map();
    if (Date.now() - (globalThis.__presenceSeen.get(ua) || 0) > 60_000) { globalThis.__presenceSeen.set(ua, Date.now()); console.error(`[push] page open: ${ua} | notifications supported: ${state.push ?? '?'}, permission: ${state.permission ?? '?'}, signed up: ${state.signedUp ?? '?'}, home screen app: ${state.homeScreen ?? '?'}, storage: ${state.storage ?? '?'}, tab: ${state.tab || '?'}, page: ${state.page || '?'}`); }
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/page-error' && req.method === 'POST') {
    // A script error from a page we cannot inspect (the PC app's embedded WebKit). Text only.
    let body = {};
    try { body = await readJson(req, 2048); } catch { body = {}; }
    maintenanceAdmission.assertCurrent(req);
    const ua = String(req.headers['user-agent'] || '').replace(/[^\w ./;()-]/g, '').slice(0, 80);
    console.error(`[page error] ${String(body.message || '?').slice(0, 300)} @ ${String(body.where || '?').slice(0, 200)} | ${ua}`);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/push/report' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req, 4 * 1024); } catch { /* ignore a bad report */ }
    maintenanceAdmission.assertCurrent(req);
    const step = String(body.step || "?").slice(0, 20);
    const line = `[push] phone ${step.startsWith("attach-") ? `picture ${step.slice(7)}: ${String(body.error || "").slice(0, 200)}` : step.startsWith("paste-") ? `pressed Paste picture: ${step.slice(6)}` : step === "tapped" ? "tapped Turn on notifications" : step === "on" ? "signed up for notifications" : `sign-up failed at "${step}": ${String(body.error || "").slice(0, 200)}`} (home screen app: ${Boolean(body.standalone)}; ${String(body.ua || '').slice(0, 160)})`;
    console.error(line);
    push.noteProblem?.(line);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/push/subscribe' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    const result = push.subscribe(body.subscription);
    return json(res, result.error ? 400 : 200, result);
  }
  // The shared skill library (TF-096 part 8): bots suggest, the operator approves.
  // The bots' browser (TF-096 part 8): watch from the phone, teach a task at the PC.
  if (url.pathname === '/api/browser' && req.method === 'GET') return json(res, 200, await botBrowser.status());
  if (url.pathname === '/api/browser/start' && req.method === 'POST') { const r = await botBrowser.start(); return json(res, r.error ? 500 : 200, r); }
  // Take over a bot's window, and hand it back with a note the bot continues from.
  if ((url.pathname === '/api/browser/takeover' || url.pathname === '/api/browser/handback') && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    const botId = String(body.bot || '');
    if (!readWindows().some((w) => w.botId === botId)) return json(res, 404, { error: 'That bot has no window open now.' });
    if (url.pathname === '/api/browser/takeover') return json(res, 200, { ok: true, takeover: setTakeover(botId, { by: 'noam' }) });
    clearTakeover(botId);
    const sent = bots.read(botId) ? bots.send(botId, handBackText(body.note)) : { error: 'That bot no longer exists.' };
    return json(res, sent.error ? 400 : 200, sent.error ? sent : { ok: true });
  }
  if (url.pathname === '/api/browser/shot' && req.method === 'GET') {
    try { const shot = await botBrowser.screenshot(url.searchParams.get('page') || null); res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); return res.end(shot.image); }
    catch (error) { return json(res, 503, { error: error.message }); }
  }
  if (url.pathname === '/api/browser/teach/start' && req.method === 'POST') {
    try { const r = await botBrowser.teachStart(); return json(res, r.error ? 409 : 200, r); } catch (error) { return json(res, 503, { error: error.message }); }
  }
  if (url.pathname === '/api/browser/teach/stop' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    if (body.save) {
      // Check the name before stopping so a typo does not throw the recording away.
      const preview = checkSkill(body);
      if (preview.error) return json(res, 400, preview);
    }
    const stopped = botBrowser.teachStop();
    if (stopped.error) return json(res, 409, stopped);
    if (!body.save) return json(res, 200, { ok: true, steps: stopped.steps.length });
    if (stopped.steps.length < 2) return json(res, 400, { error: 'Nothing was recorded. Teach it again and click through the task in the bots\' browser.' });
    const made = suggestSkill({ name: body.name, description: body.description, body: stopped.body, by: 'Noam (taught in the browser)' });
    return json(res, made.error ? 400 : 200, made.error ? { ...made, draft: stopped.body } : { ...made, steps: stopped.steps.length });
  }
  // Which version of the page the bridge serves now; the page reloads itself when it changes.
  if (url.pathname === '/api/app-version' && req.method === 'GET') {
    const stamp = (f) => { try { const st = fs.statSync(path.join(appDir, f)); return `${Math.round(st.mtimeMs)}-${st.size}`; } catch { return '0'; } };
    return json(res, 200, { v: `${stamp('index.html')}.${stamp('sw.js')}` });
  }
  // How the agents are doing, day by day (TF-096 goal item 5).
  if (url.pathname === '/api/terminals/health' && req.method === 'GET') return json(res, 200, { ...(await terminalHealth.sweep()), canary: readCanary(canaryDir) });
  if (url.pathname === '/api/agent-health' && req.method === 'GET') return json(res, 200, agentHealthReport());
  if (url.pathname === '/api/skills' && req.method === 'GET') return json(res, 200, { skills: listSkills() });
  if ((url.pathname === '/api/skills/approve' || url.pathname === '/api/skills/reject') && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 8 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    const result = url.pathname.endsWith('approve') ? approveSkill(body.name) : rejectSkill(body.name);
    return json(res, result.error ? 400 : 200, result);
  }
  if (url.pathname === '/api/search' && req.method === 'GET') {
    const q = String(url.searchParams.get('q') || '').slice(0, 200);
    return json(res, 200, { hits: q.trim() ? bots.search(q) : [] });
  }
  // Bot groups: a bot answers in a group only when Noam tags it (@name or @all).
  if (url.pathname === '/api/bot-groups' && req.method === 'GET') return json(res, 200, { groups: bots.groups.list() });
  if (url.pathname === '/api/bot-group' && req.method === 'GET') {
    let view = null;
    try { view = bots.groupView(url.searchParams.get('id')); } catch { view = null; }
    return view ? json(res, 200, view) : json(res, 404, { error: 'That group no longer exists.' });
  }
  if (['/api/bot-groups', '/api/bot-group/update', '/api/bot-group/delete', '/api/bot-group/send'].includes(url.pathname) && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    let result;
    try {
      result = url.pathname === '/api/bot-groups' ? bots.groups.create(body)
        : url.pathname === '/api/bot-group/update' ? bots.groups.update(body.id, body)
          : url.pathname === '/api/bot-group/send' ? bots.sendGroup(body.id, body.text)
            : bots.groups.remove(body.id);
    } catch (error) { result = { error: error.message || 'That did not work.' }; }
    return json(res, result.error ? 400 : 200, result);
  }
  // Authenticated, exact saved-reply binding; never accepts a caller-supplied path.
  if (url.pathname === '/api/bot-artifact' && req.method === 'GET') {
    let artifact = null;
    try { const id = url.searchParams.get('bot'); artifact = readBotArtifact(bots.read(id), strictReviewRows(path.join(bots.folder(id), 'chat.jsonl')), url.searchParams); } catch {}
    if (!artifact) return json(res, 404, { error: 'That result is not available in this bot’s workspace.' });
    res.writeHead(200, { 'content-type': artifact.type, 'content-length': artifact.bytes.length,
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(artifact.name).replace(/'/g, '%27')}`,
      'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "sandbox; default-src 'none'" });
    return res.end(artifact.bytes);
  }
  if (url.pathname === '/api/bot' && req.method === 'GET') {
    let view = null;
    // read=1: the chat is on screen, so what it shows counts as read (unread badge in the list).
    try { if (url.searchParams.get('read') === '1') bots.markRead(url.searchParams.get('id')); view = bots.view(url.searchParams.get('id')); } catch { view = null; }
    if (view && (view.bot.helpers?.length || view.messages.some(m => m.role === 'terminal-ask'))) {
      const promptRound = beginPromptObservation(bots);
      const { panes, daemon } = await currentPanes({ fresh: true });
      // A chat refresh checks its open cards without waking bots or scheduling
      // reminders. Only the live daemon screen can prove a prompt has gone.
      view.messages = await Promise.all(view.messages.map(async (card) => {
        if (card.role !== 'terminal-ask' || card.settled) return card;
        const pane = panes.find((p) => p.id === card.pane);
        const screen = daemon && pane ? await liveScreenOf(pane.id) : null;
        if (!isCurrentPromptObservation(bots, promptRound)) return bots.messages(view.bot.id).find((m) => m.id === card.id) || { ...card, promptState: 'unknown' };
        const ask = daemon && pane && screen !== null ? pendingAsk(pane, { screen }) || screenPermissionAsk(pane, screen) : null;
        const state = promptObservation({ card, pane, available: daemon, ask, screen: screen ?? '', screenAsks: screenStillAsks(screen) });
        if (['closed', 'replaced', 'absent'].includes(state) || (ask?.id && ask.id !== card.askId)) {
          retireTerminalPrompt(bots, card.pane, card.askId);
          return { ...card, settled: true, promptState: 'resolved' };
        }
        return { ...card, promptState: state === 'active' ? 'active' : 'unknown' };
      }));
      view.bot.helpers ||= [];
      view.bot.helpers = view.bot.helpers.map((h) => {
        const p = panes.find((x) => x.id === h.paneId);
        const card = view.messages.filter((m) => m.role === 'terminal-ask' && m.pane === h.paneId).at(-1);
        const asking = card && !card.settled && card.promptState !== 'unknown';
        return { ...h, state: !daemon || !isCurrentPromptObservation(bots, promptRound) ? 'unknown' : !p ? 'closed' : asking ? 'needs-you' : (p.turn === 'working' && p.stalledForMs > 0) ? 'stuck' : (p.producing || p.turn === 'working') ? 'working' : 'idle', title: p?.title || p?.project || null, liveAt: Number(p?.updatedAt) || Date.parse(p?.updatedAt) || null, live: (p?.sessionAuthority && p.sessionViewV2?.now && !p.sessionViewV2.now.stale ? String(p.sessionViewV2.now.label || '') : '') || null, task: p?.task || null };
      });
    }
    // The item ledger owns bot requests; transcript turns include harness reminders and omit older items.
    if (view) { try { view.asks = botAsksFromItems(itemsView({ source: `bot:${view.bot.id}`, includeClosed: true }).items); } catch { view.asks = []; } }
    if (view) view.requirements = requirementsFor(`bot:${view.bot.id}`);
    if (view) view.tryNow = tryNowItems(itemsView({ source: `bot:${view.bot.id}`, includeClosed: true }).items);
    // Noam 2026-10-23: the per-item list sits under a finished reply's Details toggle, not in its text.
    if (view) { try { view.details = replyDetails(view.messages, itemsView({ source: `bot:${view.bot.id}`, includeClosed: true }).items); } catch { view.details = {}; } }
    if (view) view.messages = projectBotArtifacts(bots.read(view.bot.id), view.messages);
    // The task cards in the chat show only what the record has: start and finish times and the bot's stored check, if any.
    if (view) { try { view.taskCards = taskCardFacts(bots.read(view.bot.id)?.helperEvents); } catch { view.taskCards = {}; } }
    return json(res, view ? 200 : 404, view || { error: 'That bot no longer exists.' });
  }
  // A bot's Activity (TF-098): what it and its terminal agents did, who approved it. Record only.
  if (url.pathname === '/api/bot/activity' && req.method === 'GET') {
    let view = null;
    try { view = bots.activity(url.searchParams.get('id'), { only: url.searchParams.get('only') === 'approval' ? 'approval' : null, receipts: (() => { try { return JSON.parse(fs.readFileSync(choiceReceipts.file, 'utf8')) || {}; } catch { return choiceReceipts.records; } })() }); } catch { view = null; }
    return json(res, view ? 200 : 404, view || { error: 'That bot no longer exists.' });
  }
  // A bot's memory card: entries it proposed wait here for the operator.
  if (url.pathname === '/api/bot/memory' && req.method === 'GET') {
    try { return json(res, 200, { entries: bots.memory(url.searchParams.get('id')).entries().filter((e) => e.status !== 'forgotten') }); }
    catch { return json(res, 404, { error: 'That bot no longer exists.' }); }
  }
  if (url.pathname === '/api/bot/memory' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    let result;
    try {
      const memory = bots.memory(body.id);
      result = body.action === 'approve' ? memory.approve(body.entryId, body.text)
        : body.action === 'forget' ? memory.forget(body.entryId)
          : body.action === 'add' ? memory.add({ text: body.text, kind: body.kind })
            : { error: 'Unknown memory action.' };
    } catch (error) { result = { error: error.message || 'That did not work.' }; }
    return json(res, result.error ? 400 : 200, result);
  }
  // Noam removes a request from a bot's or terminal's list himself (2026-10-20). The agent then
  // sees it as dropped; the number stays, so its other marks still land right.
  // TF-102: Noam's items by project and topic (phone and desktop; read only).
  if (url.pathname === '/api/bots/helper-observation' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 2048); } catch { return json(res, 400, { error: 'Invalid observation request.' }); }
    const current = await currentPanes({ fresh: true });
    if (!current.daemon) return json(res, 503, { error: 'The live terminal connection is unavailable; no linkage changed.' });
    const result = linkObservedHelper(body, { items: loadRequirementLedger().items, panes: current.panes, bots });
    return json(res, result.ok ? 200 : 409, result);
  }
  if (url.pathname === '/api/requirements' && req.method === 'GET') {
    try {
      const view = itemsView({ project: url.searchParams.get('project') || null, topic: url.searchParams.get('topic') || null, source: url.searchParams.get('source') || null, includeClosed: url.searchParams.get('closed') === '1' });
      const items = url.searchParams.get('dashboard') === '1'
        ? view.items
        : view.items.slice(0, 300);
      return json(res, 200, { items, escalations: view.escalations.slice(-20) });
    } catch (error) { return json(res, 500, { error: error.message || 'The list could not be read.' }); }
  }
  // Noam's own verdict on a request an agent marked ready: "works" closes it as his confirmation, "broken"
  // reopens it so the owner sees it again (2026-10-27: ten "ready" items sat unchecked, "a disconnect between
  // what I ask and what I get"). His tap in the signed-in app is his genuine word, recorded as such.
  if (url.pathname === '/api/ask/verdict' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req, 2048); } catch { body = {}; }
    maintenanceAdmission.assertCurrent(req);
    const id = /^R-\d+$/.test(String(body.id || '')) ? String(body.id) : null;
    const works = body.verdict === 'works';
    if (!id || (!works && body.verdict !== 'broken')) return json(res, 400, { error: 'Which request, and does it work?' });
    try {
      const item = loadRequirementLedger().items.get(id);
      if (!item) return json(res, 404, { error: 'That request is not in the list.' });
      const msgId = `tap-${Date.now().toString(36)}-${id}`;
      const at = Date.now();
      recordOwnerWords({ id: msgId, at, botId: 'app', bot: 'TermControl', text: `[Noam tapped "${works ? 'Works for me' : 'Still not fixed'}" on ${id}]` });
      const events = works
        ? [{ e: 'status', id, status: 'done', by: 'noam', ownerMsg: msgId }, { e: 'lock', id, by: 'noam', ownerMsg: msgId }]
        : [...(item.locked ? [{ e: 'unlock', id, by: 'noam' }] : []), { e: 'status', id, status: 'partial', note: 'Noam tapped "Still not fixed"', open: ['Noam says this is still not fixed on his screen'], by: 'noam', ownerMsg: msgId }];
      recordRequirement(events);
      return json(res, 200, { ok: true, status: works ? 'done' : 'partial' });
    } catch (error) { return json(res, 500, { error: error.message || 'That did not save.' }); }
  }
  // Noam clears (or undoes clearing) requests from the right panel: his own tap in the signed-in app, recorded as his word, never silent.
  if (url.pathname === '/api/ask/clear' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req, 4096); } catch { body = {}; }
    maintenanceAdmission.assertCurrent(req);
    const ids = validIds(body.ids);
    if (!ids) return json(res, 400, { error: 'Which requests?' });
    try {
      const undo = body.undo === true, msgId = `tap-${Date.now().toString(36)}-clear`;
      recordOwnerWords({ id: msgId, at: Date.now(), botId: 'app', bot: 'TermControl', text: `[Noam tapped "${undo ? 'Undo clear' : 'Clear'}" on ${ids.join(', ')}]` });
      recordRequirement(clearEvents(ids, { ownerMsg: msgId, undo }));
      return json(res, 200, { ok: true, ids, status: undo ? 'new' : 'dropped' });
    } catch (error) { return json(res, 500, { error: error.message || 'That did not save.' }); }
  }
  // Noam taps "let an agent sort the old ones": the bot reviews them and the ones it does not keep are cleared when it answers (R-21477).
  if (url.pathname === '/api/ask/sort' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req, 16384); } catch { body = {}; }
    maintenanceAdmission.assertCurrent(req);
    const ids = validIds(body.ids), botId = String(body.botId || '');
    if (!ids || !botId || !bots.read(botId)) return json(res, 400, { error: 'Which requests, and for which bot?' });
    try {
      const ledger = loadRequirementLedger({ dir: bots.reqDir() });
      const rows = ids.map((id) => ledger.items.get(id)).filter(Boolean).map((it) => ({ id: it.id, text: it.words, at: it.at }));
      const sent = bots.sortRequests(botId, rows);
      return json(res, sent.ok ? 200 : 400, sent.ok ? { ok: true, ids: rows.map((r) => r.id) } : { error: sent.error || 'That did not send.' });
    } catch (error) { return json(res, 500, { error: error.message || 'That did not save.' }); }
  }
  if (url.pathname === '/api/asks/dismiss' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req, 1024); } catch { body = {}; }
    maintenanceAdmission.assertCurrent(req);
    const n = Number(body.n);
    if (!Number.isInteger(n) || n < 1) return json(res, 400, { error: 'Which request?' });
    let file = null;
    if (body.bot) { const raw = bots.read(String(body.bot)); file = raw?.sessions?.claude?.started ? claudeTranscript(raw.cwd, raw.sessions.claude.id) : null; }
    else if (body.pane) { const pane = (await currentPanes()).panes.find((p) => p.id === String(body.pane)); file = pane ? adapterFor(pane)?.transcriptPath(pane) : null; }
    if (!file || !String(file).endsWith('.jsonl')) return json(res, 404, { error: 'That conversation has no request list.' });
    dismissAsk(file, n);
    // The ledger is the one record of his requests: a dismissal closes the exact items there too.
    // Terminal transcripts tag items with their own path; bot-chat numbering does not map, so only that case.
    const dropped = body.bot ? 0 : dropDismissedAsk(file, n);
    return json(res, 200, { ok: true, dropped });
  }
  if (url.pathname === '/api/bot/readiness' && req.method === 'GET') {
    const id = url.searchParams.get('id');
    if (!/^[a-f0-9]{12}$/.test(id || '')) return json(res, 400, { error: 'Provide one exact bot id.' });
    return json(res, 200, bots.coordinationReadiness(id));
  }
  // Explicit authenticated agent management, with no human-message capability.
  if (url.pathname === '/api/bot/agent-task' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    const result = bots.agentTask(body);
    return result.ok ? json(res, 200, { ok: true, botId: body.id, sendId: body.sendId, messageId: result.messageId, repeated: result.repeated })
      : json(res, 409, { ok: false, code: result.code || 'agent-task-refused' });
  }
  // Same authenticated control-session and cross-site boundary as owner sends,
  // with fixed agent provenance and no answer, scope or owner-word capability.
  if (['/api/bot/coordination-report-review','/api/bot/coordination-report-recover'].includes(url.pathname) && req.method === 'POST') {
    let body;
    try { body=await readJson(req,8192); } catch (error) { return json(res,error.code||400,{error:'Invalid report request.'}); }
    const result=url.pathname.endsWith('-review') ? bots.reviewCoordinationReport(body) : bots.recoverCoordinationReport(body);
    return json(res,result.ok?200:409,result);
  }
  if (url.pathname === '/api/bot/coordinate' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    if (!body || Array.isArray(body) || Object.keys(body).some(key => !['id', 'text', 'sendId', 'expected', 'requestIds'].includes(key))
      || !body.expected || Array.isArray(body.expected) || Object.keys(body.expected).length !== 4
      || typeof body.expected.ownerMessageId !== 'string' || !body.expected.ownerMessageId
      || typeof body.expected.generationId !== 'string' || !body.expected.generationId || body.expected.provider !== 'codex' || body.expected.requireIdle !== true
      || !/^[0-9a-f]{12}$/.test(body.id || '') || typeof body.text !== 'string' || !body.text.trim()
      || typeof body.sendId !== 'string' || !/^[\w-]{8,80}$/.test(body.sendId))
      return json(res, 400, { error: 'Provide only a bot id, coordination text and send identifier.' });
    try {
      const result = bots.send(body.id, body.text, { owner: false, from: { kind: 'agent', id: 'termfleet-repair', name: 'TermFleet repair' }, sendId: body.sendId, expected: body.expected, requestIds: body.requestIds });
      if (!result.ok || !result.message?.id) return json(res, 400, { error: 'Coordination was not accepted.', code: result.code || 'coordination-refused' });
      return json(res, 200, { ok: true, botId: body.id, messageId: result.message.id, sendId: body.sendId,
        repeated: result.repeated === true, queued: result.queued === true });
    } catch { return json(res, 503, { error: 'Coordination could not be confirmed.' }); }
  }
  if (url.pathname === '/api/bot/question/resolve' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    if (!body || Array.isArray(body) || Object.keys(body).some(key => !['id', 'questionId', 'resolution'].includes(key))
      || !/^[a-f0-9]{12}$/.test(body.id || '') || typeof body.questionId !== 'string' || !body.questionId || body.questionId.length > 100)
      return json(res, 400, { error: 'Invalid question resolution request.' });
    try {
      const result = bots.resolveQuestion(body.id, body.questionId, body.resolution,
        { requestId: randomUUID(), channel: 'authenticated-control' });
      return json(res, result.error ? 400 : 200, result);
    } catch { return json(res, 503, { error: 'Question resolution could not be confirmed.' }); }
  }
  // Noam 2026-10-31: "claude should be approved in termfleet". Only a signed-in owner request writes the grant.
  if (url.pathname === '/api/claude-approval') {
    if (req.method === 'POST') {
      let body;
      try { body = await readJson(req, 4 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
      const hours = Number(body?.hours);
      if (!Number.isFinite(hours) || hours < 0 || hours > 87600) return json(res, 400, { error: 'Hours must be between 0 and 87600.' });
      try { setClaudeOwnerGrant({ hours }); } catch { return json(res, 503, { error: 'The approval could not be saved.' }); }
    }
    const grant = readClaudeOwnerGrant();
    const status = providerLaunchStatus();
    // When the hold ends: the latest reset time among the windows that reached 85% and are still running (from Claude's own report).
    const holdUntil = Math.max(0, ...Object.values(status.quota?.latch?.windows || {}).map((w) => Number(w.resetAt) || 0).filter((t) => t > Date.now())) || null;
    return json(res, 200, { allowed: Boolean(grant), until: grant?.until || null, holdUntil, usage: status.quota?.reason || null, lastRefusal: status.recent.filter(entry => entry.outcome === 'denied').at(-1) || null });
  }
  if (['/api/bots', '/api/provider', '/api/bot/send', '/api/bot/update', '/api/bot/delete', '/api/bot/retract', '/api/bot/retry', '/api/bot/stop', '/api/bot/profile/accept', '/api/bot/profile/dismiss'].includes(url.pathname) && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    let result;
    try {
      result = url.pathname === '/api/bots' ? bots.create(body)
        : url.pathname === '/api/provider' ? bots.changeProvider(body.botId, body.provider)
        : url.pathname === '/api/bot/send' ? bots.send(body.id, body.text, { images: body.images, files: body.files, owner: true, answerTo: body.answerTo, questionAnswer: body.questionAnswer, replyTo: body.replyTo, replyMedia: body.replyMedia, listTo: body.listTo, choices: body.choices, sendId: body.sendId, scopeIntent: body.scopeIntent })
          : url.pathname === '/api/bot/update' ? bots.update(body.id, body)
            : url.pathname === '/api/bot/retry' ? bots.retry(body.id)
            : url.pathname === '/api/bot/stop' ? bots.stop(body.id)
            : url.pathname === '/api/bot/retract' ? bots.retract(body.id, body.msgId)
              : url.pathname === '/api/bot/profile/accept' ? bots.acceptProfile(body.id, body)
                : url.pathname === '/api/bot/profile/dismiss' ? bots.dismissProfile(body.id)
            : bots.remove(body.id);
    } catch (error) { result = { error: error.message || 'That did not work.' }; }
    return json(res, result.error ? 400 : 200, result);
  }

  // One inbox: every open question or permission request across the fleet, with
  // its choices, so they can be answered without opening each chat.
  if (url.pathname === '/api/inbox' && req.method === 'GET') {
    const { panes } = await currentPanes();
    const items = [];
    for (const pane of panes.filter((p) => p.attention || p.turn === 'waiting')) {
      const screen = visibleScreenOf(pane.id) ?? await screenOf(pane.id);
      const ask = pendingAsk(pane, { screen }) || screenPermissionAsk(pane, screen);
      items.push({
        pane: { id: pane.id, title: pane.title || pane.name || pane.project, project: pane.project, provider: pane.provider, color: pane.color, lastActiveAt: pane.lastActiveAt },
        ask: ask ? { id: ask.id, kind: ask.kind, title: ask.title, header: ask.header, detail: ask.detail || '', options: ask.options || [], multiSelect: Boolean(ask.multiSelect), stage: ask.stage || null, checked: ask.checked || [], customText: ask.customText || '', questionIndex: ask.questionIndex ?? 0, questionCount: ask.questionCount ?? 1, questions: ask.questions || [], reviewAnswers: ask.reviewAnswers || [], customAnswerSupported: customAnswersVerified && pane.provider==='claude' && ask.kind==='question' && ask.stage!=='review' } : null,
        receipt: ask ? choiceReceipts.get(pane.id, ask.id) : null,
      });
    }
    // Oldest wait first: whoever has been waiting longest is answered first.
    items.sort((a, b) => (a.pane.lastActiveAt || 0) - (b.pane.lastActiveAt || 0));
    return json(res, 200, { items, version: appVersion() });
  }

  if (url.pathname === '/api/rooms' || url.pathname.startsWith('/api/rooms/') || url.pathname === '/api/room' || url.pathname.startsWith('/api/room/')) return handleRooms(req, res, url);

  // Urgent toggle + agents' CPU share (Noam 2026-10-22); the work is in priority.mjs.
  if (await handlePriority(req, res, url, json)) return;

  if (url.pathname.startsWith('/api/sleep')) {
    let body = {};
    if (req.method === 'POST') {
      let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 4096) return json(res, 413, { error: 'Request too large.' }); }
      maintenanceAdmission.assertCurrent(req);
      try { body = raw ? JSON.parse(raw) : {}; } catch { return json(res, 400, { error: 'Invalid request.' }); }
    }
    if (url.pathname === '/api/sleep' && req.method === 'GET') {
      const { panes } = await currentPanes();
      const table = processTable();
      const why = Object.fromEntries(panes.filter((p) => !p.sleeping).map((p) => [p.id, sleepVerdict(p, { visitedAt: lastVisitAt, processes: (x) => workProcesses(x.pid, table) })]));
      return json(res, 200, { settings: readSettings(), sleeping: listSleeping(), awakeBecause: why });
    }
    if (url.pathname === '/api/sleep/settings' && req.method === 'POST') return json(res, 200, { settings: writeSettings(undefined, body) });
    const id = String(body.pane || '');
    if (!id.startsWith('terminal-')) return json(res, 400, { error: 'That is not a terminal.' });
    if (url.pathname === '/api/sleep/keep-awake' && req.method === 'POST') return json(res, 200, { ok: true, keepAwake: setKeepAwake(id, Boolean(body.on)) });
    if (url.pathname === '/api/sleep/wake' && req.method === 'POST') {
      const r = await wakePane(id, { ask: daemonAsk });
      return json(res, r.ok ? 200 : 502, r.ok ? r : { error: r.error });
    }
    return json(res, 404, { error: 'Not found' });
  }

  // Sidebar folders and the Archive, per owner (list-folders.mjs).
  if (url.pathname === '/api/list-folders') {
    if (req.method === 'GET') return json(res, 200, listFolders.read(currentUser(req).id));
    if (req.method === 'POST') {
      let raw='';for await (const chunk of req){raw+=chunk;if(raw.length>4096)return json(res,413,{error:'Request too large.'});}
      maintenanceAdmission.assertCurrent(req);
      let body;try{body=JSON.parse(raw);}catch{return json(res,400,{error:'Invalid change.'});}
      try{return json(res,200,listFolders.apply(currentUser(req).id,body));}catch(error){return json(res,400,{error:error.message || 'That did not work.'});}
    }
  }
  // Phone usage trace (S2.37): which screen and control he used, so built items can close from normal use. Controls only, never message text.
  if (url.pathname === '/api/usage' && req.method === 'POST') {
    let raw='';for await (const chunk of req){raw+=chunk;if(raw.length>512)return json(res,413,{error:'Request too large.'});}
    let body;try{body=JSON.parse(raw);}catch{return json(res,400,{error:'Invalid usage.'});}
    const clean=(v)=>String(v||'').replace(/[^A-Za-z0-9_#:./ -]/g,'').slice(0,60);
    try{fs.appendFileSync(path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(),'.config','termcontrol'),'phone-usage.jsonl'),JSON.stringify({at:Date.now(),user:String(currentUser(req).id||'').slice(0,8),screen:clean(body?.screen),control:clean(body?.control),width:Number(body?.width)||0})+'\n');return json(res,200,{ok:true});}catch{return json(res,503,{error:'Usage could not be saved.'});}
  }
  if (url.pathname === '/api/visit' && req.method === 'POST') {
    let raw='';for await (const chunk of req){raw+=chunk;if(raw.length>1024)return json(res,413,{error:'Request too large.'});}
    maintenanceAdmission.assertCurrent(req);
    let body;try{body=JSON.parse(raw);}catch{return json(res,400,{error:'Invalid visit.'});}
    // Opening a sleeping terminal on the phone wakes it; its conversation shows meanwhile.
    if (sleepMarked(String(body?.pane || ''))) await wakePane(String(body.pane), { ask: daemonAsk }).catch(() => {});
    const {panes}=await currentPanes();if(!panes.some(p=>p.id===body.pane))return json(res,409,{error:'That conversation is no longer available.'});
    try{return json(res,200,{ok:true,lastUsedAt:visits.record(currentUser(req).id,body.pane)});}catch{return json(res,503,{error:'Recent conversation history could not be saved.'});}
  }

  if (url.pathname === '/api/prefs') {
    if (req.method === 'PUT' || req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 32768) return json(res, 413, { error: 'Request too large.' }); }
      maintenanceAdmission.assertCurrent(req);
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch { return json(res, 400, { error: 'bad request' }); }

        if (body.move && (body.direction === 'up' || body.direction === 'down')) {
          const { panes } = await currentPanes();
          maintenanceAdmission.assertCurrent(req);
          const order = moveInOrder(panes, readPrefs().order, body.move, body.direction);
          return json(res, 200, writePrefs({ view: 'manual', order }));
        }
        return json(res, 200, writePrefs(body));

    }
    return json(res, 200, readPrefs());
  }

  if (url.pathname === '/api/desk' && req.method === 'GET') {
    const { panes } = await currentPanes();
    const pane = panes.find(p => p.id === url.searchParams.get('pane'));
    return json(res, pane ? 200 : 404, pane ? readDesk(pane) : {error:'That terminal has been closed.'});
  }

  // A picture, GIF or video an agent names in its answer shows right in the chat (Noam 2026-10-24).
  const withMedia = (feed) => ({ ...feed, events: (feed.events || []).map((e) => { if (e.kind !== 'assistant' || !e.text) return e; const shown = findMedia(e.text); return shown.media.length ? { ...e, text: shown.text, media: shown.media } : e; }) });
  if (url.pathname === '/api/feed') {
    const id = url.searchParams.get('pane');
    const limit = Math.min(Number(url.searchParams.get('limit') || 60), 200);
    const { panes } = await currentPanes();
    const pane = panes.find((p) => p.id === id);
    if (!pane) return json(res, 404, { error: 'That terminal has been closed.' });
    const screen = visibleScreenOf(pane.id) ?? await screenOf(pane.id);
    const transcriptAsk = pendingAsk(pane, { screen });
    const ask = transcriptAsk || screenPermissionAsk(pane, screen);
    return json(res, 200, {
      pane,
      version: appVersion(),
      live: pane.live,
      producing: pane.producing,
      ask: ask ? { ...ask, screen, customAnswerSupported: Boolean(ask.async) || (customAnswersVerified && pane.provider==='claude' && ask.stage!=='review') } : null,
      desk: Boolean(deskRoot(pane)),
      answerReceipt: ask ? choiceReceipts.get(pane.id, ask.id) : null,
      questionResults: questionResults(pane),
      asks: asksForTranscript(adapterFor(pane)?.transcriptPath(pane)),
      ...withMedia(readFeed(pane, { limit })),
    });
  }

  if(url.pathname==='/api/provider-policy' && req.method==='GET')return json(res,200,providerLaunchStatus());

  if(url.pathname==='/api/projects' && req.method==='GET'){
    if(!projectLaunchReady(projectLaunchCapabilityPath()))return json(res,404,{error:'Open the updated TermFleet app to enable the global project picker.',capabilityVersion:1});
    return json(res,200,{projects:projectCatalog(readWorkspace()),providers:PROJECT_PROVIDERS,ready:true,capabilityVersion:2});
  }

  // Start a new agent in a project folder the fleet already knows. It appears
  // as a normal visible card in TermFleet; nothing existing is touched.
  if (url.pathname === '/api/spawn' && req.method === 'POST') {
    let raw='';for await (const chunk of req){raw+=chunk;if(raw.length>16384)return json(res,413,{error:'Request too large.'});}
    maintenanceAdmission.assertCurrent(req);
    let body;try{body=JSON.parse(raw);}catch{return json(res,400,{error:'Invalid request.'});}
    const provider=PROJECT_PROVIDERS.some(p=>p.id===body.provider)?body.provider:null;
    const task=typeof body.task==='string'?body.task.trim():'';
    if(!provider)return json(res,400,{error:'Choose an available agent provider.'});
    if(!task)return json(res,400,{error:'Say what the new agent should do.'});
    try{assertProviderLaunch(provider,{surface:'web-spawn'});}catch(error){return json(res,403,{error:error.message,code:error.code,auditId:error.auditId});}
    let project,legacy;
    if(body.projectId===undefined && typeof body.project==='string'){
      if(!['claude','codex'].includes(provider))return json(res,400,{error:'Choose Claude or Codex for an existing project group.'});
      const workspace=readWorkspace(),{reachable,byId}=await liveness();
      if(!reachable)return json(res,503,{error:'TermFleet is unavailable. Check the app before starting another agent.'});
      // Map ownership and daemon liveness are enough for this legacy route;
      // provider process environment discovery is unnecessary here.
      const panes=reconcileLivePanes(listPanes({maxAgeMs:null,workspace}),byId,workspace,new Map());
      try{legacy=legacyProjectChoice(panes,workspace,body.project);}catch(error){return json(res,409,{error:error.message});}
    }else{
      try{project=resolveProject(readWorkspace(),body.projectId);}catch(error){return json(res,409,{error:error.message});}
      if(!projectLaunchReady(projectLaunchCapabilityPath()))return json(res,409,{error:'Open the updated TermFleet app before starting project agents.'});
    }
    const {execFile}=await import('node:child_process');
    maintenanceAdmission.assertCurrent(req);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-spawn-'));const file=path.join(dir,'task.md');
    fs.writeFileSync(file,task,{mode:0o600});
    const args=legacy?spawnArgs(legacy,provider,file):projectLaunchArgs(project,provider,file);
    return new Promise((resolve, reject) => {
      execFile('termfleet-child',args,{timeout:60000},(err,stdout,stderr)=>{
      try {
      fs.rmSync(dir,{recursive:true,force:true});
      let out={};try{out=JSON.parse(stdout);}catch{}
      if(err){
        const known={
          'provider-unavailable':'The selected agent is not available in TermFleet.',
          'unknown-project':'That project is no longer available. Refresh the list.',
          'project-changed':'That project changed. Refresh and review it again.',
          'duplicate-request':'This launch has already been handled. Check TermFleet.',
          'start-failed':'The terminal was created but the agent did not start. Check TermFleet before retrying.',
        };
        return json(res,502,{error:known[out.reason] || (stderr||err.message||'Could not start the agent.').toString().slice(0,300),uncertain:Boolean(out.childPaneId) || !out.reason});
      }
      if(out.ok!==true || !out.childPaneId)return json(res,502,{error:'The new terminal was not confirmed. Check TermFleet before retrying.',uncertain:true});
      return json(res,200,{ok:true,childPaneId:out.childPaneId});
      } catch (error) { reject(error); } finally { resolve(); }
      });
    });
  }

  // Close a terminal card (Noam 2026-10-20), after he confirmed it in the page. The
  // TermFleet app closes it exactly as the card's X does; nothing here kills a process.
  // "Close this bot": what it is running, then close only what Noam ticked.
  if (['/api/bot-batch/preview','/api/bot-batch/execute','/api/bot-batch/cancel'].includes(url.pathname) && req.method === 'POST') {
    let body;try { body=await readJson(req,16*1024); } catch(error) { return json(res,error.code || 400,{error:error.message}); }
    const result=url.pathname.endsWith('/preview') ? await botBatch.preview(body.ids,body.action)
      : url.pathname.endsWith('/execute') ? await botBatch.execute(body.token,{confirmManager:body.confirmManager===true}) : botBatch.cancel(body.token);
    return json(res,result.ok ? 200 : 409,result);
  }
  if (url.pathname === '/api/bot-close' && (req.method === 'GET' || req.method === 'POST')) {
    const botId = req.method === 'GET' ? url.searchParams.get('bot') : null;
    let body = {};
    if (req.method === 'POST') { try { body = await readJson(req, 16 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); } }
    const id = botId || body.bot;
    const bot = bots.list().find((b) => b.id === id);
    if (!bot) return json(res, 404, { error: 'That bot no longer exists.' });
    const plan = await currentBotClosePlan(bot);
    if (req.method === 'GET') return json(res, 200, plan);
    const result = await closeBotItems({ botId: bot.id, ids: Array.isArray(body.items) ? body.items.map(String) : [], plan, bots, routines, requestClose });
    return json(res, 200, result);
  }

  if ((url.pathname === '/api/bot-remove' || url.pathname === '/api/bot/restore') && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 4 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    if (url.pathname === '/api/bot/restore') { const r = bots.restore(body.id); return json(res, r.ok ? 200 : 409, r); }
    const bot = bots.list().find((b) => b.id === body.bot);
    if (!bot) return json(res, 404, { error: 'That bot no longer exists.' });
    const plan = await currentBotClosePlan(bot);
    const result = await removeBot({ bot, plan, bots, routines, requestClose, confirmManager: body.confirmManager === true });
    return json(res, result.ok ? 200 : 409, result);
  }

  // "Clean up idle terminals" (Noam 2026-10-22): GET lists what is safe to close and why the
  // rest stays; POST closes the ticked ones after a fresh look, never one that became unsafe.
  if (url.pathname === '/api/cleanup' && (req.method === 'GET' || req.method === 'POST')) {
    let body = {};
    if (req.method === 'POST') { try { body = await readJson(req, 64 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); } }
    const plan = await idleCleanupPlan();
    if (req.method === 'GET') return json(res, 200, { offer: plan.offer, keep: plan.keep, checkedAt: plan.checkedAt });
    const result = await closeIdleTerminals({ ids: Array.isArray(body.items) ? body.items : [], plan, requestClose, by: `phone:cleanup:${currentUser(req).id}` });
    return json(res, 200, result);
  }

  if (url.pathname === '/api/close' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 4 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    const { panes } = await currentPanes();
    if (!panes.some((p) => p.id === body.pane)) return json(res, 404, { error: 'That terminal is no longer open.' });
    const result = await requestClose(body.pane, { by: `phone:${currentUser(req).id}` });
    return json(res, result.ok ? 200 : result.uncertain ? 202 : 409, result);
  }

  if (url.pathname === '/api/send' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 12 * 1024 * 1024) return json(res, 413, { error: 'Request too large.' }); }
    maintenanceAdmission.assertCurrent(req);
      let payload = {};
      try { payload = JSON.parse(raw || '{}'); } catch { return json(res, 400, { error: 'bad request' }); }
      const { panes, daemon } = await currentPanes();
      if (!daemon) return json(res, 503, { error: 'The terminal connection is unavailable. Your answer was not sent.', notSent: true });
      const pane = panes.find((p) => p.id === payload.pane);
      if (!pane) {
        retireTerminalPrompt(bots, payload.pane, payload.askId);
        return json(res, 404, { error: 'That terminal has been closed.', stale: true, notSent: true });
      }

      if (payload.key) {
        const result = await sendKey(pane, payload.key);
        return json(res, result.error ? 400 : 200, result);
      }

      if (payload.choice || typeof payload.answer === 'string') {
        if(typeof payload.answer==='string' && !customAnswersVerified && !pendingAsk(pane, { screen: '' })?.async)return json(res,409,{error:'Custom answers are disabled until this terminal form has been verified. Use its choices or the terminal.',notSent:true});
        const existing = choiceReceipts.get(pane.id, payload.askId);
        const answer = payload.choice || payload.answer;
        if (existing && existing.state !== 'not-sent' && !payload.multi) {
          const result = await choiceReceipts.send(pane.id, payload.askId, answer, () => {throw new Error('Unreachable');});
          return json(res, result.error ? 409 : 200, result);
        }
        // Re-read immediately before injecting a key. A phone can keep an old
        // prompt visible after the terminal has moved on or asked a new one.
        const current = await currentPanes({ fresh: true });
        if (!current.daemon) return json(res, 503, { error: 'The terminal connection is unavailable. Your answer was not sent.', notSent: true });
        const fresh = current.panes.find((candidate) => candidate.id === payload.pane);
        const visible = fresh ? visibleScreenOf(fresh.id) : null;
        const live = fresh ? await liveScreenOf(fresh.id) : null;
        const freshScreen = fresh ? live ?? visible ?? '' : '';
        const freshAsk = fresh && (pendingAsk(fresh, { screen: freshScreen }) || screenPermissionAsk(fresh, freshScreen));
        if (fresh && !String(live ?? '').trim()) return json(res, 503, { error: 'The current terminal question could not be verified. Your answer was not sent.', notSent: true });
        if (!fresh || !freshAsk || freshAsk.id !== payload.askId) retireTerminalPrompt(bots, payload.pane, payload.askId);
        // Vendor/status records can outlive their approval and leave the same
        // card over a draft or shell. They never authorize a key by themselves.
        // Require the same permission parsed from the daemon's current screen,
        // including status fallbacks without a vendor timestamp or tool ID.
        if (fresh?.provider === 'claude' && freshAsk?.kind === 'permission' && freshAsk?.id === payload.askId && screenPermissionAsk(fresh, live)?.id !== freshAsk.id) {
          return json(res, 409, { error: 'This permission is not verified on the current terminal screen. Your answer was not sent; check the terminal.', notSent: true });
        }
        // A typed answer whose question is gone (answered at the PC, or withdrawn) still
        // reaches the agent, as a normal message. If another question is open instead, it
        // is refused and the page keeps the draft.
        if (fresh && !freshAsk && typeof payload.answer === 'string') {
          const result = await sendOnce(`answer-${payload.pane}-${payload.askId}`, payload.answer, () => sendToPane(fresh, payload.answer), {scope:fresh.id});
          return json(res, result.error && !result.busy ? 400 : 200, { ...result, sentAsMessage: true });
        }
        if (fresh && freshAsk && freshAsk.id !== payload.askId && typeof payload.answer === 'string') {
          return json(res, 409, { error: 'A different question is open in that terminal now. Your draft is kept; answer the new question first.', notSent: true });
        }
        if (!fresh || !freshAsk || freshAsk.id !== payload.askId || (payload.choice && payload.choice !== 'submit-multi' && !matchesAsk(freshAsk, payload.askId, payload.choice)) || (typeof payload.answer==='string' && (freshAsk.kind!=='question' || freshAsk.stage==='review'))) {
          // The card is out of date: say so, and hand the page the prompt open now (if any) so it can follow it.
          return json(res, 409, { error: 'That question or permission request is no longer active. Refresh and check the terminal again.', stale: true, ...(fresh && freshAsk ? { current: { id: freshAsk.id, kind: freshAsk.kind, title: freshAsk.title, options: (freshAsk.options || []).map((o) => o.key) } } : {}) });
        }
        const adapter = adapterFor(fresh);
        // The screen a typed answer is checked against: the desktop's copy while it shows
        // the question, else the live terminal drawn here (the desktop stops updating cards
        // that are off screen, and sometimes writes no terminal text at all).
        const questionScreenFn = async (options) => {
          const desk = visibleScreenOf(fresh.id, options);
          if (desk && showsQuestion(desk)) return desk;
          return (await liveScreenOf(fresh.id)) ?? desk ?? '';
        };
        // TermFleet stops refreshing the visible text of a terminal scrolled off the
        // desktop map while still stamping it as observed. When that copy lacks the
        // question, accept the daemon's live bottom rows only if they show this exact
        // question inside an open selection menu.
        const squash = (text) => String(text || '').replace(/[\u2500-\u257f\s]+/g,'');
        const showsQuestion = (text) => squash(text).includes(squash(freshAsk.title));
        let questionScreen = visible;
        if (freshAsk.kind === 'question' && !showsQuestion(visible)) {
          const live = await liveScreenOf(fresh.id) ?? await screenOf(fresh.id);
          if (showsQuestion(live) && /❯\s*1\.|Enter to select|Esc to cancel/.test(live)) questionScreen = live;
        }
        if (freshAsk.kind === 'question' && freshAsk.multiSelect && freshAsk.stage !== 'review' && fresh.provider === 'claude') {
          // Pick-several: ticks and typed text change the open form without answering it,
          // so they skip the one-answer receipt; only Submit is recorded as the answer.
          if (questionScreen===null || !showsQuestion(questionScreen)) return json(res,409,{error:'This question is not visible in TermFleet right now. Check the terminal before answering.',notSent:true});
          const screenFn = questionScreenFn;
          if (payload.choice === 'submit-multi') {
            // The whole pick from a card (chat, Needs you, bot chat): ticks, own answer, Submit, once.
            const whole = Array.isArray(payload.choices);
            if (whole && typeof payload.customText === 'string' && !customAnswersVerified && payload.customText.trim()) return json(res,409,{error:'Custom answers are disabled until this terminal form has been verified. Use its choices or the terminal.',notSent:true});
            const result = await choiceReceipts.send(fresh.id, freshAsk.id, 'submit', () => whole
              ? answerMultiChoice(fresh, freshAsk, { choices: payload.choices.slice(0, 9), customText: String(payload.customText || '').slice(0, 2000) }, { screen: screenFn })
              : submitMultiChoice(fresh, freshAsk, { screen: screenFn }));
            return json(res, result.error ? 400 : 200, result);
          }
          const result = typeof payload.answer === 'string'
            ? await sendCustomAnswer(fresh, freshAsk, payload.answer, { screen: screenFn })
            : await toggleMultiChoice(fresh, freshAsk, payload.choice, { screen: screenFn });
          return json(res, result.error ? 400 : 200, result);
        }
        // Noam R-26071/R-26082 (10 Nov, Freelance Desk helper): a question the agent asks without stopping has no form on the terminal
        // screen, so a tapped choice was refused with a technical message and never reached the agent.
        // It is answered by his next message in that conversation: the chosen words go there as his message, once, with a receipt.
        if (freshAsk.kind === 'question' && freshAsk.async) {
          const words = asyncAnswerText(freshAsk, payload);
          if (!words) return json(res, 409, { error: 'That choice is not on the question any more. Your answer was not sent.', notSent: true });
          const result = await sendOnce(`answer-${payload.pane}-${payload.askId}`, words, () => sendToPane(fresh, words), {scope:fresh.id});
          return json(res, result.error && !result.busy ? 400 : 200, { ...result, sentAsMessage: true });
        }
        if (freshAsk.kind === 'question' && (questionScreen===null || freshAsk.multiSelect || !showsQuestion(questionScreen))) return json(res,409,{error:'This question is not open on the terminal screen right now, so your answer was not sent. Open the terminal to answer it.',notSent:true});
        const result = await choiceReceipts.send(fresh.id, freshAsk.id, answer, () => typeof payload.answer==='string'
          ? sendCustomAnswer(fresh, freshAsk, payload.answer, {screen:questionScreenFn})
          : freshAsk.screenChoice ? answerScreenChoice(fresh, freshAsk, payload.choice)
          : answerPrompt(fresh, payload.choice, adapter?.approval, freshAsk.stage==='review'?'question-submit':freshAsk.kind));
        return json(res, result.error ? 400 : 200, result);
      }

      if (!String(payload.text ?? '').trim()) return json(res, 400, { error: 'Nothing to send.', notSent: true });

      const screen = await screenOf(pane.id);
      const active = pendingAsk(pane, {screen}) || screenPermissionAsk(pane,screen);
      if (active) return json(res,409,{error:'A question is open. Use its choices or Write my answer so your reply reaches the right field.'});

      const result = await sendOnce(payload.sendId, payload.text, () => sendToPane(pane, payload.text, { force: Boolean(payload.force) }), {scope:pane.id});
      return json(res, result.error && !result.busy ? 400 : 200, result);
  }

  // The owner's own "heard -> correct" list for dictation, shared by PC and phone.
  if (url.pathname === '/api/word-fixes') {
    if (req.method === 'GET') return json(res, 200, { fixes: readWordFixes() });
    if (req.method === 'POST' || req.method === 'DELETE') {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 4096) return json(res, 413, { error: 'Request too large.' }); }
      maintenanceAdmission.assertCurrent(req);
      let body; try { body = JSON.parse(raw || '{}'); } catch { return json(res, 400, { error: 'bad request' }); }
      try {
        const result = req.method === 'POST' ? addWordFix(body.heard, body.correct) : removeWordFix(body.heard);
        return json(res, result.error ? 400 : 200, result);
      } catch { return json(res, 503, { error: 'The word list could not be saved.' }); }
    }
    return json(res, 405, { error: 'Method not allowed.' });
  }

  // Start cold loading while recording; no clip or text is accepted here.
  // This is only a hint: the eventual clip still selects its actual language.
  if (url.pathname === '/api/transcribe/timings' && req.method === 'GET') {
    return json(res, 200, { timings: recentTranscriptionTimings() });
  }
  if (url.pathname === '/api/transcribe/prepare' && req.method === 'POST') {
    const language = ['he', 'en'].includes(url.searchParams.get('lang')) ? url.searchParams.get('lang') : null;
    try { return json(res, 200, await prepareTranscriber({ language })); }
    catch { return json(res, 503, { prepared: false }); }
  }

  // Dictation: a recorded clip in, text out. Hebrew and English are told apart
  // automatically; everything runs on this machine.
  if (url.pathname === '/api/transcribe' && req.method === 'POST') {
    const received = performance.now();
    let audio;
    try { audio = await readBody(req, MAX_AUDIO_BYTES); } catch { return json(res, 413, { error: 'That recording is too long.' }); }
    maintenanceAdmission.assertCurrent(req);
    const uploadMs = Math.round((performance.now() - received) * 10) / 10;
    const lang = ['he', 'en'].includes(url.searchParams.get('lang')) ? url.searchParams.get('lang') : null;
    try {
      const fixes = readWordFixes();
      const { text: heard, language, seconds, timings: stages } = await transcribe(audio, { language: lang, uploadMs, hint: wordFixHint(fixes) });
      const own = applyWordFixes(heard, fixes);   // his own list first: it wins, and "fixed" counts it
      const { text } = applyEnglishTerms(own.text);   // Hebrew dictation keeps English words in English
      const { changed } = own;
      const timings = { ...stages, uploadMs, requestMs: Math.round((performance.now() - received) * 10) / 10 };
      speechTimingHeader(res, timings);
      return json(res, 200, { text, language, seconds, fixed: changed, timings });
    } catch (error) {
      const timings = { ...error.timings, uploadMs, requestMs: Math.round((performance.now() - received) * 10) / 10 };
      speechTimingHeader(res, timings);
      if (error.statusCode === 503) res.setHeader('Retry-After', '2');
      return json(res, error.statusCode === 503 ? 503 : 502, { error: error.message || 'Could not turn that into text.', timings });
    }
  }

  if (url.pathname === '/api/upload' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return json(res, 413, { error: 'That image is too large.' });
    }
    maintenanceAdmission.assertCurrent(req);
    const file = firstFile(body, req.headers['content-type']);
    if (!file) return json(res, 400, { error: 'No image was received.' });

    // kind=file: any file dropped or attached in a bot chat, kept under its own name.
    const saved = url.searchParams.get('kind') === 'file' ? saveFile(file) : saveImage(file);
    if (saved.error) return json(res, 400, saved);
    return json(res, 200, { path: saved.path, bytes: saved.bytes, name: file.name });
  }

  if (url.pathname === '/api/commands') {
    const id = url.searchParams.get('pane');
    const { panes } = await currentPanes();
    const pane = panes.find((p) => p.id === id);
    if (!pane) return json(res, 404, { error: 'That terminal has been closed.' });
    // Ask the agent what it offers, then merge with what is on disk.
    await probeCommands(pane, {
      ask: async (request) => {
        const r = await requestDaemon(request, defaultDaemonSocket());
        if (!r || r.ok !== true) throw new Error('refused');
        return r.value;
      },
      screenOf,
    }).catch(() => {});
    return json(res, 200, { provider: pane.provider, commands: commandsFor(pane.provider) });
  }

  if (url.pathname === '/api/files') {
    const id = url.searchParams.get('pane');
    const query = url.searchParams.get('q') || '';
    const { panes } = await currentPanes();
    const pane = panes.find((p) => p.id === id);
    if (!pane) return json(res, 404, { error: 'That terminal has been closed.' });
    const files = await filesIn(pane.cwd);
    return json(res, 200, { cwd: pane.cwd, files: matchFiles(files, query), total: files.length });
  }

  if (url.pathname === '/api/screen') {
    const id = url.searchParams.get('pane');
    const { panes } = await currentPanes();
    const pane = panes.find((p) => p.id === id);
    if (!pane) return json(res, 404, { error: 'That terminal has been closed.' });
    const liveScreen = await screenOf(pane.id);
    const screen = (liveScreen && liveScreen.trim()) ? liveScreen : (visibleScreenOf(pane.id) || `${pane.project}${pane.task ? ` — ${pane.task}` : ''}`);
    return json(res, 200, { screen, project: pane.project });
  }

  // The PC app shows this page inside a frame that drops "open in a new tab", so a link
  // clicked there opens in the PC's own browser (Noam: "ללחוץ על זה לא פותח את הלינקים").
  // Only from this machine itself, and only a web address or a picture this page may show.
  if (url.pathname === '/api/open-link' && req.method === 'POST') {
    if (!isLocalRecoveryRequest(req, url)) return json(res, 403, { error: 'Links open on the PC only from the PC app.' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 8192) return json(res, 413, { error: 'too long' }); }
    maintenanceAdmission.assertCurrent(req);
    let target = '';
    try { target = String(JSON.parse(body).url || ''); } catch {}
    const picture = target.startsWith('/api/local-image?') ? resolveLocalImage(new URL(target, 'http://x').searchParams.get('path')) : null;
    let open = picture?.file || (target.startsWith('/view/') ? resolveView(target.split(/[?#]/)[0])?.file : '') || '';
    if (!open) { try { const u = new URL(target); if (u.protocol === 'http:' || u.protocol === 'https:') open = u.href; } catch {} }
    if (!open) return json(res, 400, { error: 'That is not a link that can be opened.' });
    const child = spawn('xdg-open', [open], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return json(res, 200, { ok: true });
  }

  // A screenshot path in an agent's message opens as the picture (signed-in only).
  // A picture file copied on the PC and pasted with Ctrl+V in the PC app may also come
  // from the data drives, since the person pasting already has it in hand.
  if (url.pathname === '/api/local-image' && req.method === 'GET') {
    const pastedOnPc = url.searchParams.get('paste') === '1' && isLocalRecoveryRequest(req, url);
    const image = resolveLocalImage(url.searchParams.get('path'), pastedOnPc ? { roots: PASTE_ROOTS() } : undefined);
    if (!image) return json(res, 404, { error: 'That picture is not available.' });
    res.writeHead(200, { 'content-type': image.type, 'content-length': image.size, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    return fs.createReadStream(image.file).pipe(res);
  }

  // Files dragged from the PC's file manager onto a chat in the PC app arrive only as
  // their addresses (text/uri-list); the page asks for the file here. Only from the PC.
  if (url.pathname === '/api/local-file' && req.method === 'GET') {
    if (!isLocalRecoveryRequest(req, url)) return json(res, 403, { error: 'Only from the PC app.' });
    const found = resolveLocalFile(url.searchParams.get('path'), { roots: PASTE_ROOTS() });
    if (found?.error) return json(res, 413, found);
    if (!found) return json(res, 404, { error: 'That file is not available.' });
    res.writeHead(200, { 'content-type': found.type, 'content-length': found.size, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'attachment' });
    return fs.createReadStream(found.file).pipe(res);
  }

  // Ctrl+V of picture files copied on the PC: the engine hides their addresses from the
  // page, so the page asks here. Only from the PC itself.
  if (url.pathname === '/api/clipboard-files' && req.method === 'GET') {
    if (!isLocalRecoveryRequest(req, url)) return json(res, 403, { error: 'Only from the PC app.' });
    return json(res, 200, { paths: await readCopiedPictureFiles() });
  }

  if (url.pathname === '/api/live') {
    return liveSessionIds()
      .then((ids) => json(res, 200, { live: [...ids] }))
      .catch((e) => json(res, 200, { live: [], error: String(e.message || e) }));
  }

  if (url.pathname === '/' || url.pathname === '/index.html') return serveStatic(res, 'index.html');
  if (url.pathname.startsWith('/app/')) return serveStatic(res, url.pathname.slice(5));

  return json(res, 404, { error: 'not found' });
};

// Requests still being answered. A restart waits for these (event streams are
// long-lived and are told to reconnect instead), so a deploy never cuts a reply.
let inFlight = 0;
const streams = new Set();
let stopping = false, draining = false;

// One bad request must never take the bridge down for everyone.
const server = http.createServer((req, res) => {
  // Refuse new admission before any route (including reads with side effects)
  // or stream/accounting registration. Already accepted requests still finish.
  if (stopping) {
    res.setHeader('connection', 'close');
    res.setHeader('cache-control', 'no-store');
    return json(res, 503, { code: 'server_stopping', error: 'Server is shutting down. This request was not accepted.' });
  }
  if (!maintenanceAdmission.admit(req)) {
    res.setHeader('connection','close');
    return json(res,503,maintenanceRefusal());
  }
  const stream = req.url?.startsWith('/api/session-events');
  if (stream) { streams.add(res); res.on('close', () => streams.delete(res)); }
  else { inFlight++; res.on('close', () => { inFlight--; }); }
  handle(req, res).catch((error) => {
    if (error?.maintenanceAdmission) { if (!res.headersSent) json(res,503,maintenanceRefusal()); else res.end(); return; }
    console.error('bridge request failed:', error?.message || error);
    if (!res.headersSent) json(res, 500, { error: 'Something went wrong on your machine.' });
    else res.end();
  }).finally(() => maintenanceAdmission.finish(req));
});

// Liveness needs two looks to know whether output moved, so the bridge takes
// them continuously rather than only when the phone asks. Without this the
// fleet shows nothing as live for the first few seconds after you open it.
setInterval(() => { liveness().catch(() => {}); }, 3000).unref?.();
// A throwaway terminal proves start, typing, reading and closing end to end (canary.mjs). Test copies skip it.
const canaryDir = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config/termcontrol');
if (!process.env.TC_CONFIG_DIR && process.env.TC_NO_CANARY !== '1') {
  const runCanary = () => {if(automatic.paused)return;return checkCanary({ dir: canaryDir, notify: (note) => push.notify(note).catch((error) => console.error('[canary push]', error.message)) }).catch((error) => console.error('[canary]', error.message));};
  automaticTimeout(runCanary, 2 * 60_000, 'canary-start');
  automaticInterval(runCanary, CANARY_EVERY_MS, 'canary');
}
// Workspace membership includes dead cards deliberately omitted from the live list.
// Test copies can inspect health, but must never change the operator's terminals.
const terminalHealth = createTerminalHealth({
  file: path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config/termcontrol'), 'terminal-health.json'),
  snapshot: async () => {
    const workspace = readWorkspace();
    const { reachable, byId } = await liveness();
    if (reachable) withSleepingLives(byId);
    const { starters } = helperRoles(bots.list().map((bot) => {
      let helpers = bot.helpers || [];
      try { helpers = JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id), 'helpers.json'), 'utf8')); } catch { /* summary fallback */ }
      return { ...bot, helpers };
    }));
    const live = new Map((await fleetPanes({ workspace })).map((pane) => [pane.id, pane]));
    const panes = healthPanes(workspace, listPanes({ maxAgeMs: null, workspace }), starters)
      .map((pane) => ({ ...pane, ...(live.get(pane.id) || {}) }));
    return { reachable, byId, panes, agents: agentsByPane({ fresh: true }) };
  },
  activity: lastActivity,
  recover: automatic.guard((pane) => recoverTerminal(pane, { ask: automatic.guard((request) => requestDaemon(request, defaultDaemonSocket()), { label: 'terminal-recover-daemon-request', reference: { pane_id: pane.id } }) }), (pane) => ({ label: 'terminal-recover', reference: { pane_id: pane.id } })),
  retire: automatic.guard((pane) => requestClose(pane.id, { by: 'terminal-health' }), (pane) => ({ label: 'terminal-retire', reference: { pane_id: pane.id } })),
  log: (pane, evidence) => logEvent(pane.id, pane.bot?.name || null, pane.provider, 'stall', { healthRecovery: evidence }),
});
if (!process.env.TC_CONFIG_DIR && process.env.TC_NO_TERMINAL_HEALTH !== '1') {
  automaticInterval(() => terminalHealth.sweep({ repair: true }), HEALTH_INTERVAL_MS, 'terminal-health');
}
// Requests per terminal for the desktop app's side panel (see asks-sidecar.mjs).
const writeAsksSidecars = createAsksSidecarWriter({ asksOf: (pane) => asksForTranscript(adapterFor(pane)?.transcriptPath(pane)) });
setInterval(async () => {
  try {
    const snapshot = await currentPanes();
    writeAsksSidecars(snapshot.panes);
    // An unreachable daemon is not evidence that every terminal closed.
    if (snapshot.daemon) {
      const { starters } = helperRoles(bots.list().map((bot) => {
        let helpers = bot.helpers || [];
        try { helpers = JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id), 'helpers.json'), 'utf8')); } catch { /* use summary */ }
        return { ...bot, helpers };
      }));
      observeEvents(snapshot.panes.map((pane) => ({ ...pane, bot_name: starters.get(pane.id)?.name || null })));
    }
  } catch (error) { console.error('[asks sidecar / agent events]', error.message); }
}, 4000).unref?.();
liveness().catch(() => {});

// Read back this capability and the exact loaded PID before using SIGUSR2.
// The old process has no handler: sending that signal to it would terminate it.
async function pauseAutomaticWork({timeoutMs=10000}={}) {
  maintenanceAdmission.seal();
  const marker=automatic.persistPause();
  if(!marker.ok)return maintenanceDrain={registered_work_settled:false,restart_boundary_proven:false,error:marker.error};
  automatic.beginDrain();
  await bots.closeDown({maxMs:0}); // save original queues; never cancel/replay a running reply
  const observed=await automatic.drain({timeoutMs});
  const bot_sides=[...bots.sides.values()].filter(side=>side.busy).length;
  return maintenanceDrain={registered_callbacks_finished:observed.settled,
    registered_work_settled:false, // aggregate jobs can hide child outcomes; callback completion is not receipt settlement
    delivery_receipts_settled:observed.settled,
    outcome_coverage:'individual held/room/routine deliveries; other automatic effects partial',bot_replies:bots.running.size,bot_sides,
    restart_boundary_proven:false, // registered work is not a claim about uninstrumented/external work
    active:observed.active,retained:observed.retained};
}
process.on('SIGUSR2',()=>{pauseAutomaticWork().then(result=>console.log('[maintenance drain]',JSON.stringify(result)))
  .catch(()=>console.error('[maintenance drain] did not settle; original work retained'));});

/**
 * A restart (deploy, or the memory guard below) is invisible to the phone: stop
 * taking new connections, tell open event streams to reconnect in a second, let
 * every in-flight reply finish (up to 10 s), then exit. systemd starts the new
 * bridge and the phone reconnects on its own.
 */
async function shutdownGracefully(reason, { exitCode = 0, graceMs = 10000 } = {}) {
  if (stopping || draining) return;
  draining = true;   // still accepting his messages: bots.closing stops new runs, so they queue (Noam 2 Nov: no refused messages during a restart)
  siteConsentHost?.close(); // revoke exact pending consent on any process replacement
  automatic.beginDrain();
  await trialIntegration.close().catch(() => console.error('[trial] cleanup unconfirmed; retained ownership requires reconciliation'));
  console.log(`[bridge] stopping (${reason}); ${inFlight} request(s) in flight, ${streams.size} stream(s) open`);
  // Bot replies finish first (the phone keeps working meanwhile); new ones wait for the new bridge.
  if (bots.running.size) console.log(`[bridge] waiting for ${bots.running.size} bot repl${bots.running.size === 1 ? 'y' : 'ies'} to finish`);
  const { unfinished } = await bots.closeDown({ maxMs: Number(process.env.TC_RESTART_WAIT_MS) || 5 * 60 * 1000 });
  if (unfinished.length) console.log(`[bridge] ${unfinished.length} bot reply still running; it is re-run after the restart`);
  stopping = true;   // only now is new admission refused
  for (const id of bots.queues.keys()) bots.saveQueue(id);
  server.close();
  for (const res of streams) { try { res.write('retry: 1000\n\n'); res.end(); } catch { /* already gone */ } }
  const deadline = Date.now() + graceMs;
  while (inFlight > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  server.closeIdleConnections?.();
  process.exit(exitCode);
}
process.on('SIGTERM', () => { shutdownGracefully('SIGTERM'); });
process.on('SIGINT', () => { shutdownGracefully('SIGINT'); });

// Memory guard: a bridge past the limit twice in a row restarts itself through the
// same gentle path (systemd brings it straight back). Default 1.5 GB.
const MEMORY_LIMIT_MB = Number(process.env.TC_MEMORY_LIMIT_MB) || 1536;
let overLimit = 0;
setInterval(() => {
  const mb = process.memoryUsage().rss / 1048576;
  overLimit = mb > MEMORY_LIMIT_MB ? overLimit + 1 : 0;
  if (overLimit >= 2) shutdownGracefully(`memory ${Math.round(mb)} MB over ${MEMORY_LIMIT_MB} MB`, { exitCode: 75 });
}, 30000).unref?.();

// "Waiting for you" (Noam 2026-10-20): everything waiting on him from every bot and terminal,
// kept fresh here; the page reads /api/waiting. Notifications (phone + desktop) only from the
// live service: tests and copies set TC_CONFIG_DIR.
let waitingNow = [];
const notifyWaiting = !process.env.TC_CONFIG_DIR && process.env.TC_NO_WAITING_NOTIFY !== '1'
  ? createWaitingNotifier({ file: path.join(os.homedir(), '.config', 'termcontrol', 'waiting-seen.json'), push: (note) => push.notify(note), canNotify: () => !automatic.paused })
  : null;
let waitingBusy = false;
// Until the first look a fresh bridge knows nothing; it must not answer "nothing waits" (TF-099).
let waitingLooked = false;
// The desktop app's side list reads the same list from its status folder (Noam: "this must be
// reachable on the computer too"), written only when it changes.
let waitingWritten = '';
function writeWaitingSidecar(items) {
  const body = JSON.stringify({ items: items.map(({ key, kind, source, who, what, todo, go }) => ({ key, kind, source, who, what, todo, go })) });
  if (body === waitingWritten) return;
  try {
    const file = path.join(defaultAsksDir(), 'waiting-for-you.json'), tmp = `${file}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, body, { mode: 0o600 }); fs.renameSync(tmp, file);
    waitingWritten = body;
  } catch (error) { console.error('[waiting sidecar]', error.message); }
}
async function refreshWaiting() {
  if (waitingBusy) return waitingNow;
  waitingBusy = true;
  try {
    const { panes, daemon } = await currentPanes();
    const byId = new Map(panes.map((p) => [p.id, p]));
    const asksOf = ({ kind, id }) => {
      if (kind === 'terminal') return asksForTranscript(adapterFor(byId.get(id))?.transcriptPath(byId.get(id)));
      const raw = bots.read(id);
      return raw?.sessions?.claude?.started ? asksForTranscript(claudeTranscript(raw.cwd, raw.sessions.claude.id), `bot:${id}`) : null;
    };
    waitingNow = collectWaiting({ panes, bots: bots.list(), asksOf, daemon, previous: waitingNow });
    if (daemon !== false) waitingLooked = true;
    if (notifyWaiting) { await notifyWaiting(waitingNow); writeWaitingSidecar(waitingNow); }
  } catch (error) { console.error('[waiting]', error.message); } finally { waitingBusy = false; }
  return waitingNow;
}
setInterval(refreshWaiting, 5000).unref?.();
setTimeout(refreshWaiting, 1500).unref?.();

// Dock icon counts (Noam 2026-10-20): bots unread in orange, terminals waiting for him in
// blue, as two small dots (Noam's pick). TC_NO_DOCK_ICON=1 turns it off. Live service only:
// tests and copies set TC_CONFIG_DIR and never touch the launcher.
if (!process.env.TC_CONFIG_DIR && process.env.TC_NO_DOCK_ICON !== '1') {
  const updateDock = createDockIcon();
  let dockBusy = false;
  const dockTick = async () => {
    if (dockBusy) return;
    dockBusy = true;
    try {
      const unread = bots.list().filter((b) => !b.hidden).reduce((n, b) => n + (Number(b.unread) || 0), 0);   // ready-to-try items wait quietly in the list, no dot (Noam 2026-10-20)
      const { panes } = await currentPanes();
      await updateDock(unread, panes.filter((p) => p.attention).length);   // a real question or approval, not a finished turn
    } catch (error) { console.error('[dock]', error.message); } finally { dockBusy = false; }
  };
  setInterval(dockTick, 5000).unref?.();
  setTimeout(dockTick, 2000).unref?.();
}

// The phone reaches us through a tunnel that keeps idle connections for about 90 s. Node
// closes them after 5 s, so a request sent after a slow photo upload went down a closed
// connection and was reset ("I can't send the message", Noam 2026-10-20). Outlast the tunnel.
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;

server.listen(PORT, HOST, () => {
  console.log(`TermControl bridge on http://${HOST}:${PORT}`);
  if (HOST === '127.0.0.1') console.log('(set TC_HOST=0.0.0.0 to open it from your phone on the same network)');
});

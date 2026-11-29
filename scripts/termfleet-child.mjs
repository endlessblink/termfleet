#!/usr/bin/env node
// FEATURE-64: start another agent instance as a real, visible TermFleet terminal.
// Works from inside a TermFleet pane (becomes a child of that pane) and from
// anywhere else (becomes a top-level instance). Never use tmux/Konsole for this.
//
//   termfleet-child spawn --provider claude --task "Write tests for the export dialog"
//   termfleet-child spawn --provider claude --task-file prompt.md --cwd DIR
//   termfleet-child spawn --provider claude --dropoff HANDOFF.md [--cwd DIR]
//   termfleet-child status      (is the app running and listening?)
//
// The request is dropped into the app's child-requests folder; the app opens the
// terminal and writes a result that this command prints as JSON (pane id etc).
import './lib/turn-env-apply.mjs'; // S2.95: this turn's values, before anything reads the environment
import { spawn as launch, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { paneSidecarPath, statusDir } from "./lib/agent-status-paths.mjs";
import { ancestors, argv as procArgv, isProviderProcess } from "./lib/single-chat-owner.mjs";
import { resolveCodexPaneId } from "./lib/codex-pane-owner.mjs";
import { HELPER_TASK_PREFIX } from "../termcontrol/bridge/requirements.mjs";
import { findTranscript } from "./lib/handoff-user-words.mjs";
import { enumerateSessionSourceJournals } from './lib/session-event-journal.mjs';
import { createHandoffCapsule, handoffTask, capsuleFreshness } from "./lib/handoff-capsule.mjs";
import { checkBotTask, botTaskContext } from "./lib/bot-workflow-preflight.mjs";
import { memoryGuard } from "./lib/spawn-guards.mjs";
import { explainTaskRoute, explainProviderRoute } from "./lib/task-router.mjs";
import { assertProviderLaunch } from "./lib/provider-launch-policy.mjs";
import { resolveBotCaller } from './lib/bot-caller.mjs';
import { askStart, settleStart, START_ENTRY_ENV } from './lib/start-door.mjs';
import { prepareScopedChild } from './lib/scoped-child-transport.mjs';
import { observeStarter, publishStartedRequest, settleStarter, observeChildRun } from './lib/helper-starter.mjs';

const VERSION = "2.0.0";
const PROVIDERS = ["claude", "codex", "opencode", "shell"];
const LISTENER_FRESH_MS = 8_000;
const INLINE_TASK_LIMIT = 1_500;
const USAGE = `termfleet-child ${VERSION} - start an agent instance as a visible TermFleet terminal

usage:
  termfleet-child spawn [--provider <${PROVIDERS.join("|")}>] (--task "<text>" | --task-file FILE | --dropoff FILE)
                        [--goal "<one plain sentence>"] [--title "<card title>"] [--model sonnet|haiku|opus] [--project-id ID | --near PROJECT_DIR] [--separate | --replace] [--allow-thin] [--allow-no-words] [--cwd DIR] [--bot REGISTRY_ID] [--timeout SECONDS] [--no-start-app]
  (no --provider: a new terminal starts in Codex; Claude requires a separately verified owner exception)
  From an agent or bot, a helper needs --provider and --why "<how hard the task is and why this agent>": nothing is chosen for you.
  termfleet-child status
  termfleet-child --help | --version

Inside a TermFleet pane the new terminal is linked as that pane's child. Elsewhere it
is a top-level instance. Long prompts: use --task-file (not argv).
--goal is the one plain sentence the card shows as the helper's Goal (else the brief's "# heading").
HELPER (you keep running, a new card is added): --task / --task-file.
HANDOVER (your own card is replaced by a fresh instance): --dropoff <your HANDOFF.md>.
A handover always continues in the same agent you are (Codex stays Codex, Claude stays Claude).
Registered bot checkouts are checked automatically before launch; --bot selects an explicit reference.
--scope-reservation FILE uses only a current host-authorized native scoped helper; it never falls back to an ordinary terminal.
BOT_WORKFLOW_CHECKER and BOT_REGISTRY_PATH configure a fleet installed elsewhere.`;

// Noam 12 Nov 2026 (R-27345, R-27346): "outside agents shouldnt automatically open only codex - they should ask which
// to open and decide on the correct complexity of the task to decide which model", "intelligently"; then his button
// answer "The starting agent". What the starter is told when it has not chosen.
export const CHOICE_HELP = [
  'nothing was started. You are starting a helper, so you choose its agent; nothing is chosen for you.',
  'Judge how hard the task is, then run this again with:',
  '  --provider codex|claude --why "<one line: how hard the task is and why this agent>"   (for Claude also --model haiku|sonnet|opus)',
  'Guide: routine, mechanical or well-specified work (builds, tests, clear fixes) goes to Codex.',
  'Pick Claude only when the job needs complex reasoning, a design decision or handling a conversation; it uses',
  "Noam's limited Claude allowance (haiku for lookups, sonnet for ordinary changes, opus for the hardest work).",
  'Do not default to the agent you are.',
].join('\n');

/** The starter's choice, kept so it can be read later: who chose which agent for what, and why. */
function recordChoice(entry) {
  try {
    mkdirSync(dataRoot(), { recursive: true, mode: 0o700 });
    appendFileSync(join(dataRoot(), 'agent-choices.jsonl'), `${JSON.stringify({ at: Date.now(), ...entry })}\n`, { mode: 0o600 });
  } catch { /* the start itself does not depend on the record */ }
}

let nested = false; // this command is a step of termfleet-team start, which says what became of it
/** The app's own answer, kept as the entry's answer when this command was the whole start. */
function settleFromApp(text) {
  if (nested) return;
  let made = {}; try { made = JSON.parse(text); } catch { /* unreadable */ }
  if (made.ok === true) settleStart('started', { pane: made.childPaneId }); else settleStart('refused', { reason: made.detail || made.reason || 'The app did not confirm a new terminal. Check the map before starting again.' });
}
function fail(message, code = 1) {
  settleStart('refused', { reason: message });
  // A preflight rejection must remain actionable when this CLI is used through pipes.
  writeSync(2, `termfleet-child: ${message}\n`);
  process.exit(code);
}

const BOOLEAN_FLAGS = new Set(["no-start-app", "separate", "replace", "allow-thin", "allow-no-words", "json"]);

const THIN_HANDOFF_CHARS = 1500;
/** A file missing more than this many expected parts is a briefing, not a handoff. */
const HANDOVER_MAX_GAPS = 3;
/** What a successor needs to not lose context; a missing one is warned about, not fatal. */
const HANDOFF_PARTS = [
  ["original request", /request|asked|said|words/i],
  ["done / evidence", /done|evidence|verified|result/i],
  ["files touched", /files?|uncommitted|commit/i],
  ["decisions / rejected approaches", /decision|rejected|decided|why/i],
  ["next steps", /next step|open|todo|remaining/i],
  ["first command", /first command|start with|run first/i],
];

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    const key = rest[i];
    if (!key.startsWith("--")) fail(`unexpected argument "${key}"\n${USAGE}`);
    if (BOOLEAN_FLAGS.has(key.slice(2))) {
      options[key.slice(2)] = true;
      continue;
    }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith("--")) fail(`${key} needs a value\n${USAGE}`);
    options[key.slice(2)] = value;
    i += 1;
  }
  return { command, options };
}

function dataRoot(env = process.env) {
  const dataHome = env.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
  return join(dataHome, "terminal-workspace");
}

export function childRequestsDir(env = process.env) {
  return join(dataRoot(env), "child-requests");
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function listenerAgeMs(dir) {
  try {
    return Date.now() - Number(readFileSync(join(dir, ".listener"), "utf8"));
  } catch {
    return Infinity;
  }
}

/** Age of the app process's own intake heartbeat (S2.41): fresh means the backend can start simple requests even while the window is closed or loading. */
export function intakeHeartbeatAgeMs(dir) {
  try {
    return Date.now() - Number(JSON.parse(readFileSync(join(dir, ".intake-heartbeat"), "utf8")).updatedAt);
  } catch {
    return Infinity;
  }
}

/** A start request the app process takes by itself (mirror of classify() in child_intake.rs): a plain helper in a folder, no handover, project launch or near. */
export function backendCanStart({ handover, projectId, near, replace, cwd }) {
  return !handover && !projectId && !near && replace !== true && typeof cwd === "string" && cwd.startsWith("/");
}

/** True when a TermFleet desktop window process (not this CLI, not the daemon) runs. */
function appProcessRunning() {
  const ps = spawnSync("ps", ["-eo", "args"], { encoding: "utf8" });
  return (ps.stdout ?? "")
    .split("\n")
    .some((line) => /\/termfleet( |$)/.test(line) && !/--terminal-workspace-daemon|termfleet-child/.test(line));
}

function startApp() {
  const launcher = join(homedir(), ".local", "bin", "termfleet-desktop");
  if (!existsSync(launcher)) return false;
  // The approved launcher: keeps the shared daemon, so no terminal is killed.
  const child = launch(launcher, ["--child"], { detached: true, stdio: "ignore" });
  child.unref();
  return true;
}

/** The window's own state (written from the moment it runs): { state: "loading"|"polling"|"failed", ageMs } or null for an older build or a closed window. */
export function windowState(dir) {
  try {
    const row = JSON.parse(readFileSync(join(dir, ".window-state"), "utf8"));
    const ageMs = Date.now() - Number(row.updatedAt);
    return ["loading", "polling", "failed"].includes(row.state) && Number.isFinite(ageMs) ? { state: row.state, ageMs, reason: typeof row.reason === "string" ? row.reason : null } : null;
  } catch {
    return null;
  }
}

/** Name the layer that is down instead of one vague "not listening". */
export function listenerVerdict(age, ws) {
  if (age < LISTENER_FRESH_MS) return "polling";
  if (ws && ws.ageMs < LISTENER_FRESH_MS) return ws.state === "loading" ? "window-loading" : ws.state === "failed" ? "poll-failing" : "window-alive-not-polling";
  return ws ? "window-gone" : "window-silent";
}

async function waitForListener(dir, seconds) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (listenerAgeMs(dir) < LISTENER_FRESH_MS) return true;
    await sleep(500);
  }
  return false;
}

/** Make sure the app is listening, or exit at once saying exactly why not. */
async function ensureListener(dir, allowStart, backendOk = false) {
  if (listenerAgeMs(dir) < LISTENER_FRESH_MS) return;
  // The app process itself takes simple requests: no healthy window needed.
  if (backendOk && intakeHeartbeatAgeMs(dir) < LISTENER_FRESH_MS) return;
  if (!appProcessRunning()) {
    if (!allowStart) fail("TermFleet is not running (and --no-start-app was given)", 3);
    if (!startApp()) fail("TermFleet is not running and its launcher (~/.local/bin/termfleet-desktop) was not found", 3);
    writeSync(2, "termfleet-child: TermFleet was not running; started it with the approved launcher...\n");
    if (await waitForListener(dir, 45)) return;
    fail("started TermFleet but its agent-request listener did not come up within 45s (open its window; board may still be loading)", 3);
  }
  // Running but silent: give one poll cycle, then say which layer is down instead of hanging or guessing.
  if (await waitForListener(dir, 4)) return;
  const verdict = listenerVerdict(listenerAgeMs(dir), windowState(dir));
  if (verdict === "window-loading") {
    writeSync(2, "termfleet-child: the TermFleet window is alive but still loading its workspace; waiting up to 120s for it to start polling...\n");
    if (await waitForListener(dir, 120)) return;
    fail("the TermFleet window stayed in 'loading' for 120s: it is alive but its workspace never finished loading, so no request was taken", 3);
  }
  if (verdict === "poll-failing") fail(`the TermFleet window is alive but its request poll is failing: ${windowState(dir)?.reason ?? "reason not reported"}; no request was sent`, 3);
  fail(
    "TermFleet is running but is not listening for agent requests. Either this installed build is older than agent-spawn support " +
      "(it needs a rebuilt release and an app relaunch), or the workspace is still loading, or the feature was switched off " +
      '(localStorage "termfleet.experimental.helperTerminals" = "0").',
    3,
  );
}

/** The one plain sentence the card shows as a stashed brief's Goal. */
function briefGoal(text, options) {
  const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 160) : "");
  const explicit = clean(options.goal);
  if (explicit) return explicit;
  const heading = /^#\s+(.+)$/m.exec(text);
  if (heading) return clean(heading[1]);
  return clean(options.title);
}

/** The existing private child-task store, shared by team start and child transport. */
export function stageChildTask(text) {
  const dir = join(dataRoot(), "child-tasks");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${HELPER_TASK_PREFIX}${randomUUID()}.md`);
  writeFileSync(file, text, { mode: 0o600 });
  return file;
}

function resolveTask(options) {
  const given = ["task", "task-file", "dropoff"].filter((key) => options[key] !== undefined);
  if (given.length !== 1) fail(`give exactly one of --task, --task-file, --dropoff\n${USAGE}`);
  const stash = (text, label, staged = null) => {
    // Long text never rides on a command line: the child reads it from a private file. A file already staged in that store is used
    // as it is (its exact path is what a receipt names: the send door's closed-card continue).
    const file = staged || stageChildTask(text);
    // A bare "Read <file>" pointer names no work, so the card had nothing to show as the
    // helper's Goal and fell back to the agent's own guess (report 2026-10-14). The goal
    // rides in front of the pointer, where the opening-request reader finds it.
    const goal = briefGoal(text, options);
    if (!goal) {
      writeSync(2, 'termfleet-child: warning: no --goal and no "# heading" in the brief, so the card will show no Goal. Pass --goal "<one plain sentence>".\n');
    }
    const pointer = `Read ${file} and carry out the instructions in it.`;
    return { task: goal ? `Goal: ${goal}\nFull instructions: ${pointer}` : pointer, title: label };
  };
  if (options.dropoff !== undefined) {
    const file = resolve(options.dropoff);
    if (!existsSync(file) || !statSync(file).isFile()) fail(`--dropoff file not found: ${file}`);
    // A thin handoff is how successors lose context (TF-069 request 5): refuse an
    // obviously empty one, and say which expected parts are missing from the rest.
    const text = readFileSync(file, "utf8");
    const gaps = HANDOFF_PARTS.filter(([, pattern]) => !pattern.test(text)).map(([name]) => name);
    if (text.trim().length < THIN_HANDOFF_CHARS && options["allow-thin"] !== true) {
      fail(
        `--dropoff ${file} is only ${text.trim().length} characters; a successor starts with nothing but this file. ` +
          `Write the full handoff (original request in the user's words, corrections, done + evidence, files touched, ` +
          `decisions, rejected approaches, open problems, next steps, first command) or pass --allow-thin.`,
        2,
      );
    }
    if (gaps.length > 0) {
      writeSync(2, `termfleet-child: warning: handoff has no section for: ${gaps.join(", ")}\n`);
    }
    // Only a real handoff of THIS instance replaces its card. A briefing for a helper
    // that merely arrived through --dropoff must never end the instance that asked.
    const handover = gaps.length <= HANDOVER_MAX_GAPS;
    if (!handover) {
      writeSync(2,
        "termfleet-child: this file does not read like a handoff of your own work, so it starts a HELPER and your own card stays. " +
          "For a helper use --task-file; use --dropoff only to hand your own work to a fresh instance.\n",
      );
    }
    return {
      task: handover
        ? `Read ${file}. It is a handoff from the previous instance: continue exactly where it left off. ` +
          `First confirm what you understood: quote Noam's newest messages (the last section of the file) and the first next step in full, and say which ONE thing you will do first. ` +
          `Do that first step before any side investigation; a failing test or odd finding on the way is a sub-step of it, never a replacement for it.`
        : `Read ${file} and carry out the instructions in it.`,
      title: handover ? `Continue from ${basename(file)}` : `Helper: ${basename(file)}`,
      handover,
      file,
    };
  }
  if (options["task-file"] !== undefined) {
    const file = resolve(options["task-file"]);
    if (!existsSync(file) || !statSync(file).isFile()) fail(`--task-file not found: ${file}`);
    const text = readFileSync(file, "utf8").trim();
    if (!text) fail("--task-file is empty");
    const store = join(dataRoot(), "child-tasks");
    const staged = dirname(file) === store && basename(file).startsWith(HELPER_TASK_PREFIX) && !lstatSync(file).isSymbolicLink() ? file : null;
    return stash(text, options.title ?? text.split("\n")[0].slice(0, 80), staged);
  }
  const text = options.task.trim();
  if (!text) fail("--task is empty");
  return text.length > INLINE_TASK_LIMIT
    ? stash(text, options.title ?? text.slice(0, 80))
    : { task: text, title: options.title };
}

/** Which agent is running in a TermFleet pane (from its status record), or undefined. */
export function callerProvider(paneId) {
  try {
    const record = JSON.parse(readFileSync(paneSidecarPath(paneId), "utf8"));
    return ["claude", "codex", "opencode"].includes(record?.provider) ? record.provider : undefined;
  } catch {
    return undefined;
  }
}

/** This Codex thread, then the thread that started it, and so on (a sub-agent has a parent in its session record). */
export function threadChain(threadId, home) {
  const chain = [];
  let id = threadId;
  while (id && !chain.includes(id) && chain.length < 6) {
    chain.push(id);
    let parent = "";
    try {
      const file = findTranscript({ provider: "codex", sessionId: id, home });
      const first = file ? readFileSync(file, "utf8").split("\n", 1)[0] : "";
      parent = String(JSON.parse(first)?.payload?.parent_thread_id ?? "");
    } catch {
      parent = "";
    }
    id = parent;
  }
  return chain;
}

/**
 * Who is calling: which agent, and which TermFleet card it runs in.
 *
 * A Claude command inherits TERMFLEET_PANE_ID from its terminal. Codex runs commands from
 * ONE shared background service (`codex app-server`), so a Codex command has no card id
 * (or a stale one from whichever terminal started the service). It does carry the chat's
 * own id (CODEX_THREAD_ID) and has a Codex process above it; the card is then looked up
 * from the chat-to-card record the Codex status hook keeps. Getting this wrong made a
 * Codex handover continue in Claude.
 */
export function resolveCaller(env = process.env, procRoot = "/proc", selfPid = process.pid, botOptions = {}) {
  const bot = resolveBotCaller(env, botOptions);
  if (bot) return bot;
  const envPane = env.TERMFLEET_PANE_ID?.trim() || "";
  const threadId = (env.CODEX_THREAD_ID ?? env.CODEX_SESSION_ID ?? "").trim();
  const underCodex = [...ancestors(procRoot, selfPid)].some((pid) => isProviderProcess("codex", procArgv(procRoot, pid)));
  if (threadId || underCodex) {
    let pane = "";
    try {
      const bindings = JSON.parse(readFileSync(join(statusDir(), "codex-chat-panes.json"), "utf8"));
      // A helper thread Codex starts inside a chat (review, sub-agent) has no card of its own:
      // its command belongs to the chat that started it, so walk up to the first bound chat.
      for (const id of threadChain(threadId)) {
        pane = String(bindings?.[id]?.paneId ?? "");
        if (pane) break;
      }
    } catch {
      /* no record yet */
    }
    if (!pane) {
      try {
        pane = resolveCodexPaneId({ envPaneId: envPane, conversationId: threadId, cwd: process.cwd(), selfPid, procRoot }) || "";
      } catch {
        pane = "";
      }
    }
    // A card another chat is bound to is not this chat's card. Falling through to the id the
    // command inherited from whichever terminal started the shared Codex service made a paper-bot
    // handover replace a showtime-bot card. Unknown beats wrong: the handover then refuses.
    if (pane && threadId) {
      try {
        const bindings = JSON.parse(readFileSync(join(statusDir(), "codex-chat-panes.json"), "utf8"));
        const mine = threadChain(threadId).some((id) => bindings?.[id]?.paneId === pane);
        const other = Object.entries(bindings).some(([id, value]) => value?.paneId === pane && id !== threadId);
        if (!mine && other) pane = "";
      } catch {
        /* no record: nothing to contradict the pane */
      }
    }
    return { provider: "codex", paneId: pane || undefined };
  }
  return { provider: envPane ? callerProvider(envPane) : undefined, paneId: envPane || undefined };
}

async function spawnScopedCommand(options, cwd) {
  const allowed = new Set(['scope-reservation', 'task', 'task-file', 'cwd', 'title', 'provider', 'timeout', 'no-start-app']);
  if (Object.keys(options).some(key => !allowed.has(key)) || (options.provider && options.provider !== 'codex')
    || Boolean(options.task) === Boolean(options['task-file'])) fail('scoped helpers require one exact task and the fixed Codex profile', 3);
  const task = options['task-file'] ? readFileSync(resolve(options['task-file']), 'utf8') : options.task;
  if (!task?.trim()) fail('scoped task is empty', 3);
  const timeoutSeconds = Number(options.timeout ?? 20);
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) fail('--timeout must be positive', 3);
  const memory = memoryGuard();
  if (!memory.ok) fail(`scoped helper held: ${memory.message}`, 4);
  const dir = childRequestsDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // This lane never starts an app or falls back to an ordinary terminal.
  await ensureListener(dir, false);
  let request;
  try { request = await prepareScopedChild({ reservationPath: resolve(options['scope-reservation']),
    caller: resolveBotCaller(), task, cwd, title: options.title }); }
  catch (error) { fail(error.message, 3); }
  const requestPath = join(dir, `${request.requestId}.request.json`), resultPath = join(dir, `${request.requestId}.result.json`);
  publishStartedRequest(request, observeStarter(resolveCaller()), dir);
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    if (existsSync(resultPath)) {
      const result = readFileSync(resultPath, 'utf8');
      const reply = JSON.parse(result);
      settleStarter(request.requestId, reply, { runtimeRunId: reply.ok ? await observeChildRun(reply.childPaneId, reply.runtimeRunId) : null });
      rmSync(resultPath);
      settleFromApp(result);
      writeSync(1, result + '\n');
      let ok = false;
      try { ok = JSON.parse(result).ok === true; } catch { /* malformed remains failed */ }
      process.exit(ok ? 0 : 3);
    }
    await sleep(250);
  }
  // An accepted native intent is never retried after uncertain publication.
  rmSync(requestPath, { force: true });
  fail('scoped helper result is uncertain; the durable intent is retained and must not be retried', 3);
}

async function spawnCommand(options) {
  const cwd = resolve(options.cwd ?? process.cwd());
  let botWorkflow;
  try {
    botWorkflow = checkBotTask({ cwd, bot: options.bot });
  } catch (error) {
    fail(error.message, 2);
  }
  // A bot's start goes through the one door (start-door.mjs); called by termfleet-team it is already that entry.
  const bot = resolveBotCaller();
  if (bot && options['project-id'] !== undefined && !['task', 'task-file', 'dropoff'].some(key => options[key] !== undefined)) {
    const args = ['start']; for (const [key, value] of Object.entries(options)) args.push(`--${key}`, ...(value === true ? [] : [String(value)]));
    process.exit(spawnSync(process.execPath, [fileURLToPath(new URL('./termfleet-team.mjs', import.meta.url)), ...args], { stdio: 'inherit' }).status ?? 1);
  }
  nested = Boolean(process.env[START_ENTRY_ENV]);
  const entry = bot ? askStart({ form: options.dropoff ? 'handover' : 'task', provider: typeof options.provider === 'string' ? options.provider : null, project: options['project-id'] || null, cwd, why: typeof options.why === 'string' ? options.why : null }) : null;
  if (entry?.refused) fail(`not started: ${entry.refused}`, 4);
  if (options['scope-reservation'] !== undefined) return spawnScopedCommand(options, cwd);
  const projectId=options["project-id"];
  if(projectId!==undefined && (!/^[A-Za-z0-9_-]{1,120}$/.test(projectId) || !options.cwd || options.near || options.replace || options.dropoff))fail("--project-id requires --cwd and a new task; it cannot inherit, replace or hand over a card",2);
  const caller = projectId ? {} : resolveCaller();
  const parentPaneId = caller.paneId;
  const { task: baseTask, title, handover, file: handoffFile } = resolveTask(options);
  let task = baseTask + botTaskContext(botWorkflow);
  let handoff;
  let retainedManifest;
  let provider = options.provider;
  // A handover continues in the SAME kind of agent: a Codex session that hits its limit
  // continues in Codex, a Claude session in Claude, whatever --provider was typed.
  if (handover && caller.provider && provider !== caller.provider) {
    if (provider) {
      writeSync(2, `termfleet-child: a handover continues in the same agent as you (${caller.provider}), not ${provider}.\n`);
    }
    provider = caller.provider;
  }
  // An agent or bot that starts a helper says which agent it picks and why (CHOICE_HELP). A service with no
  // judgement of its own (no agent behind the call) keeps the rule below. Handovers and project launches are not helpers.
  const startedByAgent = Boolean(parentPaneId || process.env.TERMFLEET_BOT_ID);
  if (startedByAgent && !handover && projectId === undefined) {
    const why = typeof options.why === "string" ? options.why.trim() : "";
    if (!provider || why.split(/\s+/).filter(Boolean).length < 3) fail(CHOICE_HELP, 2);
    recordChoice({ by: parentPaneId || `bot:${process.env.TERMFLEET_BOT_ID}`, provider, model: typeof options.model === "string" ? options.model : null, why: why.slice(0, 400), title: title || null });
    writeSync(2, `termfleet-child: ${provider}${typeof options.model === "string" ? ` (${options.model})` : ""} chosen by the starter: ${why.slice(0, 200)}\n`);
  }
  // Automatic work stays in Codex; task prose cannot authorize Claude.
  if (!provider && !handover) {
    const picked = explainProviderRoute(baseTask);
    provider = picked.provider;
    writeSync(2, `termfleet-child: ${provider} for this task (${picked.reasons.join("; ")}); explicit choices also pass launch policy.\n`);
  }
  if (!PROVIDERS.includes(provider)) fail(`--provider must be one of ${PROVIDERS.join(", ")}\n${USAGE}`);
  try { assertProviderLaunch(provider, { surface: handover ? 'child-handover' : 'child-spawn' }); }
  catch (error) { fail(error.message, 4); }
  // Claude helpers start on the model their task needs (Noam 2026-10-24: "קלוד מאבד טוקנים ... אין
  // routing למודלים זולים", "לא רוצה הארדקודינג!!!"): the task router reads the task text and picks
  // haiku (read-only), sonnet (ordinary changes) or opus (hard jobs). --model always wins.
  // A handover keeps the agent it continues (no default), so only a named --model changes it there.
  const routed = provider === "claude" && typeof options.model !== "string" && !handover ? explainTaskRoute(baseTask) : undefined;
  const model = provider !== "claude" ? undefined
    : typeof options.model === "string" ? options.model.trim()
    : routed?.model;
  if (routed) writeSync(2, `termfleet-child: model ${routed.model} for this task (${routed.reasons.slice(0, 3).join("; ")}); --model overrides.\n`);
  if (model !== undefined && !/^[a-z0-9][a-z0-9.\-\[\]]{0,60}$/i.test(model)) fail(`--model must be sonnet, haiku, opus or a Claude model name\n${USAGE}`);
  if (options.model !== undefined && provider !== "claude") writeSync(2, `termfleet-child: --model applies to Claude helpers only; ${provider} starts on its own default.\n`);
  // A new terminal is refused when memory is low; a handover only replaces the caller's own card.
  if (!handover) {
    const memory = memoryGuard();
    if (!memory.ok) {
      writeSync(2, `termfleet-child: warning: low memory, ${memory.freeGb.toFixed(1)} GB free (floor ${memory.minGb} GB).\n`);
      fail(`not started: ${memory.message}`, 4);
    }
  }
  if (!parentPaneId && !options.separate && (handover === true || options.replace === true)) {
    fail("cannot identify your TermFleet card; the handover was not started. Do NOT retry with --separate: it leaves your old card running and adds a second one. Do NOT stop either: keep working on your task right here in this terminal (TF-102: a failed handover used to halt the work until someone noticed). Mention in your final reply that the handover could not start.", 2);
  }
  if (handover && handoffFile) {
    let fromPane;
    try { fromPane = JSON.parse(readFileSync(paneSidecarPath(parentPaneId), "utf8"))?.sessionId; } catch {}
    const fromEnv = provider === "codex"
      ? (process.env.CODEX_THREAD_ID ?? process.env.CODEX_SESSION_ID ?? "").trim()
      : (process.env.CLAUDE_CODE_SESSION_ID ?? "").trim();
    try {
      const observedSources=await enumerateSessionSourceJournals({paneId:parentPaneId,provider,dir:statusDir()});
      const capsule = createHandoffCapsule({summaryPath:handoffFile,provider,observedSources,observedSourceDir:statusDir(),
        sessionIds:[fromEnv,fromPane],root:join(dataRoot(),"handoff-capsules"),parentPaneId});
      handoff = capsule.descriptor; retainedManifest = capsule.manifest;
      task = handoffTask(handoff) + botTaskContext(botWorkflow);
      writeSync(2, `termfleet-child: retained ${capsule.manifest.ownerCount} owner records in generation ${handoff.generation}; original handoff untouched.\n`);
    } catch(error) { fail(error.message,2); }
  }
  const timeoutSeconds = Number(options.timeout ?? 20);
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) fail("--timeout must be a positive number of seconds");

  const dir = childRequestsDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  await ensureListener(dir, !options["no-start-app"], backendCanStart({ handover, projectId, near: options.near, replace: options.replace, cwd }));

  const requestId = randomUUID();
  const requestPath = join(dir, `${requestId}.request.json`);
  const resultPath = join(dir, `${requestId}.result.json`);
  // Only a handover (--dropoff of a real handoff) takes over the calling terminal's
  // card; a helper (--task / --task-file) always adds a card and the caller keeps
  // running. --separate opts out of a handover, --replace asks for one explicitly.
  const replace = parentPaneId && !options.separate && (options.replace === true || handover === true) ? true : undefined;
  const near = options.near ? resolve(options.near) : undefined;
  // A v3 handoff always replaces the caller's own card; the app rejects any
  // other shape after it is queued, so refuse here with a reason instead.
  if (handoff && replace !== true) {
    fail("a handover replaces your own card, so it cannot be combined with --separate; use --task-file for a helper instead. The handover was not started.", 2);
  }
  if (handoff) {
    const freshness = capsuleFreshness(retainedManifest);
    if (!freshness.ok) fail(`handoff source changed before queue publication: ${freshness.reason}`,2);
  }
  // --resume <conversation>: the new card continues a finished helper's own conversation (its old card was closed). Codex only from
  // the send door; the terminal service checks that no live process holds that conversation.
  const resume = typeof options.resume === "string" && /^[0-9a-f-]{36}$/i.test(options.resume) && provider === "codex" && !handoff && !projectId ? options.resume : undefined;
  if (options.resume !== undefined && !resume) fail("--resume needs a Codex conversation id and a plain helper start.", 2);
  const request = { version: handoff ? 3 : projectId ? 2 : 1, kind: handoff ? "handoff" : undefined, handoff, requestId, parentPaneId, projectId, provider, ...(model ? { model } : {}), task, title, near, replace, cwd, ...(resume ? { resume } : {}), createdAt: Date.now() };
  // Write then rename, so the app never reads a half-written request.
  publishStartedRequest(request, observeStarter(resolveCaller()), dir);

  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    if (existsSync(resultPath)) {
      const text = readFileSync(resultPath, "utf8");
      const reply = JSON.parse(text);
      settleStarter(requestId, reply, { runtimeRunId: reply.ok ? await observeChildRun(reply.childPaneId, reply.runtimeRunId) : null });
      rmSync(resultPath, { force: true });
      settleFromApp(text);
      writeSync(1, `${text}\n`);
      let ok = false;
      try {
        ok = JSON.parse(text).ok === true;
      } catch {
        ok = false;
      }
      process.exit(ok ? 0 : 1);
    }
    await sleep(250);
  }
  // Nobody picked it up: withdraw it so it cannot open a terminal later by surprise.
  const withdrawn = existsSync(requestPath);
  rmSync(requestPath, { force: true });
  fail(
    withdrawn
      ? "the app was listening but did not take the request in time; the request was withdrawn"
      : "TermFleet took the request but did not report back in time; check the map for the new terminal",
    2,
  );
}

function statusCommand() {
  const dir = childRequestsDir();
  const age = listenerAgeMs(dir);
  const running = appProcessRunning();
  const listening = age < LISTENER_FRESH_MS;
  writeSync(1,
    `${JSON.stringify({ appRunning: running, listening, listenerAgeMs: Number.isFinite(age) ? age : null, layer: listenerVerdict(age, windowState(dir)), backendIntake: intakeHeartbeatAgeMs(dir) < LISTENER_FRESH_MS, insidePane: Boolean(process.env.TERMFLEET_PANE_ID) })}\n`,
  );
  process.exit(listening ? 0 : 3);
}

// Only run as a command; importing this file (tests) must not start the CLI. The command
// is usually started through a symlink, so compare real paths.
const startedAsCommand = (() => {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return true;
  }
})();

if (startedAsCommand) {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
    writeSync(1, `${USAGE}\n`);
    process.exit(0);
  }
  if (argv[0] === "--version" || argv[0] === "-v") {
    writeSync(1, `${VERSION}\n`);
    process.exit(0);
  }
  const { command, options } = parseArgs(argv);
  if (command === "spawn") await spawnCommand(options);
  else if (command === "status") statusCommand();
  else fail(`unknown command "${command}"\n${USAGE}`);
}

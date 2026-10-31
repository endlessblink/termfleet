#!/usr/bin/env node
import {sessionCompatibilitySidecar} from "../shared/sessionCompatibility.mjs";
import {publishSessionEvent} from "./lib/session-event-journal.mjs";
import { bindHelperRecoveryManifest } from "./lib/helper-recovery-manifest.mjs";
// Claude Code PostToolUse hook: writes the agent's REAL task list + current activity
// to a sidecar file keyed by cwd, which termfleet's status worker reads. Free +
// accurate (no model), no terminal pollution (file, not /dev/tty). Safe to install
// globally: it only writes a small status file.
//
// Captures the MODERN task tools (TaskCreate/TaskUpdate, Claude Code v2.1.142+) as a
// stateful per-cwd task map — modern Claude Code no longer emits TodoWrite by default,
// so a TodoWrite-only hook records nothing. The legacy TodoWrite path is kept for
// CLAUDE_CODE_ENABLE_TASKS=0 sessions. The sidecar `todos[]` shape is unchanged, so the
// status worker/UI need no changes.
import { closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs";
import { stdin } from "node:process";
import {
  fnv,
  normalizeCwd,
  paneSidecarPath,
  sidecarPath,
  statusDir,
} from "./lib/agent-status-paths.mjs";
import { shouldWriteStatusCandidate } from "./lib/agent-status-lifecycle.mjs";
import { plainCommandActivity } from "./lib/agent-status-activity.mjs";
import { carryStatedLines, durableGoalForPrompt, isDurableGoalText, isRequestText, statedLinesNudge } from "./lib/agent-status-goal.mjs";
import { closeOtherCopies } from "./lib/single-chat-owner.mjs";
import { agentPid, logAgentEvent } from "./lib/agent-exit-log.mjs";

const TASK_EVENT_TOOLS = new Set(["TaskCreate", "TaskUpdate"]);

function cleanField(value, max = 200) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function lifecycleFromNotification(payload, previousTurn) {
  const notificationType = cleanField(
    payload?.notification_type ?? payload?.notificationType ?? payload?.matcher,
    80,
  ).toLowerCase();
  if (notificationType === "idle_prompt") return "idle";
  if (notificationType === "agent_needs_input" && payload?.agent_id) {
    return ["working", "waiting", "idle"].includes(previousTurn) ? previousTurn : null;
  }
  if (["permission_prompt", "elicitation_dialog", "agent_needs_input"].includes(notificationType)) {
    return "waiting";
  }
  if (["elicitation_complete", "elicitation_response"].includes(notificationType)) {
    return "working";
  }
  return ["working", "waiting", "idle"].includes(previousTurn) ? previousTurn : null;
}

function userTaskFromPayload(payload) {
  const input = payload?.tool_input ?? payload?.input ?? {};
  return cleanField(
    payload?.userTask ??
      payload?.prompt ??
      payload?.text ??
      payload?.message ??
      input?.userTask ??
      input?.prompt ??
      input?.text ??
      input?.message,
    220,
  );
}

function declaredGoalText(value) {
  const text = cleanField(value, 220);
  return /^Goal:\s*\S/i.test(text) ? text.replace(/^Goal:\s*/i, "") : "";
}

// In a git worktree, Claude's hook payload reports the MAIN checkout path in `cwd`
// but includes the real worktree path in `worktree` (Claude issue #64851). The
// terminal's live cwd (what the status worker looks up) is the worktree, so key the
// sidecar by the worktree when present.
function sidecarKeyCwd(payload) {
  return normalizeCwd(payload?.worktree || payload?.cwd || process.cwd());
}

// A stable per-terminal id injected into the PTY env by termfleet (`TERMFLEET_PANE_ID`).
// When present it keys the sidecar by terminal instead of by cwd, so two terminals in the
// same directory don't share one status file. Absent (non-termfleet shell, or PTY env not
// yet injected) → cwd keying, i.e. unchanged behavior. (TC-035)
function statusPaneId() {
  return cleanField(process.env.TERMFLEET_PANE_ID, 128);
}

// The sidecar file this turn reads + writes: pane-keyed when a pane id is present, else
// cwd-keyed. Reader and writer in this process MUST agree, so it's computed once per run.
function statusFilePath(cwd) {
  const paneId = statusPaneId();
  return paneId ? paneSidecarPath(paneId) : sidecarPath(cwd);
}

function statusFilePaths(cwd) {
  const paneId = statusPaneId();
  if (!paneId) return [sidecarPath(cwd)];
  const paths = [paneSidecarPath(paneId)];
  const runtimeMatch = /^terminal-[0-9a-f-]{36}-([0-9a-f-]{36})$/i.exec(paneId);
  if (runtimeMatch) paths.push(paneSidecarPath(runtimeMatch[1]));
  return [...new Set(paths)];
}

function normTaskStatus(status) {
  return ["pending", "in_progress", "completed"].includes(status)
    ? status
    : "pending";
}

// Apply one TaskCreate/TaskUpdate event to the prior stateful todo list, returning the
// new list. TaskCreate's generated id is in tool_response.task.id (input lacks it);
// TaskUpdate carries taskId + status in tool_input. Defensive key reading throughout.
export function applyTaskEvent(prevTodos, payload) {
  const todos = (Array.isArray(prevTodos) ? prevTodos : []).map((todo) => ({
    ...todo,
  }));
  const tool = payload?.tool_name;
  const input = payload?.tool_input ?? {};
  const response = payload?.tool_response ?? {};
  const keyFor = (content, rawId) => {
    const id = cleanField(rawId, 64);
    return id || `h:${fnv(content)}`;
  };

  if (tool === "TaskCreate") {
    const content = cleanField(input?.subject ?? input?.content);
    if (!content) return todos;
    const id = keyFor(
      content,
      response?.task?.id ??
        response?.taskId ??
        response?.id ??
        input?.taskId ??
        input?.id,
    );
    if (todos.some((todo) => todo.id === id)) return todos;
    todos.push({
      id,
      content,
      status: "pending",
      activeForm: cleanField(input?.activeForm),
    });
    return todos;
  }

  // TaskUpdate
  const status = input?.status;
  const rawId =
    input?.taskId ?? input?.task_id ?? input?.id ?? response?.taskId;
  const subject = cleanField(input?.subject);
  const id = cleanField(rawId, 64) || (subject ? `h:${fnv(subject)}` : "");
  const index = todos.findIndex((todo) => todo.id === id);
  if (index === -1) {
    // Update for a task created before the hook saw it: synthesize from the subject if
    // we have one (and it isn't a deletion).
    if (subject && status !== "deleted") {
      todos.push({
        id: id || `h:${fnv(subject)}`,
        content: subject,
        status: normTaskStatus(status),
        activeForm: cleanField(input?.activeForm),
      });
    }
    return todos;
  }
  if (status === "deleted") {
    todos.splice(index, 1);
    return todos;
  }
  if (status) todos[index].status = normTaskStatus(status);
  if (subject) todos[index].content = subject;
  const activeForm = cleanField(input?.activeForm);
  if (activeForm) todos[index].activeForm = activeForm;
  return todos;
}

// Derive the "now" line from a task list: the in-progress task's active form, else the
// first open task's content.
function nowFromTodos(todos) {
  const active = todos.find((todo) => todo.status === "in_progress");
  const firstOpen = todos.find((todo) => todo.status !== "completed");
  return active
    ? active.activeForm || active.content
    : firstOpen?.content || "";
}

// Map a non-TodoWrite tool call to a short "what's happening now" line, so the
// description tracks every step (live-now), not just todo changes.
export function activityFromTool(toolName, toolInput) {
  const base = (p) =>
    String(p ?? "")
      .split("/")
      .filter(Boolean)
      .pop() || String(p ?? "");
  const trim = (s, n) =>
    String(s ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, n);
  switch (toolName) {
    case "Edit":
    case "Write":
    case "MultiEdit":
    case "NotebookEdit":
      return `Editing ${base(toolInput?.file_path ?? toolInput?.notebook_path)}`;
    case "Read":
      return `Reading ${base(toolInput?.file_path)}`;
    case "Bash": {
      // The cockpit is for non-developers, so PREFER Claude's own plain-language
      // `description` ("Run tests", "List files") over the raw command. A raw command —
      // heredocs, `node -e "…"`, inline code, comments — is developer jargon and produced
      // garbage activity lines like `Running: const cases = [ "› Improve docum…`. (TC-035)
      const description = trim(toolInput?.description, 70);
      let command = String(toolInput?.command ?? "")
        .replace(/\s+/g, " ")
        .trim();
      // Strip a leading navigation prefix so "cd x && npm test" → "npm test".
      command = command
        .replace(/^(?:cd|z|pushd)\s+[^&;|]+(?:&&|;|\|\|)\s*/i, "")
        .trim();
      // Pure navigation / screen / inspection commands aren't meaningful "activity" —
      // returning "" keeps the previous (more useful) now line instead of showing
      // "Running: cd /long/path". (TC-033)
      if (
        !command ||
        /^(?:cd|z|pushd|popd|ls|ll|la|pwd|clear|cls|exit|echo)\b/i.test(command)
      ) {
        return description || "";
      }
      if (description) return description;
      // No description: name the kind of work, never the raw command (paths, inline
      // code) — the header gate rejected raw heads and the row read "Now not captured".
      return plainCommandActivity(command);
    }
    case "Grep":
      return `Searching ${trim(toolInput?.pattern, 40)}`;
    case "Glob":
      return `Listing ${trim(toolInput?.pattern, 40)}`;
    case "Task":
      return `Delegating: ${trim(toolInput?.description, 50)}`;
    case "WebFetch":
    case "WebSearch":
      return `Researching ${trim(toolInput?.url ?? toolInput?.query, 50)}`;
    // Task tools drive the task list / now line directly (handled in main); the
    // read-only ones carry no useful activity → keep the previous now line.
    case "TaskCreate":
    case "TaskUpdate":
    case "TaskList":
    case "TaskGet":
      return "";
    default:
      return toolName ? `Using ${toolName}` : "";
  }
}

const TRANSCRIPT_TAIL_BYTES = Number(process.env.TERMFLEET_STATUS_HOOK_TRANSCRIPT_TAIL_BYTES || 256 * 1024);

export function readTranscriptTail(transcriptPath, maxBytes = TRANSCRIPT_TAIL_BYTES) {
  if (!transcriptPath) return "";
  try {
    const size = statSync(transcriptPath).size;
    const bytes = Math.max(0, Math.min(size, maxBytes));
    const start = Math.max(0, size - bytes);
    const fd = openSync(transcriptPath, "r");
    try {
      const buffer = Buffer.alloc(bytes);
      readSync(fd, buffer, 0, bytes, start);
      const text = buffer.toString("utf8");
      return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
    } finally {
      closeSync(fd);
    }
  } catch {
    return "";
  }
}

// Stop event: read the agent's OWN last words (the final assistant text block) from the
// turn transcript, so the status line is what the model literally said it's doing — not an
// inference from tool calls. The model writes the log; the summary picks it up. (TC-033)
export function lastAssistantText(transcriptPath) {
  const raw = readTranscriptTail(transcriptPath);
  let text = "";
  // Scan forward, keep the last assistant entry that carries a real text block. (Tool-only
  // assistant turns have no text — those are skipped so we land on actual narration.)
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.type !== "assistant") continue;
    const content = entry?.message?.content;
    if (!Array.isArray(content)) continue;
    const blockText = content
      .filter(
        (block) =>
          block && block.type === "text" && typeof block.text === "string",
      )
      .map((block) => block.text)
      .join(" ")
      .trim();
    if (blockText) text = blockText;
  }
  return text;
}

// Every assistant text in the recent record, oldest first (sidechains excluded), so a
// "Goal:" line written a few messages back is still found (TF-091).
export function recentAssistantTexts(transcriptPath) {
  const texts = [];
  for (const line of readTranscriptTail(transcriptPath).split("\n")) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.type !== "assistant" || entry?.isSidechain === true) continue;
    const content = entry?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type === "text" && typeof block.text === "string") texts.push(block.text);
    }
  }
  return texts.join("\n");
}

// Conversational lead-ins ("Now let me…", "I'll…", "Let's…", "First, …"). Stripped from a
// chosen sentence so it reads as a plain activity phrase; also the marker that a sentence
// is a statement of INTENT (what the agent is about to do) rather than a result.
const LEAD_IN =
  /^(?:ok(?:ay)?|now|next|so|alright|first|then|finally|let me|let's|i'?ll|i am going to|i'?m going to|i'?m going|i will|i need to|i'?m|i have|i've)\b[\s,]*/i;

// Terse status/result conclusions — useless as a "what's it working on" title
// ("All 71 pass.", "Done.", "Fixed.", "Committed as abc123."). Rejected outright.
const STATUS_CONCLUSION =
  /^(?:all\s+(?:\d+\s+)?(?:tests?\s+)?pass(?:ed|es)?|done|fixed|fix(?:ed)?\s*[.!]|committed|pushed|\d+\s+passed|\d+\/\d+\s+pass|tests?\s+pass(?:ed|es)?|that'?s\s+it|perfect|great|success(?:ful)?|complete[d]?|finished|ready|ok(?:ay)?)\b[\s.!,:-]*$/i;

// Git/process reports — describe an OUTCOME, not the work ("Committed as abc123.",
// "Pushed to origin/main.", "Merged the branch."). Useless as a title; rejected.
const REPORT_LINE =
  /^(?:committed|pushed|merged|reverted|stashed|tagged|deployed|published|released)\b/i;

// An action verb that signals the sentence describes real WORK (so we can prefer a
// descriptive sentence over chit-chat when there's no explicit "let me …" intent).
const WORK_VERB =
  /\b(?:add|adding|fix|fixing|wir(?:e|ing)|implement(?:ing)?|show(?:ing)?|mak(?:e|ing)|updat(?:e|ing)|build(?:ing)?|refactor(?:ing)?|writ(?:e|ing)|read(?:ing)?|captur(?:e|ing)|render(?:ing)?|creat(?:e|ing)|remov(?:e|ing)|chang(?:e|ing)|improv(?:e|ing)|investigat(?:e|ing)|debug(?:ging)?|prefer(?:ring)?|promot(?:e|ing)|design(?:ing)?|migrat(?:e|ing)|test(?:ing)?|verif(?:y|ying)|repair(?:ing)?|hook(?:ing)?\s+up|set\s*up|wir(?:e|ing)\s+up)\b/i;

function stripLeadIns(sentence) {
  let clean = sentence;
  for (let i = 0; i < 4 && LEAD_IN.test(clean); i += 1) {
    clean = clean.replace(LEAD_IN, "").trim();
  }
  if (clean) clean = clean.charAt(0).toUpperCase() + clean.slice(1);
  return clean;
}

// Condense the agent's narration into one short plain-language "now" line. End-of-turn
// narration is often a terse wrap-up ("All 71 pass."); the agent's actual WORK is in its
// stated intent ("Let me wire X") or a descriptive action sentence. Prefer those, reject
// status conclusions, so the cockpit title says what the agent is DOING — not the result.
export function narrationToNow(text) {
  const clean = String(text ?? "")
    .replace(/```[\s\S]*?```/g, " ") // strip fenced code blocks
    .replace(/`[^`]*`/g, " ") // strip inline code
    .replace(/[*_#>]+/g, " ") // strip markdown emphasis/headers
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  // A completed response's hand-off checklist describes what the operator may do
  // next; keep the answer before it, rather than falling back to an old active step.
  const answerOnly = clean.split(/(?:^|[.!?]\s+)(?:Next\s+steps|Steps)\s*[-:]/i, 1)[0].trim();
  // Split into sentences and keep substantive ones (drop terse fragments / pure status).
  const sentences = answerOnly
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(
      (sentence) =>
        sentence &&
        !STATUS_CONCLUSION.test(sentence) &&
        !REPORT_LINE.test(sentence),
    );
  if (sentences.length === 0) return "";
  const substantive = (sentence) =>
    sentence.replace(/[^\p{L}\p{N}]+/gu, "").length >= 18;
  // 1) An explicit statement of intent ("Let me / I'll / I'm going to …") is the clearest
  //    "what I'm working on" — take the FIRST one (the turn's stated goal, not a sub-step).
  const intents = sentences.filter(
    (sentence) => LEAD_IN.test(sentence) && substantive(sentence),
  );
  // 2) Else the first descriptive work sentence; 3) else the first substantive sentence.
  const chosen =
    intents[0] ??
    sentences.find(
      (sentence) => WORK_VERB.test(sentence) && substantive(sentence),
    ) ??
    sentences.find(substantive);
  if (!chosen) return "";
  return cleanField(stripLeadIns(chosen), 90);
}

function readExistingSidecar(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

export function readStdin(input = stdin) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    input.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    input.on("end", () => resolve(Buffer.concat(chunks)));
    input.on("error", reject);
  });
}

export function buildSidecar(payload) {
  const cwd = sidecarKeyCwd(payload);
  const rawTodos = Array.isArray(payload?.tool_input?.todos)
    ? payload.tool_input.todos
    : [];
  const todos = rawTodos
    .map((todo) => ({
      content: cleanField(todo?.content ?? todo?.activeForm),
      status: normTaskStatus(todo?.status),
      activeForm: cleanField(todo?.activeForm),
    }))
    .filter((todo) => todo.content);
  return {
    cwd,
    sessionId: String(payload?.session_id ?? ""),
    updatedAt: Date.now(),
    source: "claude-todowrite",
    todos,
    now: nowFromTodos(todos),
    userTask: userTaskFromPayload(payload),
  };
}

const RECENT_LIMIT = 8;

// A rolling log of the agent's recent actions (what it actually DID) — reliable, unlike
// inferring a title. Dedupes consecutive repeats (just refreshes the timestamp). (TC-033)
function appendRecent(prevRecent, text, at) {
  const list = Array.isArray(prevRecent) ? prevRecent.slice(-RECENT_LIMIT) : [];
  const clean = cleanField(text, 90);
  if (!clean) return list;
  const last = list[list.length - 1];
  if (last && last.text === clean) {
    list[list.length - 1] = { text: clean, at };
    return list;
  }
  list.push({ text: clean, at });
  return list.slice(-RECENT_LIMIT);
}

// A fresh Claude pane has no sidecar until its first prompt, so the header read "SHELL".
// Stamp ONLY who the agent is (no task/goal text, no turn state); an existing sidecar
// (resume/compact) keeps everything it already has. (TF-075)
export function stampProviderAtSessionStart({ payload, cwd, paneId }) {
  if (!paneId) return;
  try {
    const filePath = statusFilePath(cwd);
    const prev = readExistingSidecar(filePath);
    const sidecar = prev
      ? { ...prev, provider: "claude", paneId }
      : {
          cwd,
          sessionId: String(payload?.session_id ?? ""),
          updatedAt: Date.now(),
          source: "session-start",
          todos: [],
          provider: "claude",
          paneId,
        };
    mkdirSync(statusDir(), { recursive: true });
    for (const targetPath of statusFilePaths(cwd)) {
      const tmp = `${targetPath}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(sidecar));
      renameSync(tmp, targetPath);
    }
  } catch {
    // Never break the agent over a status-file write.
  }
}

async function main() {
  const eventAt = Date.now();
  const raw = await readStdin();
  let payload = {};
  try {
    payload = raw.length ? JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) : {};
  } catch {
    process.exit(0);
  }
  const cwd = sidecarKeyCwd(payload);
  const paneId = statusPaneId();
  await bindHelperRecoveryManifest({ paneId, provider: "claude", payload });
  // Status filtering must not discard a complete observed input/result.
  const captureWithoutStatus = async () => {
    try {await publishSessionEvent({paneId,provider:"claude",payload,rawSource:raw,sidecar:{sessionId:payload.session_id},at:eventAt,captureOnly:true});}
    catch(error) {console.error("termfleet source capture failed:",error.message);}
  };
  // These installed-supported protocol/failure events are complete observed
  // source data. Error/decline/cancel never resolves a question or grants approval.
  if (["PostToolUseFailure", "Elicitation", "ElicitationResult", "PermissionDenied"].includes(payload.hook_event_name)) {
    await captureWithoutStatus();
    process.exit(0);
  }
  if (payload.hook_event_name === "SessionStart" || payload.hook_event_name === "SessionEnd") {
    // Timeline of agent sessions: how each one started and the reason Claude gives when it ends.
    logAgentEvent({
      event: payload.hook_event_name === "SessionEnd" ? "session-end" : "session-start",
      provider: "claude",
      reason: payload.hook_event_name === "SessionEnd" ? String(payload.reason ?? "") : undefined,
      source: payload.hook_event_name === "SessionStart" ? String(payload.source ?? "") : undefined,
      sessionId: String(payload.session_id ?? ""),
      paneId,
      cwd,
      agentPid: agentPid("claude"),
    });
    if (payload.hook_event_name === "SessionEnd") {
      try {await publishSessionEvent({paneId,provider:"claude",payload,rawSource:raw,sidecar:{sessionId:payload.session_id},at:Date.now()});}catch(error){console.error("termfleet session end journal:",error.message);}
      process.exit(0);
    }
  }
  if (payload.hook_event_name === "SessionStart" || payload.hook_event_name === "UserPromptSubmit") {
    // One chat, one terminal: an older copy of this chat in another terminal is closed.
    closeOtherCopies({ provider: "claude", conversationId: String(payload?.session_id ?? ""), paneId });
    if (payload.hook_event_name === "SessionStart") {
      stampProviderAtSessionStart({ payload, cwd, paneId });
      try {await publishSessionEvent({paneId,provider:"claude",payload,rawSource:raw,sidecar:{sessionId:payload.session_id},at:Date.now()});}catch(error){console.error("termfleet session start journal:",error.message);}
      process.exit(0);
    }
  }
  // Pane-keyed when termfleet injected TERMFLEET_PANE_ID into the PTY, else cwd-keyed.
  const filePath = statusFilePath(cwd);
  const prevAtStart = readExistingSidecar(filePath);
  const submittedUserTask = userTaskFromPayload(payload);
  const previousMainTaskSource = prevAtStart?.mainTaskSource === "goal-task" || prevAtStart?.mainTaskSource === "opening-request"
    ? prevAtStart.mainTaskSource
    : undefined;
  const rawPreviousMainTask = cleanField(prevAtStart?.mainTask, 220) || undefined;
  const previousMainTask =
    rawPreviousMainTask &&
    previousMainTaskSource &&
    isDurableGoalText(rawPreviousMainTask)
      ? rawPreviousMainTask
      : undefined;
  const effectivePreviousMainTaskSource = previousMainTask
    ? previousMainTaskSource
    : undefined;
  let sidecar;
  if (payload.hook_event_name === "UserPromptSubmit") {
    const userTask = submittedUserTask;
    if (!userTask) {await captureWithoutStatus();process.exit(0);}
    const submittedSessionId = String(payload?.session_id ?? "");
    const { startsNewSession, mainTask, mainTaskSource } =
      durableGoalForPrompt({
        prompt: userTask,
        previousGoal: previousMainTask,
        previousSource: effectivePreviousMainTaskSource,
        previousSessionId: prevAtStart?.sessionId,
        sessionId: submittedSessionId,
      });
    sidecar = {
      cwd,
      sessionId: String(payload?.session_id ?? prevAtStart?.sessionId ?? ""),
      updatedAt: Date.now(),
      source: "user-prompt",
      todos: startsNewSession
        ? []
        : Array.isArray(prevAtStart?.todos)
          ? prevAtStart.todos
          : [],
      mainTask,
      mainTaskSource,
      // A short reply keeps the last real request as the Task.
      userTask:
        isRequestText(userTask) || !cleanField(prevAtStart?.userTask, 220)
          ? userTask
          : cleanField(prevAtStart?.userTask, 220),
      now: cleanField(prevAtStart?.now) || "Prompt submitted",
      narration: cleanField(prevAtStart?.narration, 90) || undefined,
    };
  } else if (payload.hook_event_name === "PermissionRequest") {
    const prev = prevAtStart;
    sidecar = {
      cwd,
      sessionId: String(payload?.session_id ?? prev?.sessionId ?? ""),
      updatedAt: Date.now(),
      source: prev?.source || "claude-narration",
      todos: Array.isArray(prev?.todos) ? prev.todos : [],
      now: cleanField(prev?.now) || undefined,
      narration: cleanField(prev?.narration, 90) || undefined,
      mainTask: cleanField(prev?.mainTask, 220) || undefined,
      mainTaskSource: prev?.mainTaskSource,
      userTask: cleanField(prev?.userTask, 220) || undefined,
      turn: "waiting",
      turnReason: "permission_request",
    };
  } else if (payload.hook_event_name === "Notification") {
    // Notification is a family of events, not a synonym for operator attention.
    // idle_prompt means the turn is simply resting; background completion/auth events
    // preserve the current lifecycle; only concrete prompts become Waiting for you.
    const prev = prevAtStart;
    const turn = lifecycleFromNotification(payload, prev?.turn);
    if (!turn) {await captureWithoutStatus();process.exit(0);}
    sidecar = {
      cwd,
      sessionId: String(payload?.session_id ?? prev?.sessionId ?? ""),
      updatedAt: Date.now(),
      source: prev?.source || "claude-narration",
      todos: Array.isArray(prev?.todos) ? prev.todos : [],
      now: cleanField(prev?.now) || undefined,
      narration: cleanField(prev?.narration, 90) || undefined,
      mainTask: cleanField(prev?.mainTask, 220) || undefined,
      mainTaskSource: prev?.mainTaskSource,
      userTask: cleanField(prev?.userTask, 220) || undefined,
      turn,
      turnReason: cleanField(payload?.notification_type ?? payload?.notificationType, 80) || "notification",
    };
  } else if (
    payload.hook_event_name === "Stop" ||
    (!payload.tool_name && payload.transcript_path)
  ) {
    // End-of-turn: capture the agent's own last words as the live "now" line. Only the
    // task list (a real plan) outranks it, so don't clobber an in-progress task summary.
    // ALWAYS mark the turn idle here — even with no fresh narration — so a pane whose
    // in-progress todo was never completed stops reading as Running the moment it finishes.
    const now = narrationToNow(lastAssistantText(payload.transcript_path));
    const prev = prevAtStart;
    const todos = Array.isArray(prev?.todos) ? prev.todos : [];
    const taskNow = nowFromTodos(todos);
    sidecar = {
      cwd,
      sessionId: String(payload?.session_id ?? prev?.sessionId ?? ""),
      updatedAt: Date.now(),
      source: "claude-narration",
      todos,
      now: taskNow || now || cleanField(prev?.now) || undefined,
      narration: now || cleanField(prev?.narration, 90) || undefined,
      mainTask: cleanField(prev?.mainTask, 220) || undefined,
      mainTaskSource: prev?.mainTaskSource,
      userTask: submittedUserTask || cleanField(prev?.userTask, 220) || undefined,
      turn: "idle",
      // A turn ending is not the task ending: say how many of its own planned steps are still open.
      openTodos: todos.filter((todo) => todo && todo.status !== "completed").length,
    };
  } else if (payload.tool_name === "TodoWrite") {
    // Legacy authoritative path (CLAUDE_CODE_ENABLE_TASKS=0): rewrite from the array.
    sidecar = buildSidecar(payload);
    sidecar.userTask = sidecar.userTask || cleanField(prevAtStart?.userTask, 220) || undefined;
    const goalTodo = sidecar.todos.find((todo) => declaredGoalText(todo?.content));
    const declaredGoal = declaredGoalText(goalTodo?.content);
    sidecar.todos = sidecar.todos.filter((todo) => !declaredGoalText(todo?.content));
    sidecar.mainTask = declaredGoal || previousMainTask;
  sidecar.mainTaskSource = declaredGoal ? "goal-task" : effectivePreviousMainTaskSource;
    if (sidecar.todos.length === 0) {await captureWithoutStatus();process.exit(0);}
  } else if (TASK_EVENT_TOOLS.has(payload.tool_name)) {
    // Modern task tools: fold this TaskCreate/TaskUpdate into the stateful list.
    const prev = prevAtStart;
    const declaredGoal = payload.tool_name === "TaskCreate"
      ? declaredGoalText(payload?.tool_input?.subject ?? payload?.tool_input?.content)
      : "";
    const todos = declaredGoal
      ? (Array.isArray(prev?.todos) ? prev.todos : [])
      : applyTaskEvent(prev?.todos, payload);
    if (todos.length === 0 && !declaredGoal) {await captureWithoutStatus();process.exit(0);}
    sidecar = {
      cwd,
      sessionId: String(payload?.session_id ?? prev?.sessionId ?? ""),
      updatedAt: Date.now(),
      source: "claude-task",
      todos,
      now: nowFromTodos(todos),
      mainTask: declaredGoal || cleanField(prev?.mainTask, 220) || undefined,
      mainTaskSource: declaredGoal ? "goal-task" : prev?.mainTaskSource,
      userTask: submittedUserTask || cleanField(prev?.userTask, 220) || cleanField(todos[0]?.content, 220) || undefined,
      ...(payload?.agent_id
        ? {
            agentId: String(payload.agent_id),
            agentType: String(payload.agent_type ?? ""),
          }
        : {}),
    };
  } else {
    // Live-now: update the activity line on every other tool call, preserving the last
    // known task list so the panel stays populated between task events.
    const now = activityFromTool(payload?.tool_name, payload?.tool_input);
    const prev = prevAtStart;
    // An unlabelled tool (cd/ls, TaskList…) has no activity text, but it still proves
    // the turn is running. Skipping it left a pane on Waiting after the operator
    // approved a permission (TF-044); only skip when nothing would change.
    if (!now && prev?.turn === "working") {await captureWithoutStatus();process.exit(0);}
    sidecar = {
      cwd,
      sessionId: String(payload?.session_id ?? prev?.sessionId ?? ""),
      updatedAt: Date.now(),
      source: "claude-tool",
      todos: Array.isArray(prev?.todos) ? prev.todos : [],
      now: now || cleanField(prev?.now) || undefined,
      // The agent's newest own sentence about the work, refreshed DURING the turn. Only the
      // Stop branch used to set it, so an agent with no task list showed "Task not
      // captured" for a whole 30-minute turn while it kept saying what it was doing.
      narration: narrationToNow(lastAssistantText(payload.transcript_path)) || undefined,
      mainTask: cleanField(prev?.mainTask, 220) || undefined,
      mainTaskSource: prev?.mainTaskSource,
      userTask: submittedUserTask || cleanField(prev?.userTask, 220) || undefined,
    };
  }
  // TF-091: the Goal/Task the agent declared in its own reply, newest wins.
  Object.assign(
    sidecar,
    carryStatedLines({
      text: recentAssistantTexts(payload.transcript_path),
      prev: prevAtStart,
      sessionId: sidecar.sessionId,
    }),
  );
  if (payload.hook_event_name === "UserPromptSubmit" && paneId) {
    const nudge = statedLinesNudge(sidecar);
    if (nudge) process.stdout.write(`${nudge}\n`);
  }
  if (payload.hook_event_name === "UserPromptSubmit") sidecar.now = "Reading your message";
  sidecar.updatedAt = eventAt;
  sidecar.turnEventAt = eventAt;
  // Roll the agent's actual action into the recent-activity log (what it DID). On a Stop
  // event prefer the agent's own narration over a task summary, so the feed reads in the
  // model's voice.
  const prevForRecent = readExistingSidecar(filePath);
  sidecar.recent = appendRecent(
    prevForRecent?.recent,
    sidecar.narration ?? sidecar.now,
    sidecar.updatedAt,
  );
  // Carry the agent's last narration forward across tool-call rewrites: only the Stop
  // branch refreshes it, but it must survive the live-now/task rewrites in between so the
  // header title keeps reading the agent's own words instead of falling back to "Working".
  if (sidecar.narration === undefined && prevForRecent?.narration) {
    sidecar.narration = cleanField(prevForRecent.narration, 90);
  }
  if (sidecar.userTask === undefined && prevForRecent?.userTask) {
    sidecar.userTask = cleanField(prevForRecent.userTask, 220);
  }
  if (sidecar.mainTask === undefined && prevForRecent?.mainTask) {
    sidecar.mainTask = cleanField(prevForRecent.mainTask, 220);
  }
  if (sidecar.mainTaskSource === undefined && prevForRecent?.mainTaskSource) {
    sidecar.mainTaskSource = prevForRecent.mainTaskSource;
  }
  // Event-driven turn lifecycle for the Running/Waiting/Idle badge. Stop → idle;
  // notification types are classified above; every other event is mid-turn work.
  if (sidecar.turn === undefined) {
    sidecar.turn = "working";
  }
  // Stamp the pane id so the reader can confirm which terminal this status belongs to.
  if (paneId) sidecar.paneId = paneId;
  // TC-054: stamp the provider so the daemon can build the right resume command
  // (`claude --resume <id>`) on cold-restore for hand-started agents, without guessing.
  sidecar.provider = "claude";
  // Guard the task list against the concurrent-hook race: parallel tool calls each spawn a
  // hook that read-modify-writes this file. If THIS write carries no todos but the file on
  // disk already has a task list (written by a sibling hook after we read `prev`), keep the
  // on-disk list — so a live-now/narration write can never wipe the agent's real tasks. A
  // legitimate delete-to-empty never reaches here (the task branch exits early when empty).
  if (!Array.isArray(sidecar.todos) || sidecar.todos.length === 0) {
    const onDisk = readExistingSidecar(filePath);
    if (Array.isArray(onDisk?.todos) && onDisk.todos.length > 0) {
      sidecar.todos = onDisk.todos;
      if (!sidecar.now) sidecar.now = nowFromTodos(onDisk.todos);
    }
  }
  // Additive durable authority. Existing sidecar metadata remains the compatibility view.
  let head=null;
  try {
    head=await publishSessionEvent({paneId,provider:"claude",payload,rawSource:raw,sidecar,at:sidecar.updatedAt});
    if(head?.version!==2 || !head.state) head=null; // A retained pending source is not a lifecycle snapshot.
  } catch(error) { console.error("termfleet session event journal:",error.message); }
  sidecar=sessionCompatibilitySidecar(sidecar,head,process.env.TERMFLEET_STATUS_AUTHORITY==="on");
  if (!shouldWriteStatusCandidate(sidecar, readExistingSidecar(filePath))) {
    process.exit(0);
  }
  try {
    mkdirSync(statusDir(), { recursive: true });
    // Atomic write (temp + rename): a concurrent reader must never see a half-written file
    // — a torn read parses as invalid JSON, which resets the task list to empty and is how
    // the agent's tasks vanished under parallel tool calls. The temp name is pid-unique so
    // two sibling hooks don't collide on it. (TC-035)
    for (const targetPath of statusFilePaths(cwd)) {
      const tmp = `${targetPath}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(sidecar));
      renameSync(tmp, targetPath);
    }
  } catch {
    // Never break the agent over a status-file write.
  }
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}

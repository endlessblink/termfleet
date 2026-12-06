#!/usr/bin/env node
// termfleet doctor — read-only live check of the title/TASKS status pipeline wiring.
//
// Unit tests guard code; this guards the RUNTIME class of failures that killed the
// feature repeatedly (regression-matrix rows 5.7–5.11): dead helper processes, stale
// binaries, missing env injection, runaway logs. Run it FIRST whenever the cockpit
// titles or TASKS panel "break again", before touching code.
//
// Usage: npm run doctor   (safe: reads files/process list only, changes nothing)
import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { paneSidecarPath, sidecarFresh, statusDir } from "./lib/agent-status-paths.mjs";
import { isCockpitTaskSource } from "./lib/cockpit-task-sources.mjs";
import { classifyAppProcesses } from "./lib/doctor-app-processes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const results = [];

function report(level, name, detail) {
  results.push({ level, name, detail });
}

function fmtAge(ms) {
  if (ms < 90_000) return `${Math.round(ms / 1000)}s ago`;
  if (ms < 90 * 60_000) return `${Math.round(ms / 60_000)}m ago`;
  if (ms < 48 * 3_600_000) return `${Math.round(ms / 3_600_000)}h ago`;
  return `${Math.round(ms / 86_400_000)}d ago`;
}

function fileContains(filePath, needle) {
  // grep handles large/binary files without loading them into node memory.
  const out = spawnSync("grep", ["-alc", "--", needle, filePath], { encoding: "utf8" });
  return out.status === 0;
}

function fileSha256(filePath) {
  const out = spawnSync("sha256sum", [filePath], { encoding: "utf8" });
  return out.status === 0 ? out.stdout.trim().split(/\s+/)[0] : null;
}


function commandOutput(command, args) {
  const out = spawnSync(command, args, { encoding: "utf8" });
  return out.status === 0 ? out.stdout : "";
}

// 0. Daemon/session ownership: these are the invariants that protect live chats
// during app relaunches and prevent a slow daemon from being replaced behind its
// socket. Keep this read-only so it is safe to run before every restart.
const processRows = commandOutput("ps", ["-eo", "pid=,args="])
  .split("\n")
  .map((line) => {
    const match = line.trim().match(/^(\d+)\s+(.*)$/);
    return match ? { pid: match[1], args: match[2] } : null;
  })
  .filter((row) => row?.args.includes("--terminal-workspace-daemon"));
const runtimeDir = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? ""}`;
const daemonSocket = path.join(runtimeDir, "terminal-workspace", "daemon.sock");
const socketListeners = commandOutput("ss", ["-xlpn"])
  .split("\n")
  .filter((line) => line.includes(daemonSocket) && line.includes("LISTEN"));
const canonicalListenerPids = new Set(
  socketListeners.flatMap((line) => [...line.matchAll(/pid=(\d+)/g)].map((match) => match[1])),
);
const daemonProcesses = processRows.filter((row) => canonicalListenerPids.has(row.pid));

const installedBinary = path.join(os.homedir(), ".local", "share", "termfleet", "current", "termfleet");
const daemonExecutable = daemonProcesses.length === 1
  ? (() => {
      try { return realpathSync(`/proc/${daemonProcesses[0].pid}/exe`); } catch { return null; }
    })()
  : null;
const supportedDaemonProtocol = (() => {
  try {
    const source = readFileSync(path.join(ROOT, "src-tauri", "src", "daemon.rs"), "utf8");
    const match = source.match(/const PROTOCOL_VERSION:\s*u16\s*=\s*(\d+)/);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
})();
const daemonStatusProbe = daemonProcesses.length === 1 && socketListeners.length === 1
  ? spawnSync(process.execPath, [path.join(ROOT, "scripts", "termfleet-daemon-status.mjs")], {
      encoding: "utf8",
      timeout: 1_500,
      env: { ...process.env, TERMFLEET_DAEMON_SOCKET: daemonSocket },
    })
  : null;
let liveDaemonStatus = null;
try {
  liveDaemonStatus = daemonStatusProbe?.status === 0
    ? JSON.parse(daemonStatusProbe.stdout.trim())
    : null;
} catch {
  liveDaemonStatus = null;
}

// Incident handoff: future agents should not need the operator to remember a
// transient glitch. The watchdog and launcher share this append-only stream;
// expose its location and latest event in the normal read-only doctor output.
const incidentStateDir = path.join(os.homedir(), ".local", "state", "termfleet");
const incidentJsonl = path.join(incidentStateDir, "incidents.jsonl");
const incidentSummary = path.join(incidentStateDir, "incident-summary.md");
if (existsSync(incidentJsonl)) {
  const incidentLines = readFileSync(incidentJsonl, "utf8").trim().split("\n").filter(Boolean);
  let latest = null;
  try { latest = JSON.parse(incidentLines.at(-1)); } catch { /* retain count and paths */ }
  report(
    "ok",
    "Incident history",
    `${incidentLines.length} automatic event(s); latest ${latest?.event ?? "unreadable"} ${latest?.reason ?? ""}; readable handoff: ${incidentSummary}`,
  );
} else {
  report("info", "Incident history", `automatic watchdog/desktop records will appear at ${incidentSummary}`);
}

// TF-015: WebKit's localStorage write log cannot shrink while the cockpit runs;
// at ~1 GB the next launch sat on the splash screen. The launcher folds it back
// before every window start; this shows how close the running session is.
const webviewStorageDir = path.join(
  process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"),
  "io.github.endlessblink.termfleet",
  "localstorage",
);
if (existsSync(webviewStorageDir)) {
  let logBytes = 0;
  for (const name of readdirSync(webviewStorageDir)) {
    if (name.endsWith(".localstorage-wal") || name.endsWith(".localstorage-shm")) {
      logBytes += statSync(path.join(webviewStorageDir, name)).size;
    }
  }
  const mb = (logBytes / 1048576).toFixed(1);
  if (logBytes > 1024 * 1048576) {
    report("fail", "Webview storage log", `${mb} MB — something is saving far too often; close and reopen the cockpit to fold it back, then check storage-coalesced records`);
  } else if (logBytes > 256 * 1048576) {
    report("warn", "Webview storage log", `${mb} MB and growing while the cockpit runs; it is folded back at the next launch`);
  } else {
    report("ok", "Webview storage log", `${mb} MB (folded back at every launch when over 16 MB)`);
  }
}

  const ledgerFile = path.join(os.homedir(), ".local", "share", "termfleet", "requirements", "ledger.jsonl");
  if (existsSync(ledgerFile)) {
    try {
      const raw = readFileSync(ledgerFile, "utf8");
      if (raw.includes("\0")) {
        report("fail", "Requirements ledger", `${ledgerFile} contains NUL bytes — bots will refuse owner admission until repaired`);
      } else {
        const lines = raw.split("\n");
        let bad = 0;
        for (let i = 0; i < lines.length; i++) {
          if (!lines[i].trim()) continue;
          try { JSON.parse(lines[i]); } catch { bad++; break; }
        }
        if (bad) report("fail", "Requirements ledger", `${ledgerFile} has malformed JSONL — bots will refuse owner admission until repaired`);
        else report("ok", "Requirements ledger", `${lines.length - 1} event(s), valid JSONL`);
      }
    } catch (error) {
      report("fail", "Requirements ledger", `could not read ${ledgerFile}: ${error.message}`);
    }
  }
if (daemonProcesses.length === 1 && socketListeners.length === 1) {
  report("ok", "Daemon ownership", "one daemon process and one canonical socket listener");
} else if (daemonProcesses.length === 0 && socketListeners.length === 0) {
  report("info", "Daemon ownership", "no daemon is running; startup may create one");
} else {
  report(
    "fail",
    "Daemon ownership",
    `${daemonProcesses.length} canonical daemon process(es), ${socketListeners.length} canonical socket listener(s) — refusing an unsafe restart`,
  );
}

// The keeper owns the terminals and only picks up new code when it restarts.
// Say plainly when its code is older than the installed release, so a fix that
// "didn't take" is recognised as waiting for a restart, not as broken.
function releaseBuiltAt(binary) {
  try {
    const built = readFileSync(path.join(path.dirname(binary), "manifest.env"), "utf8").match(/^TERMFLEET_BUILT_AT=(.+)$/m)?.[1];
    const at = Date.parse(built || "");
    return Number.isFinite(at) ? at : null;
  } catch { return null; }
}
if (daemonExecutable && existsSync(installedBinary)) {
  const keeperBuilt = releaseBuiltAt(daemonExecutable), dockBuilt = releaseBuiltAt(realpathSync(installedBinary));
  if (keeperBuilt && dockBuilt && dockBuilt - keeperBuilt > 3_600_000) {
    report(
      "warn",
      "Keeper code age",
      `the terminal keeper runs code built ${new Date(keeperBuilt).toISOString().slice(0, 16)}Z, the installed release was built ${new Date(dockBuilt).toISOString().slice(0, 16)}Z — keeper-side fixes made in between (terminal text, restore, input) start only after a keeper restart or a reboot`,
    );
  }
  const requiredDaemonCapabilities = ["managed-agent-effort"];
  const advertisedDaemonCapabilities = Array.isArray(liveDaemonStatus?.capabilities)
    ? liveDaemonStatus.capabilities
    : [];
  const missingDaemonCapabilities = requiredDaemonCapabilities.filter(
    (cap) => !advertisedDaemonCapabilities.includes(cap),
  );
  if (daemonExecutable === realpathSync(installedBinary)) {
    report("ok", "Runtime release alignment", `canonical daemon matches installed release ${daemonExecutable}`);
  } else if (
    liveDaemonStatus?.protocolVersion === supportedDaemonProtocol &&
    liveDaemonStatus?.reachable === true &&
    missingDaemonCapabilities.length === 0
  ) {
    report(
      "info",
      "Runtime release alignment",
      `canonical daemon ${daemonExecutable} is protocol-compatible with dock release ${realpathSync(installedBinary)}; preserving live PTYs without replacement is safe`,
    );
  } else if (
    liveDaemonStatus?.protocolVersion === supportedDaemonProtocol &&
    liveDaemonStatus?.reachable === true
  ) {
    report(
      "warn",
      "Runtime release alignment",
      `canonical daemon ${daemonExecutable} lacks capability [${missingDaemonCapabilities.join(", ")}] expected by dock release ${realpathSync(installedBinary)} — restart the keeper (npm run stop:all, then relaunch from dock) when safe`,
    );
  } else {
    report(
      "warn",
      "Runtime release alignment",
      `canonical daemon is ${daemonExecutable}, but the dock points to ${realpathSync(installedBinary)}; do not restart or replace it while live sessions need preservation`,
    );
  }
}

const privateDaemonCount = processRows.length - daemonProcesses.length;
if (privateDaemonCount > 0) {
  report("info", "Private verifier daemons", `${privateDaemonCount} isolated daemon process(es) are outside the canonical socket`);
}

const sessionDir = path.join(os.homedir(), ".local", "share", "terminal-workspace", "sessions");
const liveWriterIds = new Set();
for (const line of processRows.map((row) => row.args)) {
  if (!line.includes("/vendor/") || !line.includes("codex resume")) continue;
  const match = line.match(/codex\s+resume\s+([0-9a-f-]{36})/i);
  if (match) liveWriterIds.add(match[1]);
}
const persistedIds = new Map();
let unreadableSessions = 0;
let legacyCommandIds = 0;
try {
  for (const name of readdirSync(sessionDir).filter((entry) => entry.endsWith(".meta.json"))) {
    try {
      const meta = JSON.parse(readFileSync(path.join(sessionDir, name), "utf8"));
      const command = [meta.command, meta.sanitizedResumeCommand, meta.originalCommand]
        .filter(Boolean)
        .join(" ");
      const match = command.match(/(?:codex\s+resume|claude\s+(?:--)?resume)\s+([0-9a-f-]{36})/i);
      const providerId = meta.providerSessionId || match?.[1];
      if (!providerId) continue;
      if (!meta.providerSessionId) legacyCommandIds += 1;
      persistedIds.set(providerId, (persistedIds.get(providerId) || 0) + 1);
    } catch {
      unreadableSessions += 1;
    }
  }
} catch {
  // A missing session directory is valid on a new installation.
}

const duplicateIds = [...persistedIds].filter(([, count]) => count > 1);
const liveDuplicateIds = duplicateIds.filter(([id]) => liveWriterIds.has(id));
if (unreadableSessions) {
  report("fail", "Session registry", `${unreadableSessions} session record(s) cannot be read`);
} else if (liveDuplicateIds.length) {
  report("warn", "Session registry", `${liveDuplicateIds.length} active provider chat ID(s) appear in multiple terminal records; live-writer locks still prevent duplicate resumes`);
} else if (duplicateIds.length) {
  report("info", "Session registry", `${duplicateIds.length} historical provider chat ID(s) have duplicate records; no duplicated live writer is present`);
} else {
  report("ok", "Session registry", `${persistedIds.size} provider chat ID(s) map uniquely`);
}
if (legacyCommandIds) {
  report("info", "Legacy session IDs", `${legacyCommandIds} record(s) use command-derived IDs; locks still protect them until migration`);
}

const unregisteredWriters = [...liveWriterIds].filter((id) => !persistedIds.has(id));
if (unregisteredWriters.length) {
  report("fail", "Live chat ownership", `${unregisteredWriters.length} live writer(s) are missing from the persistence registry`);
} else if (liveWriterIds.size) {
  report("ok", "Live chat ownership", `${liveWriterIds.size} live writer(s) are represented in the registry`);
}

// 1. Claude status hook registered and pointing at a real file.
try {
  const settingsPath = path.join(os.homedir(), ".claude", "settings.json");
  const settings = readFileSync(settingsPath, "utf8");
  const match = settings.match(/node ([^"]*termfleet-claude-status-hook\.mjs)/);
  if (!match) {
    report("fail", "Claude status hook", `not registered in ${settingsPath} — agents can't publish their task lists`);
  } else if (!existsSync(match[1])) {
    report("fail", "Claude status hook", `registered but the hook file is missing: ${match[1]}`);
  } else {
    report("ok", "Claude status hook", `registered → ${match[1]}`);
  }
} catch (error) {
  report("warn", "Claude status hook", `could not read ~/.claude/settings.json (${error.message})`);
}

// 1b. Badge turn events (WATCHDOG): the Running/Waiting/Idle badge is driven purely by
// the hooks' explicit turn state. Typed prompts and permissions must be registered too,
// or panes silently stick on Running/Idle again. This is
// runtime wiring no unit test can catch (the class behind every "broken again" report).
try {
  const settingsPath = path.join(os.homedir(), ".claude", "settings.json");
  const hooks = JSON.parse(readFileSync(settingsPath, "utf8")).hooks ?? {};
  const hookRegistered = (event) =>
    JSON.stringify(hooks[event] ?? []).includes("termfleet-claude-status-hook");
  const missing = ["Stop", "Notification", "PermissionRequest", "UserPromptSubmit", "PostToolUse"].filter(
    (event) => !hookRegistered(event),
  );
  if (missing.length) {
    report("fail", "Badge turn events (Claude)", `status hook missing on: ${missing.join(", ")} — finished/waiting panes will show the wrong badge until re-registered`);
  } else {
    report("ok", "Badge turn events (Claude)", "finish, idle, permission, prompt, and tool lifecycle events all registered");
  }
} catch (error) {
  report("warn", "Badge turn events (Claude)", `could not verify (${error.message})`);
}
try {
  const codexHooksPath = path.join(os.homedir(), ".codex", "hooks.json");
  if (!existsSync(codexHooksPath)) {
    report("info", "Badge turn events (Codex)", "no ~/.codex/hooks.json (fine if Codex is unused on this machine)");
  } else {
    const hooks = JSON.parse(readFileSync(codexHooksPath, "utf8")).hooks ?? {};
    const hookRegistered = (event) =>
      JSON.stringify(hooks[event] ?? []).includes("termfleet-codex-status-hook");
    const missing = ["Stop", "Notification", "UserPromptSubmit", "PreToolUse", "PostToolUse"].filter(
      (event) => !hookRegistered(event),
    );
    const goalApprovalGateRegistered = JSON.stringify(hooks.PreToolUse ?? []).includes("termfleet-goal-approval-hook");
    if (missing.length) {
      report("fail", "Badge turn events (Codex)", `status hook missing on: ${missing.join(", ")} — Codex panes will stick on the wrong badge`);
    } else {
      report("ok", "Badge turn events (Codex)", "finish, notification, prompt, pre-tool, and post-tool lifecycle events all registered");
    }
    if (!goalApprovalGateRegistered) {
      report("fail", "Goal approval gate (Codex)", "all-pane cockpit evidence gate is not registered for update_goal completion");
    } else {
      report("ok", "Goal approval gate (Codex)", "update_goal completion is guarded by the all-pane cockpit evidence gate");
    }
  }
} catch (error) {
  report("warn", "Badge turn events (Codex)", `could not verify (${error.message})`);
}

// 1c. OpenCode status plugin. OpenCode has no external hook process; it loads a
// plugin module from its config dir, and that plugin is what gives OpenCode panes a
// Task row, a task list and a badge. A missing symlink is the whole feature missing.
try {
  const configDir =
    process.env.OPENCODE_CONFIG_DIR ??
    path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode");
  const link = path.join(configDir, "plugin", "termfleet-status.js");
  const source = path.join(ROOT, "scripts", "termfleet-opencode-status-plugin.js");
  if (!existsSync(configDir)) {
    report("info", "OpenCode status plugin", "OpenCode is not configured on this machine");
  } else if (!existsSync(link)) {
    report("fail", "OpenCode status plugin", `not installed at ${link} — OpenCode panes will show no task (run: node scripts/termfleet-install-opencode-plugin.mjs)`);
  } else if (realpathSync(link) !== realpathSync(source)) {
    report("fail", "OpenCode status plugin", `installed but points at ${realpathSync(link)} instead of ${source} — reinstall it`);
  } else {
    report("ok", "OpenCode status plugin", `installed → ${link}`);
  }
} catch (error) {
  report("warn", "OpenCode status plugin", `could not verify (${error.message})`);
}

// 2. Sidecar files: the hook's output. Fresh pane files prove the whole write side.
const dir = statusDir();
let paneFiles = [];
try {
  paneFiles = readdirSync(dir).filter((name) => /^pane-[0-9a-f]{8}\.json$/.test(name));
} catch {
  // handled below
}
if (!existsSync(dir)) {
  report("fail", "Status files", `${dir} does not exist — the hook has never written anything`);
} else if (paneFiles.length === 0) {
  report("warn", "Status files", "no per-terminal status files yet (fine if no agent ran since the daemon was replaced)");
} else {
  const newest = paneFiles
    .map((name) => ({ name, mtime: statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)[0];
  const age = Date.now() - newest.mtime;
  const level = age <= 30 * 60 * 1000 ? "ok" : "info";
  report(level, "Status files", `${paneFiles.length} per-terminal file(s); newest written ${fmtAge(age)}${level === "info" ? " (stale is fine if no agent is running)" : ""}`);
}

// 3. Pane id injection (only checkable from inside a cockpit terminal).
const paneId = process.env.TERMFLEET_PANE_ID;
if (paneId) {
  report("ok", "Per-terminal id", `this terminal has TERMFLEET_PANE_ID=${paneId.slice(0, 24)}…`);
  try {
    const sidecar = JSON.parse(readFileSync(paneSidecarPath(paneId), "utf8"));
    report(
      sidecarFresh(sidecar) ? "ok" : "info",
      "This terminal's status",
      sidecarFresh(sidecar)
        ? `fresh — current task: ${sidecar.todos?.find((t) => t.status === "in_progress")?.activeForm ?? sidecar.userTask ?? "(none in progress)"}`
        : "exists but stale (fine if no agent is running here)",
    );
  } catch {
    report("info", "This terminal's status", "no status file yet for this terminal (appears once an agent runs here)");
  }
} else if (process.env.TERMFLEET) {
  report("fail", "Per-terminal id", "inside a cockpit terminal but TERMFLEET_PANE_ID is missing — the PTY daemon predates the injection; relaunch with ./run-native-vte-dev.sh --fresh-daemon (kills running terminal processes; content restores)");
} else {
  report("info", "Per-terminal id", "not running inside a cockpit terminal (run `npm run doctor` in a cockpit pane to check injection)");
}

// 4. Built frontend contains the local sidecar-read fix (regression-matrix 5.7).
const distAssets = path.join(ROOT, "dist", "assets");
let distHasFix = false;
let newestDistJs = null;
try {
  for (const name of readdirSync(distAssets).filter((n) => n.endsWith(".js"))) {
    const full = path.join(distAssets, name);
    const mtime = statSync(full).mtimeMs;
    if (!newestDistJs || mtime > newestDistJs.mtime) newestDistJs = { full, mtime };
    if (!distHasFix && fileContains(full, "agent_status_read_sidecar")) distHasFix = true;
  }
  report(
    distHasFix ? "ok" : "fail",
    "Built frontend",
    distHasFix
      ? "dist bundle reads status files directly (no helper server needed)"
      : "dist bundle LACKS the direct status read — run `npm run build`",
  );
} catch {
  report("warn", "Built frontend", "no dist/ build found — run `npm run build` (dev launcher builds its own)");
}

// 5. Current release build: this is the candidate that must be promoted to the dock.
const binaryPath = path.join(ROOT, "src-tauri", "target", "release", "terminal-workspace");
let binaryMtime = null;
let builtBinarySha = null;
if (!existsSync(binaryPath)) {
  report("info", "Current release build", "no release build exists yet");
} else {
  binaryMtime = statSync(binaryPath).mtimeMs;
  builtBinarySha = fileSha256(binaryPath);
  if (!fileContains(binaryPath, "agent_status_read_sidecar")) {
    report("fail", "Current release build", "release build predates the status fix");
  } else if (newestDistJs && newestDistJs.mtime - binaryMtime > 5 * 60 * 1000) {
    report("fail", "Current release build", `release build predates the frontend build by ${fmtAge(newestDistJs.mtime - binaryMtime)}`);
  } else {
    report("ok", "Current release build", `ready for dock installation (built ${fmtAge(Date.now() - binaryMtime)})`);
  }
}

// 5b. Installed dock release. The operator launches only from the dock, so source
// and build success are incomplete until this immutable installed artifact matches.
let installedBinaryMtime = null;
let installedBinarySha = null;
try {
  const home = process.env.HOME ?? "";
  const desktopEntry = path.join(
    home,
    ".local/share/applications/termfleet.desktop",
  );
  if (!existsSync(desktopEntry)) {
    report("fail", "Installed dock release", "TermFleet desktop entry is missing");
  } else {
    const exec = readFileSync(desktopEntry, "utf8").match(/^Exec=(.*)$/m)?.[1]?.trim();
    // Desktop entries append launch arguments (normally `--dock`) to Exec. Keep
    // the arguments for diagnostics, but resolve only the executable token.
    const execPath = exec?.match(/^(\S+)/)?.[1];
    const commandPath = path.join(home, ".local", "bin", "termfleet");
    const target = existsSync(commandPath) ? realpathSync(commandPath) : commandPath;
    const releasePrefix = path.join(home, ".local", "share", "termfleet", "releases") + path.sep;
    if (!execPath || !existsSync(execPath)) {
      report("fail", "Installed dock release", `dock launcher is missing: ${exec ?? "unknown"}`);
    } else if (!target.startsWith(releasePrefix)) {
      report("fail", "Installed dock release", `dock resolves outside immutable releases: ${target}`);
    } else {
      installedBinaryMtime = statSync(target).mtimeMs;
      installedBinarySha = fileSha256(target);
      const manifestPath = path.join(path.dirname(target), "manifest.env");
      const manifest = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : "";
      if (!manifest.match(/^TERMFLEET_FRONTEND_SHA256=[0-9a-f]{64}$/m)) {
        report("fail", "Installed frontend provenance", "dock release has no frontend checksum manifest; refusing to trust a mixed release");
      } else if (builtBinarySha && installedBinarySha !== builtBinarySha) {
        report("fail", "Installed dock release", "dock is stale — install the current release before acceptance");
      } else {
        report("ok", "Installed dock release", `dock uses the current verified build: ${target}`);
      }
    }
  }
} catch (error) {
  report("fail", "Installed dock release", `could not verify the dock artifact (${error.message})`);
}

// 6. Running app process vs binary: a rebuilt binary changes nothing until relaunch.
try {
  const processList = spawnSync("ps", ["-eo", "pid=,etimes=,args="], { encoding: "utf8" });
  if (processList.error || processList.status !== 0) throw new Error("process listing unavailable");
  const ps = processList.stdout;
  const { apps: appProcs, unverified } = classifyAppProcesses(ps);
  if (unverified.length) {
    report("warn", "Running app identity", `could not verify desktop executable identity for candidate pid(s) ${unverified.join(", ")}`);
  }
  if (appProcs.length === 0 && !unverified.length) {
    report("info", "Running app", "desktop app is not currently running");
  } else if ((installedBinaryMtime ?? binaryMtime) && appProcs.some((proc) => proc.startedAt < (installedBinaryMtime ?? binaryMtime))) {
    report("warn", "Running app", "the running dock app predates the installed release — relaunch it from the dock");
  } else if (appProcs.length) {
    report("ok", "Running app", `running and newer than the binary build (pid ${appProcs[0].pid})`);
  }
} catch (error) {
  report("warn", "Running app", `could not inspect processes (${error.message})`);
}

// 6b. Daemon cgroup parenting — the "terminals die on relaunch" check.
// A daemon in its OWN termfleet-daemon-* unit survives an app relaunch; one still
// parented under the app's termfleet-desktop-* unit is killed with the app, taking
// every shell and agent with it. Reads /proc directly so it is honest about the
// live daemon even before it is rebuilt with the self-report.
try {
  const ps = spawnSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }).stdout;
  const daemonPids = ps
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.includes("--terminal-workspace-daemon"))
    .map((line) => line.split(/\s+/)[0]);
  if (daemonPids.length === 0) {
    report("info", "Daemon safety", "no terminal daemon running (nothing to protect yet)");
  } else {
    const cgroupOf = (pid) => {
      try {
        const raw = readFileSync(`/proc/${pid}/cgroup`, "utf8");
        const unified = raw.split("\n").find((l) => l.startsWith("0::"));
        return (unified ? unified.slice(3) : raw.split("\n")[0].split(":").pop() || "").trim();
      } catch {
        return "";
      }
    };
    const cg = cgroupOf(daemonPids[0]);
    if (cg.includes("/termfleet-daemon-")) {
      report("ok", "Daemon safety", "the terminal keeper has its own slot — terminals survive an app relaunch");
    } else if (cg.includes("/termfleet-desktop-")) {
      report("fail", "Daemon safety", "the terminal keeper is filed under the app — the next app relaunch will kill every terminal; relaunch once with --fresh-daemon to move it (stops running commands once; text restores from disk)");
    } else if (cg.includes("/termfleet-rescue")) {
      report("warn", "Daemon safety", "the terminal keeper is in the temporary rescue slot — safe now, but it vanishes on reboot; land the permanent fix and relaunch once with --fresh-daemon");
    } else {
      report("info", "Daemon safety", `terminal keeper cgroup: ${cg || "unknown"}`);
    }
  }
} catch (error) {
  report("warn", "Daemon safety", `could not inspect the terminal keeper's slot (${error.message})`);
}

// 7. Trace log growth (regression-matrix 5.11 — once reached 8 GB).
try {
  const traceSize = statSync(path.join(dir, "cockpit-header-trace.jsonl")).size;
  if (traceSize > 100 * 1024 * 1024) {
    report("warn", "Trace log", `cockpit-header-trace.jsonl is ${(traceSize / 1024 / 1024 / 1024).toFixed(1)} GB — rotation is broken or the status server predates the 25 MB cap`);
  } else {
    report("ok", "Trace log", `cockpit-header-trace.jsonl is ${(traceSize / 1024 / 1024).toFixed(1)} MB (capped at 25 MB per generation)`);
  }
} catch {
  report("ok", "Trace log", "no trace log (only written when the optional status server runs)");
}

// 8. Optional HTTP status server — informational only since the app reads files directly.
const probe = spawnSync("ss", ["-ltn"], { encoding: "utf8" });
const serverUp = probe.stdout?.includes(":37819");
report("info", "Helper server", serverUp
  ? "optional status server is running on 127.0.0.1:37819 (used by browser preview / opt-in Ollama)"
  : "optional status server not running — NOT required; the desktop app reads status files directly");

const icon = { ok: "✔", warn: "⚠", fail: "✘", info: "·" };
// 9. Snapshot task-source vocabulary. Task identity must be bounded; old
// `status-summary`/model/scrape ownership is a regression even if the text reads well.
try {
  const snapshot = JSON.parse(readFileSync(path.join(dir, "termfleet-cockpit-snapshot.json"), "utf8"));
  const terminals = Array.isArray(snapshot.terminals) ? snapshot.terminals : [];
  const snapshotAge = Date.now() - Number(snapshot.updatedAt || 0);
  const unsupported = terminals
    .map((entry) => String(entry.taskSource ?? "").trim())
    .filter((source) => source && !isCockpitTaskSource(source));
  if (unsupported.length) {
    report(
      snapshotAge <= 30_000 ? "fail" : "info",
      "Task identity sources",
      `unsupported task source(s) in ${snapshotAge <= 30_000 ? "fresh" : "stale"} snapshot: ${Array.from(new Set(unsupported)).join(", ")}`,
    );
  } else if (terminals.length) {
    report("ok", "Task identity sources", "snapshot uses bounded task sources only");
  } else {
    report("info", "Task identity sources", "snapshot has no terminals to inspect");
  }
} catch {
  report("info", "Task identity sources", "no cockpit snapshot to inspect (enable VITE_COCKPIT_SNAPSHOT=1 for live source checks)");
}
// 8. TC-054: agent auto-resume readiness. Every map node that ran an agent must be
//    able to cold-restore ITS OWN conversation (per-pane), not the folder's newest.
try {
  // a) the daemon must carry the sidecar-recovery path. Dev builds strip symbols, so
  //    grep the SOURCE for the fix and flag any built binary older than that source
  //    (a stale binary silently downgrades hand-started agents to bare shells).
  const ptySrc = path.join(ROOT, "src-tauri", "src", "pty.rs");
  const srcHasFix = existsSync(ptySrc) && fileContains(ptySrc, "read_pane_sidecar_recovery");
  if (!srcHasFix) {
    report("fail", "Agent auto-resume (TC-054)", "source is missing the sidecar-recovery path (pty.rs) — the fix was reverted");
  } else {
    const srcMtime = statSync(ptySrc).mtimeMs;
    const bins = ["debug", "release"]
      .map((p) => path.join(ROOT, "src-tauri", "target", p, "terminal-workspace"))
      .filter((b) => existsSync(b));
    const fresh = bins.filter((b) => statSync(b).mtimeMs >= srcMtime);
    if (!bins.length) {
      report("info", "Agent auto-resume (TC-054)", "fix is in source; no daemon binary built yet (dev launcher rebuilds on next launch)");
    } else if (fresh.length) {
      report("ok", "Agent auto-resume (TC-054)", "daemon binary carries the sidecar cold-restore fix (hand-started agents auto-resume)");
    } else {
      report("warn", "Agent auto-resume (TC-054)", "fix is in source but every built daemon binary is OLDER than it — restart via the launcher (rebuilds) so it takes effect");
    }
  }
  // b) how many current map nodes have a recoverable conversation on disk.
  const wjPath = path.join(statusDir(), "..", "workspace.json");
  if (existsSync(wjPath)) {
    const wj = JSON.parse(readFileSync(wjPath, "utf8"));
    let nodes = 0;
    let recoverable = 0;
    for (const tab of wj.tabs ?? []) {
      for (const term of tab.terminals ?? []) {
        nodes += 1;
        const rt = `terminal-${tab.id}-${term.paneId}`;
        try {
          const sc = JSON.parse(readFileSync(paneSidecarPath(rt), "utf8"));
          if (sc && typeof sc.sessionId === "string" && sc.sessionId.trim()) recoverable += 1;
        } catch {
          /* no sidecar → this node never ran an agent; a plain shell is correct */
        }
      }
    }
    report(
      "info",
      "Map node recovery",
      `${recoverable}/${nodes} map node(s) have a resumable agent conversation; each restores its own chat on restart (the rest are plain shells)`,
    );
  }
} catch (error) {
  report("warn", "Agent auto-resume (TC-054)", `could not evaluate recovery readiness (${error.message})`);
}

// 9. TC-055 load guardrail: the daemon's SOFT memory ceiling and current headroom.
//    Soft = when exceeded the kernel throttles the daemon (agents slow), it never
//    kills them. This surfaces pressure BEFORE it bites, so it's never invisible.
try {
  const gib = (bytes) => (bytes / 1024 ** 3).toFixed(1);
  const list =
    spawnSync("systemctl", ["--user", "list-units", "termfleet-daemon-*.service", "--no-legend", "--plain"], {
      encoding: "utf8",
    }).stdout || "";
  const unit = list.split("\n").map((l) => l.trim().split(/\s+/)[0]).find((u) => u && u.endsWith(".service"));
  if (!unit) {
    report("info", "Load guardrail (TC-055)", "no running daemon unit to inspect");
  } else {
    const show =
      spawnSync("systemctl", ["--user", "show", unit, "-p", "MemoryHigh", "-p", "MemoryCurrent"], {
        encoding: "utf8",
      }).stdout || "";
    const high = (show.match(/MemoryHigh=(\S+)/) || [])[1];
    const cur = Number((show.match(/MemoryCurrent=(\d+)/) || [])[1]);
    if (!high || high === "infinity") {
      report(
        "warn",
        "Load guardrail (TC-055)",
        "running daemon has NO soft memory ceiling — it predates the guardrail; relaunch via the launcher to apply it",
      );
    } else {
      const highBytes = Number(high);
      const pct = Number.isFinite(cur) && highBytes ? Math.round((cur / highBytes) * 100) : null;
      const detail = `daemon memory ${gib(cur)}G / ${gib(highBytes)}G soft ceiling${pct !== null ? ` (${pct}%)` : ""} — over the ceiling the daemon throttles, agents are never killed`;
      report(pct !== null && pct >= 85 ? "warn" : "ok", "Load guardrail (TC-055)", detail);
    }
  }
} catch (error) {
  report("info", "Load guardrail (TC-055)", `could not read daemon memory limits (${error.message})`);
}

// 10. TC-055 automatic maintenance: is the reaper+guardrail timer armed?
try {
  const userSessionEnv = {
    ...process.env,
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? "1000"}`,
    DBUS_SESSION_BUS_ADDRESS:
      process.env.DBUS_SESSION_BUS_ADDRESS ||
      `unix:path=${process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? "1000"}`}/bus`,
  };
  const active =
    (spawnSync("systemctl", ["--user", "is-active", "termfleet-reaper.timer"], { encoding: "utf8", env: userSessionEnv }).stdout || "").trim();
  if (active === "active") {
    report("ok", "Auto-maintenance (TC-055)", "reaper+guardrail timer is armed (runs every 15 min)");
  } else {
    report(
      "info",
      "Auto-maintenance (TC-055)",
      "reaper timer not installed — run scripts/install-reaper-timer.sh to run guardrail+reaper automatically every 15 min",
    );
  }
} catch (error) {
  report("info", "Auto-maintenance (TC-055)", `could not check reaper timer (${error.message})`);
}

// TC-060: the vendor session records are fallible probes. Public docs already
// disagree with reality about them, so drift must be loud, not silent.
{
  const probeFor = (root, depth, needles, label) => {
    let newest = null;
    const walk = (dir, level) => {
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (level > 0) walk(full, level - 1); continue; }
        if (!entry.name.endsWith(".jsonl")) continue;
        const stat = statSync(full);
        if (!newest || stat.mtimeMs > newest.mtimeMs) newest = { full, mtimeMs: stat.mtimeMs };
      }
    };
    walk(root, depth);
    if (!newest) { report("info", label, "no session records on this machine yet"); return; }
    const size = statSync(newest.full).size;
    const take = Math.min(262144, size);
    const buf = Buffer.alloc(take);
    const fd = openSync(newest.full, "r");
    readSync(fd, buf, 0, take, size - take);
    closeSync(fd);
    const text = buf.toString("utf8");
    if (needles.some((needle) => text.includes(needle))) {
      report("ok", label, "the cockpit can still read this provider's own session record");
    } else {
      report("warn", label, `probes ${needles.join(", ")} found nothing in the newest session — the format may have changed, task lines will fall back`);
    }
  };
  probeFor(path.join(os.homedir(), ".claude", "projects"), 2, ['"tool_use"', '"ai-title"', '"last-prompt"'], "Session record (Claude)");
  probeFor(path.join(os.homedir(), ".codex", "sessions"), 4, ['"event_msg"', '"task_started"', '"task_complete"', '"agent_message"', '"user_message"', '"function_call"'], "Session record (Codex)");
}

// How many panes can the Task row actually speak for? A record with a conversation id
// whose session file is still on disk is a pane the ladder can describe; one without is
// a pane that will honestly say nothing. Counting it here is what turns "the tasks are
// broken again" into a number. The rungs themselves are never re-implemented here —
// `npm run cockpit:why` renders the real resolver over these same records.
{
  const findRecord = (root, depth, matches) => {
    let entries;
    try { entries = readdirSync(root, { withFileTypes: true }); } catch { return null; }
    const dirs = [];
    for (const entry of entries) {
      if (entry.isDirectory()) { dirs.push(path.join(root, entry.name)); continue; }
      if (matches(entry.name)) return path.join(root, entry.name);
    }
    if (depth === 0) return null;
    for (const dir of dirs) {
      const found = findRecord(dir, depth - 1, matches);
      if (found) return found;
    }
    return null;
  };
  let live = 0;
  let describable = 0;
  try {
    for (const name of readdirSync(statusDir())) {
      if (!name.startsWith("pane-") || !name.endsWith(".json")) continue;
      let record;
      try { record = JSON.parse(readFileSync(path.join(statusDir(), name), "utf8")); } catch { continue; }
      // "Live" = the pane's own record is inside the 30-minute freshness window.
      if (Date.now() - Number(record.updatedAt ?? 0) > 30 * 60 * 1000) continue;
      live += 1;
      const id = typeof record.sessionId === "string" ? record.sessionId : "";
      if (!id) continue;
      const found =
        findRecord(path.join(os.homedir(), ".claude", "projects"), 2, (file) => file === `${id}.jsonl`) ??
        findRecord(path.join(os.homedir(), ".codex", "sessions"), 4, (file) => file.startsWith("rollout-") && file.endsWith(`-${id}.jsonl`));
      if (found) describable += 1;
    }
  } catch {
    // No status directory yet — nothing to report.
  }
  if (live === 0) {
    report("info", "Task line coverage", "no active terminals recorded in the last 30 minutes");
  } else if (describable === live) {
    report("ok", "Task line coverage", `${describable}/${live} active terminal(s) have a readable session record — the Task row can state what each is about`);
  } else {
    report(
      describable * 2 >= live ? "info" : "warn",
      "Task line coverage",
      `${describable}/${live} active terminal(s) have a readable session record; the rest can only show what their own status file carries — run \`npm run cockpit:why\` for the per-pane reason`,
    );
  }
}

{
  // lean-ctx jails each agent session to its start folder plus allow_paths; a session
  // opened in one project cannot read a sibling project unless the shared parent is listed.
  const cfgPath = path.join(os.homedir(), ".config", "lean-ctx", "config.toml");
  const parts = ROOT.split(path.sep);
  const i = parts.lastIndexOf("my-projects");
  const projectsRoot = i > 0 ? parts.slice(0, i + 1).join(path.sep) : null;
  if (!existsSync(cfgPath) || !projectsRoot) {
    report("info", "Cross-project access", "lean-ctx config or projects folder not found — skipped");
  } else {
    const cfg = readFileSync(cfgPath, "utf8");
    const listed = ["allow_paths", "extra_roots"].flatMap((key) => {
      const m = cfg.match(new RegExp(`^${key}\\s*=\\s*\\[([^\\]]*)\\]`, "m"));
      return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
    });
    const covered = listed.some((r) => projectsRoot === r || projectsRoot.startsWith(r + path.sep));
    report(
      covered ? "ok" : "warn",
      "Cross-project access",
      covered
        ? "agent sessions may read sibling projects (projects folder is in the lean-ctx allowed list)"
        : `agent sessions are fenced to their own project — add "${projectsRoot}" to allow_paths in ${cfgPath}`,
    );
  }
}

{
  // S2.160 (TF-252): an owner message the admission gate held must be with Noam as a question, never resting in silence.
  const botsDir = path.join(process.env.TERMCONTROL_CONFIG || path.join(os.homedir(), ".config", "termcontrol"), "bots");
  try {
    const { heldOwnerMessages } = await import("./lib/held-owner-messages.mjs");
    const rows = heldOwnerMessages(botsDir);
    const unreadable = rows.filter((r) => r.error), held = rows.filter((r) => !r.error);
    const silent = held.reduce((n, r) => n + r.silent, 0), asked = held.reduce((n, r) => n + r.asked, 0);
    if (silent) report("fail", "Held owner messages", `${silent} message(s) of Noam's held with no question to him (${held.filter((r) => r.silent).map((r) => `${r.id}: ${r.silent}`).join(", ")}) — the bridge asks about them on its next sweep; if this stays, the bridge runs code from before S2.160`);
    else if (asked) report("info", "Held owner messages", `${asked} held message(s), each waiting on his answer to its own question card`);
    else report("ok", "Held owner messages", "no owner message is held");
    if (unreadable.length) report("warn", "Held owner messages", `could not read the chat of ${unreadable.map((r) => r.id).join(", ")}`);
  } catch (error) {
    report("warn", "Held owner messages", `not checked: ${String(error?.message || error).slice(0, 160)}`);
  }
}

{
  // E2E Dogfood Gate Layer 1: high-signal TermControl chat invariants over the last 48h.
  const tcConfig = process.env.TERMCONTROL_CONFIG || path.join(os.homedir(), ".config", "termcontrol");
  try {
    const { scanChatInvariants } = await import("./lib/chat-invariants-watchdog.mjs");
    const findings = scanChatInvariants(tcConfig);
    if (!findings.length) {
      report("ok", "Chat invariants (48h)", "0 raw tag leaks, 0 masked OAuth errors, 0 blocked system taps");
    } else {
      const counts = findings.reduce((acc, f) => { acc[f.code] = (acc[f.code] || 0) + 1; return acc; }, {});
      const summary = Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(", ");
      report("warn", "Chat invariants (48h)", `${findings.length} finding(s) in recent history (${summary})`);
    }
  } catch (error) {
    report("warn", "Chat invariants (48h)", `not checked: ${String(error?.message || error).slice(0, 160)}`);
  }
}

let failed = 0;
let warned = 0;
for (const { level, name, detail } of results) {
  if (level === "fail") failed += 1;
  if (level === "warn") warned += 1;
  process.stdout.write(`${icon[level]} ${name}: ${detail}\n`);
}
process.stdout.write(
  failed ? `\nDOCTOR_FAIL (${failed} failure(s), ${warned} warning(s))\n`
  : warned ? `\nDOCTOR_WARN (${warned} warning(s) — titles/tasks may look stale until addressed)\n`
  : "\nDOCTOR_OK — status pipeline wiring is healthy\n",
);
process.exit(failed ? 1 : 0);

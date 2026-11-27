use crate::daemon::{
    daemon_ensure_running as current_daemon_ensure_running, daemon_socket_path,
    daemon_status as current_daemon_status, send_daemon_request, DaemonRequest, DaemonResponse,
    DaemonStatus,
};
use crate::daemon_ipc::{self, LocalStream};
use crate::platform_paths;
use crate::user_config;
use crate::pty::{
    list_persisted_sessions,
    AgentRecoveryManifestUpdate, PersistedSessionSummary, PtyManager, PtyOutputChunk,
    PtySessionEvent, PtySessionSummary,
};
use crate::vt_grid::{GridManager, Osc52ClipboardCopy, DEFAULT_COLS, DEFAULT_ROWS};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::Shutdown;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::ipc::Channel;
use tauri::State;

/// Close the entire desktop process after the frontend has completed its
/// bounded persistence barrier. Destroying the last window alone leaves the
/// Tauri event loop alive, which makes the dock report a phantom app.
#[tauri::command]
pub fn exit_application(app: tauri::AppHandle) {
    eprintln!("termfleet.lifecycle exit_application requested code=0");
    app.exit(0);
}

/// Session id of the terminal that currently owns the keyboard (or `None`). Held
/// in an Arc so the Linux GTK key interceptor and the `set_focused_terminal`
/// command share one cell. See `gtk_keys` for why Tab must be handled in GTK.
#[derive(Clone, Default)]
pub struct FocusedTerminalState(pub Arc<Mutex<Option<String>>>);

/// Frontend tells the backend which terminal owns the keyboard, so the GTK
/// Tab-interceptor only claims Tab while a terminal is focused.
#[tauri::command]
pub fn set_focused_terminal(state: State<'_, FocusedTerminalState>, id: Option<String>) {
    let mut focused = state.0.lock().unwrap();
    if *focused == id {
        return;
    }
    append_paste_log(&format!(
        "focus.set terminal={}",
        id.as_deref().unwrap_or("-")
    ));
    *focused = id;
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    name: String,
    path: String,
    is_dir: bool,
    is_hidden: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProviderStatus {
    pub(crate) id: String,
    label: String,
    command: Option<String>,
    pub(crate) available: bool,
    pub(crate) message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkstreamGitContext {
    cwd: String,
    git_root: Option<String>,
    git_branch: Option<String>,
    git_dirty: Option<bool>,
    git_branch_exists: Option<bool>,
    git_has_commits: Option<bool>,
    git_has_conflicts: Option<bool>,
    worktree_path: Option<String>,
    isolation_status: Option<String>,
    isolation_note: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeCleanupResult {
    status: String,
    note: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemPressureSnapshot {
    cpu_count: usize,
    load_average_1m: Option<f64>,
    mem_total_bytes: Option<u64>,
    mem_available_bytes: Option<u64>,
    swap_total_bytes: Option<u64>,
    swap_free_bytes: Option<u64>,
    swap_used_bytes: Option<u64>,
    cpu_some_avg10: Option<f64>,
    memory_some_avg10: Option<f64>,
    io_some_avg10: Option<f64>,
    procs_running: Option<u64>,
    procs_blocked: Option<u64>,
}

fn parse_meminfo_bytes(contents: &str) -> HashMap<String, u64> {
    contents
        .lines()
        .filter_map(|line| {
            let (key, rest) = line.split_once(':')?;
            let value_kib = rest
                .split_whitespace()
                .next()
                .and_then(|value| value.parse::<u64>().ok())?;
            Some((key.to_string(), value_kib.saturating_mul(1024)))
        })
        .collect()
}

fn parse_pressure_avg10(contents: &str) -> Option<f64> {
    contents
        .lines()
        .find(|line| line.starts_with("some "))
        .and_then(|line| {
            line.split_whitespace()
                .find_map(|part| part.strip_prefix("avg10="))
        })
        .and_then(|value| value.parse::<f64>().ok())
}

fn read_pressure_avg10(path: &str) -> Option<f64> {
    fs::read_to_string(path)
        .ok()
        .and_then(|contents| parse_pressure_avg10(&contents))
}

fn read_load_average_1m() -> Option<f64> {
    fs::read_to_string("/proc/loadavg")
        .ok()
        .and_then(|contents| contents.split_whitespace().next()?.parse::<f64>().ok())
}

fn read_proc_stat_counts() -> (Option<u64>, Option<u64>) {
    let Ok(contents) = fs::read_to_string("/proc/stat") else {
        return (None, None);
    };
    let mut running = None;
    let mut blocked = None;
    for line in contents.lines() {
        if let Some(value) = line.strip_prefix("procs_running ") {
            running = value.trim().parse::<u64>().ok();
        }
        if let Some(value) = line.strip_prefix("procs_blocked ") {
            blocked = value.trim().parse::<u64>().ok();
        }
    }
    (running, blocked)
}

#[tauri::command]
pub fn system_pressure_snapshot() -> SystemPressureSnapshot {
    let meminfo = fs::read_to_string("/proc/meminfo")
        .map(|contents| parse_meminfo_bytes(&contents))
        .unwrap_or_default();
    let swap_total_bytes = meminfo.get("SwapTotal").copied();
    let swap_free_bytes = meminfo.get("SwapFree").copied();
    let swap_used_bytes = match (swap_total_bytes, swap_free_bytes) {
        (Some(total), Some(free)) => Some(total.saturating_sub(free)),
        _ => None,
    };
    let (procs_running, procs_blocked) = read_proc_stat_counts();

    SystemPressureSnapshot {
        cpu_count: std::thread::available_parallelism()
            .map(|count| count.get())
            .unwrap_or(1),
        load_average_1m: read_load_average_1m(),
        mem_total_bytes: meminfo.get("MemTotal").copied(),
        mem_available_bytes: meminfo.get("MemAvailable").copied(),
        swap_total_bytes,
        swap_free_bytes,
        swap_used_bytes,
        cpu_some_avg10: read_pressure_avg10("/proc/pressure/cpu"),
        memory_some_avg10: read_pressure_avg10("/proc/pressure/memory"),
        io_some_avg10: read_pressure_avg10("/proc/pressure/io"),
        procs_running,
        procs_blocked,
    }
}

fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn git_output(cwd: &PathBuf, args: &[&str]) -> Option<String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(cwd)
        .args(args)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

fn git_status_facts(cwd: &PathBuf) -> (Option<bool>, Option<bool>) {
    let output = match Command::new("git")
        .arg("-C")
        .arg(cwd)
        .args(["status", "--porcelain=v1"])
        .output()
    {
        Ok(output) if output.status.success() => output,
        _ => return (None, None),
    };
    let status = String::from_utf8_lossy(&output.stdout);
    let (dirty, conflicts) = parse_git_status_facts(&status);
    (Some(dirty), Some(conflicts))
}

fn parse_git_status_facts(status: &str) -> (bool, bool) {
    let dirty = !status.trim().is_empty();
    let conflicts = status.lines().any(|line| {
        let bytes = line.as_bytes();
        bytes.first().is_some_and(|byte| *byte == b'U')
            || bytes.get(1).is_some_and(|byte| *byte == b'U')
            || line.starts_with("AA ")
            || line.starts_with("DD ")
    });
    (dirty, conflicts)
}

fn sanitize_worktree_segment(value: &str) -> String {
    let mut sanitized = value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>();
    while sanitized.contains("--") {
        sanitized = sanitized.replace("--", "-");
    }
    sanitized.trim_matches('-').to_string()
}

fn worktree_target_for(git_root: &PathBuf, run_id: &str) -> Result<PathBuf, String> {
    let repo_name = git_root
        .file_name()
        .and_then(|name| name.to_str())
        .map(sanitize_worktree_segment)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "repo".to_string());
    let run_segment = sanitize_worktree_segment(run_id);
    if run_segment.is_empty() {
        return Err("Run id is required for dedicated worktree provisioning".to_string());
    }
    let parent = git_root
        .parent()
        .ok_or_else(|| "Git root has no parent directory for worktree storage".to_string())?;
    Ok(parent
        .join(".termfleet-worktrees")
        .join(repo_name)
        .join(run_segment))
}

fn worktree_branch_for(run_id: &str) -> String {
    format!("termfleet/{}", sanitize_worktree_segment(run_id))
}

fn is_managed_termfleet_worktree_path(path: &PathBuf) -> bool {
    path.components().any(|component| {
        component
            .as_os_str()
            .to_str()
            .map(|part| part == ".termfleet-worktrees")
            .unwrap_or(false)
    })
}

fn context_for_cwd(cwd: PathBuf) -> WorkstreamGitContext {
    let cwd = cwd.canonicalize().unwrap_or(cwd);
    let cwd_string = cwd.display().to_string();
    let git_root = git_output(&cwd, &["rev-parse", "--show-toplevel"]);
    let git_branch = git_output(&cwd, &["branch", "--show-current"])
        .or_else(|| git_output(&cwd, &["rev-parse", "--short", "HEAD"]));
    let (git_dirty, git_has_conflicts) = if git_root.is_some() {
        git_status_facts(&cwd)
    } else {
        (None, None)
    };
    let git_branch_exists = git_branch.as_ref().map(|branch| {
        git_output(
            &cwd,
            &["show-ref", "--verify", &format!("refs/heads/{branch}")],
        )
        .is_some()
    });
    let git_has_commits = git_root
        .as_ref()
        .map(|_| git_output(&cwd, &["rev-parse", "--verify", "HEAD"]).is_some());
    let worktree_path = git_root
        .as_ref()
        .and_then(|_| git_output(&cwd, &["rev-parse", "--show-toplevel"]));

    WorkstreamGitContext {
        cwd: cwd_string,
        git_root,
        git_branch,
        git_dirty,
        git_branch_exists,
        git_has_commits,
        git_has_conflicts,
        worktree_path,
        isolation_status: None,
        isolation_note: None,
    }
}

#[tauri::command]
pub fn workstream_git_context(cwd: Option<String>) -> Result<WorkstreamGitContext, String> {
    let cwd = match cwd {
        Some(value) if !value.trim().is_empty() => PathBuf::from(value),
        _ => std::env::current_dir().map_err(|error| error.to_string())?,
    };
    Ok(context_for_cwd(cwd))
}

#[tauri::command]
pub fn workstream_prepare_dedicated_worktree(
    cwd: Option<String>,
    run_id: String,
) -> Result<WorkstreamGitContext, String> {
    let cwd = match cwd {
        Some(value) if !value.trim().is_empty() => PathBuf::from(value),
        _ => std::env::current_dir().map_err(|error| error.to_string())?,
    };
    let base = context_for_cwd(cwd.clone());
    let Some(git_root) = base.git_root.as_ref() else {
        return Ok(WorkstreamGitContext {
            isolation_status: Some("unavailable".to_string()),
            isolation_note: Some("Dedicated worktree requires a Git repository.".to_string()),
            ..base
        });
    };

    let git_root_path = PathBuf::from(git_root);
    let target = worktree_target_for(&git_root_path, &run_id)?;
    if target.exists() {
        let is_ready_worktree = target.join(".git").exists();
        let is_empty = fs::read_dir(&target)
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(false);
        if !is_ready_worktree && !is_empty {
            return Ok(WorkstreamGitContext {
                isolation_status: Some("unavailable".to_string()),
                isolation_note: Some(format!(
                    "Dedicated worktree target already exists and is not empty: {}",
                    target.display()
                )),
                ..base
            });
        }
    }

    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    if !target.join(".git").exists() {
        let branch = worktree_branch_for(&run_id);
        let output = Command::new("git")
            .arg("-C")
            .arg(&git_root_path)
            .args(["worktree", "add", "-b"])
            .arg(&branch)
            .arg(&target)
            .arg("HEAD")
            .output()
            .map_err(|error| error.to_string())?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Ok(WorkstreamGitContext {
                isolation_status: Some("unavailable".to_string()),
                isolation_note: Some(if stderr.is_empty() {
                    "git worktree add failed".to_string()
                } else {
                    stderr
                }),
                ..base
            });
        }
    }

    let mut prepared = context_for_cwd(target.clone());
    prepared.isolation_status = Some("ready".to_string());
    prepared.isolation_note = Some(format!("Dedicated worktree ready at {}", target.display()));
    Ok(prepared)
}

#[tauri::command]
pub fn workstream_remove_dedicated_worktree(path: String) -> Result<WorktreeCleanupResult, String> {
    let target = PathBuf::from(path);
    let target = target.canonicalize().map_err(|error| error.to_string())?;
    if !is_managed_termfleet_worktree_path(&target) {
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: format!(
                "Refusing to remove unmanaged worktree path: {}",
                target.display()
            ),
        });
    }
    if !target.join(".git").exists() {
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: format!(
                "Refusing to remove path without worktree metadata: {}",
                target.display()
            ),
        });
    }
    let dirty = git_output(&target, &["status", "--porcelain"]).unwrap_or_default();
    if !dirty.trim().is_empty() {
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: "Refusing to remove dirty worktree; commit, stash, or clean it first."
                .to_string(),
        });
    }

    let command_cwd = git_output(
        &target,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )
    .map(PathBuf::from)
    .and_then(|path| {
        if path.file_name().and_then(|name| name.to_str()) == Some(".git") {
            path.parent().map(|parent| parent.to_path_buf())
        } else {
            Some(path)
        }
    })
    .ok_or_else(|| "Could not resolve owning Git repository for worktree cleanup".to_string())?;
    let output = Command::new("git")
        .arg("-C")
        .arg(command_cwd)
        .args(["worktree", "remove"])
        .arg(&target)
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: if stderr.is_empty() {
                "git worktree remove failed".to_string()
            } else {
                stderr
            },
        });
    }

    Ok(WorktreeCleanupResult {
        status: "removed".to_string(),
        note: format!("Removed dedicated worktree {}", target.display()),
    })
}

/// Which agent is actually running in a pane, read from the process table.
///
/// This is what makes a HAND-STARTED agent work with no setup: the operator just
/// types `opencode`, and the pane is recognised immediately — no plugin, no restart,
/// no special launch command. Returns None for a plain shell.
// Off the main thread (TF-044): a sync Tauri command runs on the UI thread, so one
// slow read (a 338 MB Codex log) queued every other status request behind it.
#[tauri::command(async)]
pub fn pane_agent_provider(pane_id: String) -> Option<String> {
    match daemon_pane_root(&pane_id) {
        DaemonPaneRoot::Verified(pid) => crate::pane_process::agent_provider_for_process_tree(pid),
        DaemonPaneRoot::Unverified => None,
        DaemonPaneRoot::Missing => crate::pane_process::pane_agent_provider(&pane_id),
    }
}

/// Running / Waiting / Idle for a Codex pane, read from Codex's own live session
/// log and the process table — true even when status hooks are off and the pane is
/// not on screen (TF-044). None for other agents, plain shells, or no readable log.
// Off the main thread (TF-044): a sync Tauri command runs on the UI thread, so one
// slow read (a 338 MB Codex log) queued every other status request behind it.
#[tauri::command(async)]
pub fn pane_agent_lifecycle(pane_id: String) -> Option<PaneAgentLifecycle> {
    let owner = match daemon_pane_root(&pane_id) {
        DaemonPaneRoot::Verified(pid) => crate::pane_process::agent_provider_owner_for_process_tree(pid),
        DaemonPaneRoot::Unverified => None,
        DaemonPaneRoot::Missing => crate::pane_process::pane_agent_owner(&pane_id),
    }?;
    if owner.provider != "codex" {
        return None;
    }
    crate::agent_lifecycle::codex_lifecycle_report(owner.provider_pid).map(|(state, written_ms)| {
        PaneAgentLifecycle {
            state: state.as_str().to_string(),
            updated_at_ms: written_ms,
        }
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneAgentLifecycle {
    pub state: String,
    pub updated_at_ms: i64,
}

/// The exact top-level agent runtime identity currently running in a pane.
/// Two authoritative daemon observations must agree on the same live child.
/// The daemon reaps a child before recording its exit, so this second read
/// closes the brief reap-to-status window in which Linux could reuse its PID.
fn live_session_root_pid_with(
    first: &[PtySessionSummary],
    second: &[PtySessionSummary],
    pane_id: &str,
    process_is_owned: impl Fn(&PtySessionSummary, u32) -> bool,
) -> Option<u32> {
    let first_session = first
        .iter()
        .find(|session| session.id == pane_id && session.last_exit.is_none())?;
    let pid = first_session.pid?;
    let second_session = second.iter().find(|session| {
        session.id == pane_id && session.last_exit.is_none() && session.pid == Some(pid)
    })?;
    process_is_owned(second_session, pid).then_some(pid)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DaemonPaneRoot {
    Missing,
    Unverified,
    Verified(u32),
}

fn classify_daemon_pane_with(
    first: &[PtySessionSummary],
    second: &[PtySessionSummary],
    pane_id: &str,
    process_is_owned: impl Fn(&PtySessionSummary, u32) -> bool,
) -> DaemonPaneRoot {
    if !first.iter().any(|session| session.id == pane_id)
        && !second.iter().any(|session| session.id == pane_id)
    {
        return DaemonPaneRoot::Missing;
    }
    live_session_root_pid_with(first, second, pane_id, process_is_owned)
        .map(DaemonPaneRoot::Verified)
        .unwrap_or(DaemonPaneRoot::Unverified)
}

fn daemon_pane_root(pane_id: &str) -> DaemonPaneRoot {
    let Ok(DaemonResponse::ListSessions { sessions: first }) =
        send_daemon_request(DaemonRequest::ListSessions)
    else {
        // A transient IPC failure is not proof that no daemon owns this pane.
        // Fail closed instead of borrowing a potentially stale env identity.
        return DaemonPaneRoot::Unverified;
    };
    let Some(daemon_pid) = current_daemon_status().pid else {
        return DaemonPaneRoot::Unverified;
    };
    let Ok(DaemonResponse::ListSessions { sessions: second }) =
        send_daemon_request(DaemonRequest::ListSessions)
    else {
        return DaemonPaneRoot::Unverified;
    };
    classify_daemon_pane_with(&first, &second, pane_id, |_, pid| {
        crate::pane_process::process_has_parent(pid, daemon_pid)
    })
}

/// Exact daemon pane ownership is mandatory for the lifecycle observer.
pub(crate) fn session_observer_pid(pane_id:&str,provider:&str,session_id:&str,binding_pane:&str)->Option<u32> {
 let DaemonPaneRoot::Verified(root)=daemon_pane_root(pane_id) else {return None;};
 if let Some(owner)=crate::pane_process::agent_runtime_owner_for_process_tree(root) {
  return (owner.provider==provider && owner.provider_session_id==session_id && process_has_status_binding(owner.provider_pid,binding_pane)).then_some(owner.provider_pid);
 }
 let owner=crate::pane_process::agent_provider_owner_for_process_tree(root)?;
 (owner.provider==provider && process_has_status_binding(owner.provider_pid,binding_pane)).then_some(owner.provider_pid)
}

fn process_has_status_binding(pid:u32,pane:&str)->bool {
 let expected=format!("TERMFLEET_PANE_ID={pane}");
 std::fs::read(format!("/proc/{pid}/environ")).ok().is_some_and(|bytes|bytes.split(|b|*b==0).any(|field|field==expected.as_bytes()))
}

#[tauri::command]
pub fn pane_agent_runtime_info(
    pane_id: String,
) -> Option<crate::pane_process::PaneAgentRuntimeInfo> {
    match daemon_pane_root(&pane_id) {
        DaemonPaneRoot::Verified(pid) => {
            crate::pane_process::agent_runtime_info_for_process_tree(pid)
        }
        DaemonPaneRoot::Unverified => None,
        DaemonPaneRoot::Missing => crate::pane_process::pane_agent_runtime_info(&pane_id),
    }
}

#[tauri::command]
pub fn agent_provider_statuses() -> Vec<AgentProviderStatus> {
    let adapter_path = std::env::current_dir()
        .ok()
        .map(|dir| dir.join("scripts").join("agent-provider-adapter.sh"));
    [
        ("codex", "Codex", "codex"),
        ("claude", "Claude", "claude"),
        ("opencode", "OpenCode", "opencode"),
    ]
    .into_iter()
    .map(|(id, label, command)| {
        let check = format!("command -v {command}");
        let output = Command::new("sh").args(["-lc", check.as_str()]).output();
        match output {
            Ok(result) if result.status.success() => {
                let path = String::from_utf8_lossy(&result.stdout).trim().to_string();
                AgentProviderStatus {
                    id: id.to_string(),
                    label: label.to_string(),
                    command: adapter_path
                        .as_ref()
                        .map(|path| {
                            format!("sh {} {command}", shell_quote(&path.display().to_string()))
                        })
                        .or_else(|| Some(command.to_string())),
                    available: true,
                    message: if path.is_empty() {
                        format!("{command} is available")
                    } else {
                        path
                    },
                }
            }
            Ok(_) => AgentProviderStatus {
                id: id.to_string(),
                label: label.to_string(),
                command: Some(command.to_string()),
                available: false,
                message: format!("{command} not found on PATH"),
            },
            Err(error) => AgentProviderStatus {
                id: id.to_string(),
                label: label.to_string(),
                command: Some(command.to_string()),
                available: false,
                message: format!("could not check {command}: {error}"),
            },
        }
    })
    .collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyEnsureResult {
    id: String,
    reused: bool,
    // Current PTY winsize (None if not reported). The map projection reattaches
    // a reused session at this size to avoid shrinking a wide alt-screen TUI.
    cols: Option<u16>,
    rows: Option<u16>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyStreamEvent {
    data: String,
    snapshot: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRecoveryManifestPayload {
    id: String,
    cwd: Option<String>,
    provider: Option<String>,
    launch_profile: Option<String>,
    provider_session_id: Option<String>,
    original_command: Option<String>,
    mission: Option<String>,
    dropoff_path: Option<String>,
    sanitized_resume_command: Option<String>,
    restore_status: Option<String>,
    restore_failure_reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DaemonInputEvent {
    id: String,
    data: String,
    seq_ids: Option<Vec<u64>>,
}

pub const DAEMON_INPUT_EVENT: &str = "terminal-workspace-daemon-input";
pub const TERMINAL_LATENCY_TRACE_EVENT: &str = "terminal-workspace-latency-trace";
static DAEMON_INPUT_SENDER: OnceLock<Sender<DaemonInputEvent>> = OnceLock::new();
static LATENCY_TRACE_RETENTION_CLEANUP: OnceLock<()> = OnceLock::new();

pub fn start_daemon_input_worker() {
    let _ = DAEMON_INPUT_SENDER.get_or_init(|| {
        let (sender, receiver) = mpsc::channel::<DaemonInputEvent>();
        std::thread::spawn(move || {
            let mut streams = HashMap::<String, LocalStream>::new();
            for payload in receiver {
                trace_terminal_latency(
                    "tauri.daemon.input.worker.write.start",
                    &format!(
                        "id={} bytes={} seq_ids={:?}",
                        payload.id,
                        payload.data.len(),
                        payload.seq_ids
                    ),
                );
                if let Err(error) = write_daemon_input_stream(
                    &mut streams,
                    payload.id,
                    payload.data,
                    payload.seq_ids,
                ) {
                    eprintln!("terminal workspace daemon input write failed: {error}");
                    trace_terminal_latency("tauri.daemon.input.worker.write.failed", &error);
                } else {
                    trace_terminal_latency("tauri.daemon.input.worker.write.end", "{}");
                }
            }
        });
        sender
    });
}

fn write_daemon_input_stream(
    streams: &mut HashMap<String, LocalStream>,
    id: String,
    data: String,
    seq_ids: Option<Vec<u64>>,
) -> Result<(), String> {
    let bytes = data.into_bytes();
    let input_observation=crate::session_native::capture_input(&id,&bytes);
    for attempt in 0..2 {
        if !streams.contains_key(&id) {
            streams.insert(id.clone(), open_daemon_input_stream(&id)?);
        }

        let stream = streams
            .get_mut(&id)
            .ok_or_else(|| format!("input stream for {id} was not opened"))?;

        match stream.write_all(&bytes) {
            Ok(()) => {crate::session_native::commit_input(&id,input_observation);return Ok(());}
            Err(error) if attempt == 0 => {
                streams.remove(&id);
                trace_terminal_latency(
                    "tauri.daemon.input.stream.reopen",
                    &format!("id={id} seq_ids={seq_ids:?} error={error}"),
                );
            }
            Err(error) => return Err(error.to_string()),
        }
    }

    Err(format!("input stream write failed for {id}"))
}

fn open_daemon_input_stream(id: &str) -> Result<LocalStream, String> {
    let socket_path = daemon_socket_path();
    let mut stream = daemon_ipc::connect(&socket_path).map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(std::time::Duration::from_millis(700)))
        .map_err(|error| error.to_string())?;
    let request = serde_json::to_vec(&DaemonRequest::InputStream { id: id.to_string() })
        .map_err(|error| error.to_string())?;
    stream
        .write_all(&request)
        .and_then(|()| stream.write_all(b"\n"))
        .map_err(|error| error.to_string())?;
    trace_terminal_latency("tauri.daemon.input.stream.open", &format!("id={id}"));
    Ok(stream)
}

pub fn handle_daemon_input_event(payload: &str) {
    let payload = match serde_json::from_str::<DaemonInputEvent>(payload) {
        Ok(payload) => payload,
        Err(error) => {
            eprintln!("terminal workspace daemon input payload parse failed: {error}");
            return;
        }
    };

    trace_terminal_latency(
        "tauri.daemon.input.event.receive",
        &daemon_input_trace_details(&payload),
    );

    if let Some(sender) = DAEMON_INPUT_SENDER.get() {
        trace_terminal_latency(
            "tauri.daemon.input.event.parsed",
            &format!(
                "id={} bytes={} seq_ids={:?}",
                payload.id,
                payload.data.len(),
                payload.seq_ids
            ),
        );
        if sender.send(payload).is_ok() {
            trace_terminal_latency("tauri.daemon.input.event.queued", "{}");
            return;
        }
    }

    eprintln!("terminal workspace daemon input worker is unavailable");
}

fn daemon_input_trace_details(payload: &DaemonInputEvent) -> String {
    format!(
        "id={} bytes={} seq_ids={:?}",
        payload.id,
        payload.data.len(),
        payload.seq_ids
    )
}

pub fn handle_terminal_latency_trace_event(payload: &str) {
    if !terminal_latency_trace_enabled() {
        return;
    }

    let mut value = match serde_json::from_str::<serde_json::Value>(payload) {
        Ok(value) => value,
        Err(error) => {
            eprintln!("terminal workspace latency trace payload parse failed: {error}");
            return;
        }
    };

    sanitize_latency_trace_value(&mut value);
    if let Some(object) = value.as_object_mut() {
        object.insert("rustEpochMs".to_string(), serde_json::json!(epoch_ms()));
    }

    if let Ok(line) = serde_json::to_string(&value) {
        append_latency_trace_line(&line);
    }
}

fn sanitize_latency_trace_value(value: &mut serde_json::Value) {
    if let Some(object) = value.as_object_mut() {
        let names = object.keys().cloned().collect::<Vec<_>>();
        for name in names {
            let field = name.to_ascii_lowercase();
            if matches!(field.as_str(), "data" | "datapreview" | "text" | "output" | "command" | "paste" | "payload" | "key")
                || field.ends_with("preview")
                || field.ends_with("payload")
            {
                if field == "data" {
                    if let Some(data) = object.get(&name).and_then(serde_json::Value::as_str) {
                        object.insert("dataLength".into(), serde_json::json!(data.len()));
                    }
                } else if field == "key" {
                    if let Some(key) = object.get(&name).and_then(serde_json::Value::as_str) {
                        object.insert("keyCategory".into(), serde_json::json!(
                            if key.chars().count() == 1 { "printable" } else { "named" }
                        ));
                    }
                }
                object.remove(&name);
            } else if let Some(nested) = object.get_mut(&name) {
                sanitize_latency_trace_value(nested);
            }
        }
    } else if let Some(items) = value.as_array_mut() {
        for item in items {
            sanitize_latency_trace_value(item);
        }
    }
}

pub fn trace_terminal_latency(label: &str, details: &str) {
    if !terminal_latency_trace_enabled() {
        return;
    }

    let line = serde_json::json!({
        "label": label,
        "rustEpochMs": epoch_ms(),
        "details": truncate_trace_detail(details),
    });
    append_latency_trace_line(&line.to_string());
}

fn truncate_trace_detail(details: &str) -> String {
    const MAX_TRACE_DETAIL: usize = 160;
    if details.len() <= MAX_TRACE_DETAIL {
        return details.to_string();
    }
    let boundary = details
        .char_indices()
        .map(|(index, _)| index)
        .take_while(|index| *index <= MAX_TRACE_DETAIL)
        .last()
        .unwrap_or(0);
    format!("{}...", &details[..boundary])
}

fn append_latency_trace_line(line: &str) {
    const MAX_TRACE_FILE_BYTES: u64 = 1024 * 1024;
    const TRACE_TAIL_BYTES: usize = 512 * 1024;
    cleanup_stale_latency_trace_files();
    let path = platform_paths::latency_trace_path(
        std::process::id(),
        &current_thread_trace_id(),
    );
    if let Ok(metadata) = fs::metadata(&path) {
        if metadata.len() >= MAX_TRACE_FILE_BYTES {
            let _ = trim_latency_trace_file(&path, TRACE_TAIL_BYTES);
        }
    }
    let _ = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .and_then(|mut file| writeln!(file, "{line}"));
}

fn trim_latency_trace_file(path: &std::path::Path, keep_bytes: usize) -> std::io::Result<()> {
    let contents = fs::read(path)?;
    let start = contents.len().saturating_sub(keep_bytes);
    let start = contents[start..]
        .iter()
        .position(|byte| *byte == b'\n')
        .map(|offset| start + offset + 1)
        .unwrap_or(contents.len());
    fs::write(path, &contents[start..])
}

fn cleanup_stale_latency_trace_files() {
    LATENCY_TRACE_RETENTION_CLEANUP.get_or_init(|| {
        const RETENTION: std::time::Duration = std::time::Duration::from_secs(2 * 24 * 60 * 60);
        let directory = std::env::temp_dir();
        let Ok(entries) = fs::read_dir(directory) else {
            return;
        };
        let now = std::time::SystemTime::now();
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if !name.starts_with("terminal-workspace-latency-trace-")
                || !name.ends_with(".jsonl")
            {
                continue;
            }
            let Ok(metadata) = entry.metadata() else {
                continue;
            };
            if metadata
                .modified()
                .ok()
                .and_then(|modified| now.duration_since(modified).ok())
                .is_some_and(|age| age > RETENTION)
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    });
}

fn current_thread_trace_id() -> String {
    format!("{:?}", std::thread::current().id())
        .chars()
        .filter(|char| char.is_ascii_alphanumeric())
        .collect::<String>()
}

fn epoch_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

#[tauri::command]
pub fn terminal_latency_trace_enabled() -> bool {
    std::env::var_os("TERMINAL_WORKSPACE_TRACE_LATENCY").is_some()
}

/// Cap for the always-on geometry log. It is a diagnostic ring, not an archive.
const GEOMETRY_LOG_MAX_BYTES: u64 = 8 * 1024 * 1024;
/// How much of the newest evidence to keep when the log overflows. Deleting the whole
/// file dropped the live key-routing records mid-session, and the newest lines are the
/// ones being diagnosed.
const GEOMETRY_LOG_KEEP_BYTES: usize = 1024 * 1024;
const GEOMETRY_LOG_RETENTION: std::time::Duration = std::time::Duration::from_secs(2 * 24 * 60 * 60);
static GEOMETRY_LOG_RETENTION_CLEANUP: OnceLock<()> = OnceLock::new();

fn log_is_expired(modified: std::time::SystemTime, now: std::time::SystemTime) -> bool {
    now.duration_since(modified)
        .map(|age| age >= GEOMETRY_LOG_RETENTION)
        .unwrap_or(false)
}

fn cleanup_expired_geometry_log(path: &std::path::Path) {
    GEOMETRY_LOG_RETENTION_CLEANUP.get_or_init(|| {
        if let Ok(metadata) = fs::metadata(path) {
            if metadata
                .modified()
                .map(|modified| log_is_expired(modified, std::time::SystemTime::now()))
                .unwrap_or(false)
            {
                let _ = fs::remove_file(path);
            }
        }
    });
}

/// The tail of `data` starting on a whole line, keeping at most `keep` bytes.
fn keep_log_tail(data: &[u8], keep: usize) -> &[u8] {
    if data.len() <= keep {
        return data;
    }
    let start = data.len() - keep;
    match data[start..].iter().position(|byte| *byte == b'\n') {
        Some(offset) => &data[start + offset + 1..],
        None => data,
    }
}

/// Append one JSON line of live terminal geometry / key-routing to the geometry log.
///
/// Always on (unlike the env-gated latency trace) because the recurring failures in
/// this area were invisible from outside: a card wider than its grid, a canvas whose
/// backing store disagreed with its CSS box, a scroll key claimed where the grid held
/// no scrollback. Reading that state live beats asking the operator to reproduce it.
/// Best-effort by design: diagnostics must never affect terminal I/O.
#[tauri::command]
pub fn terminal_geometry_log(line: String) {
    use std::io::Write;
    let path = crate::platform_paths::terminal_geometry_log_path();
    cleanup_expired_geometry_log(&path);
    if let Ok(meta) = std::fs::metadata(&path) {
        if meta.len() > GEOMETRY_LOG_MAX_BYTES {
            if let Ok(data) = std::fs::read(&path) {
                let tail = keep_log_tail(&data, GEOMETRY_LOG_KEEP_BYTES);
                let _ = std::fs::write(&path, tail);
            }
        }
    }
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = writeln!(file, "{line}");
    }
}

#[tauri::command]
pub fn daemon_status() -> DaemonStatus {
    current_daemon_status()
}

#[tauri::command]
pub fn daemon_ensure_running() -> DaemonStatus {
    current_daemon_ensure_running()
}

#[tauri::command]
pub fn daemon_prepare_helper_creation(request: crate::pty::PrepareHelperCreationRequest) -> Result<crate::pty::HelperCreationReceipt, String> {
    match send_daemon_request(DaemonRequest::PrepareHelperCreation(request))? {
        DaemonResponse::HelperCreation {receipt} => Ok(receipt),
        DaemonResponse::Error {message} => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_read_helper_creation(request: crate::pty::SpawnPreparedHelperRequest) -> Result<crate::pty::HelperCreationReceipt, String> {
    match send_daemon_request(DaemonRequest::ReadHelperCreation(request))? {
        DaemonResponse::HelperCreation {receipt} => Ok(receipt),
        DaemonResponse::Error {message} => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_spawn_prepared_helper(request: crate::pty::SpawnPreparedHelperRequest) -> Result<crate::pty::HelperCreationReceipt, String> {
    match send_daemon_request(DaemonRequest::SpawnPreparedHelper(request))? {
        DaemonResponse::HelperCreation {receipt} => Ok(receipt),
        DaemonResponse::Error {message} => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_ensure_session(
    id: Option<String>,
    cwd: Option<String>,
    command: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
    managed_agent: Option<crate::pty::ManagedAgentLaunch>,
    shell_after_runtime: Option<String>,
) -> Result<PtyEnsureResult, String> {
    let existing_only=managed_agent.is_some() || shell_after_runtime.is_some();
    if managed_agent.is_some() && shell_after_runtime.is_some() { return Err("managed_launch_modes_conflict".into()); }
    let request=if let Some(launch)=managed_agent {
        if command.is_some() { return Err("managed_launch_command_forbidden".into()); }
        DaemonRequest::EnsureManagedAgentSession{id:id.ok_or("managed_launch_id_required")?,cwd,launch,cols,rows}
    } else if let Some(runtime_run_id)=shell_after_runtime {
        if command.is_some() || cwd.is_some() { return Err("fresh_shell_override_forbidden".into()); }
        DaemonRequest::EnsureShellAfterAgentExit{id:id.ok_or("fresh_shell_id_required")?,runtime_run_id,cols,rows}
    } else { DaemonRequest::EnsureSession {
        id,
        cwd,
        command,
        cols,
        rows,
    }};
    let response=if existing_only {crate::daemon::send_existing_managed_request(request)} else {send_daemon_request(request)}?;
    match response {
        DaemonResponse::EnsureSession {
            id,
            reused,
            cols,
            rows,
        } => Ok(PtyEnsureResult {
            id,
            reused,
            cols,
            rows,
        }),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

/// A renderer proposal cannot supply the private authenticated lifecycle bridge.
#[tauri::command]
pub fn handoff_lifecycle_quarantine(request_id:String,descriptor:serde_json::Value,source_pane:String,source_session:String,
    target_pane:String,provider:String,command:String,startup_task:String,cwd:Option<String>,cols:u16,rows:u16,unsent_draft:serde_json::Value)->Result<serde_json::Value,String>{
    let proposal=serde_json::json!({"requestId":request_id,"descriptor":descriptor,"sourcePane":source_pane,
        "sourceSession":source_session,"targetPane":target_pane,"provider":provider,"command":command,"startupTask":startup_task,
        "cwd":cwd,"cols":cols,"rows":rows,"unsentDraft":unsent_draft});
    match crate::daemon::send_existing_handoff_request(DaemonRequest::HandoffLifecycleQuarantine{proposal})?{
        DaemonResponse::HandoffLifecycle{receipt}=>Ok(receipt),DaemonResponse::Error{message}=>Err(message),
        _=>Err("native handoff reply unverified; reconcile request without retry".into())}
}

#[tauri::command]
pub fn handoff_unsent_recover(operation_id:String,target_pane:String,target_session:String)->Result<serde_json::Value,String>{
    let proposal=serde_json::json!({"operationId":operation_id,"targetPane":target_pane,"targetSession":target_session});
    match crate::daemon::send_existing_handoff_request(DaemonRequest::HandoffUnsentRecover{proposal})?{
        DaemonResponse::HandoffUnsent{recovery}=>Ok(recovery),DaemonResponse::Error{message}=>Err(message),
        _=>Err("native unsent recovery reply unverified".into())}
}

#[tauri::command]
pub fn handoff_framed_input(proposal:serde_json::Value)->Result<serde_json::Value,String>{
    match crate::daemon::send_existing_handoff_request(DaemonRequest::HandoffFramedInput{proposal})?{
        DaemonResponse::HandoffInput{receipt}=>Ok(receipt),DaemonResponse::Error{message}=>Err(message),
        _=>Err("native framed input reply unverified; reconcile without retry".into())}
}

/// Untrusted framed proposals. No verified flag/permit is accepted; the daemon
/// private host validates its existing journal/authenticated source before effects.
#[tauri::command]
pub fn handoff_provider_register(proposal:serde_json::Value)->Result<serde_json::Value,String>{
    match crate::daemon::send_existing_handoff_request(DaemonRequest::HandoffProviderRegister{proposal})?{
        DaemonResponse::HandoffProvider{receipt}=>Ok(receipt),DaemonResponse::Error{message}=>Err(message),
        _=>Err("native provider registration outcome unverified; no retry".into())}
}
#[tauri::command]
pub fn handoff_provider_activate(proposal:serde_json::Value)->Result<serde_json::Value,String>{
    match crate::daemon::send_existing_handoff_request(DaemonRequest::HandoffProviderActivate{proposal})?{
        DaemonResponse::HandoffProvider{receipt}=>Ok(receipt),DaemonResponse::Error{message}=>Err(message),
        _=>Err("native provider activation outcome unverified; no retry".into())}
}

#[tauri::command]
pub fn daemon_update_agent_recovery_manifest(
    payload: AgentRecoveryManifestPayload,
) -> Result<(), String> {
    let update=
        AgentRecoveryManifestUpdate {
            cwd: payload.cwd,
            provider: payload.provider,
            launch_profile: payload.launch_profile,
            provider_session_id: payload.provider_session_id,
            original_command: payload.original_command,
            mission: payload.mission,
            dropoff_path: payload.dropoff_path,
            sanitized_resume_command: payload.sanitized_resume_command,
            restore_status: payload.restore_status,
            restore_failure_reason: payload.restore_failure_reason,
        };
    match send_daemon_request(DaemonRequest::UpdateRecovery{id:payload.id,update})?{
        DaemonResponse::RecoveryUpdated{ok:true}=>Ok(()),DaemonResponse::Error{message}=>Err(message),
        _=>Err("native recovery update reply unverified".into())}
}

#[tauri::command]
pub fn daemon_write_session(id: String, data: String) -> Result<(), String> {
    let input_observation=crate::session_native::capture_input(&id,data.as_bytes());
    match send_daemon_request(DaemonRequest::WriteSession { id:id.clone(), data:data.clone() })? {
        DaemonResponse::WriteSession { ok: true } => {crate::session_native::commit_input(&id,input_observation);Ok(())},
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_resize_session(id: String, cols: u16, rows: u16) -> Result<(), String> {
    match send_daemon_request(DaemonRequest::ResizeSession { id, cols, rows })? {
        DaemonResponse::ResizeSession { ok: true } => Ok(()),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_snapshot_session(id: String) -> Result<String, String> {
    match send_daemon_request(DaemonRequest::SnapshotSession { id })? {
        DaemonResponse::SnapshotSession { data } => Ok(data),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_read_session(id: String, offset: u64) -> Result<PtyOutputChunk, String> {
    match send_daemon_request(DaemonRequest::ReadSession { id, offset })? {
        DaemonResponse::ReadSession(chunk) => Ok(chunk),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_subscribe_session(
    id: String,
    subscriber_id: String,
    on_data: Channel<PtyStreamEvent>,
) -> Result<(), String> {
    let socket_path = daemon_socket_path();
    let mut stream = daemon_ipc::connect(&socket_path).map_err(|error| error.to_string())?;
    let cleanup_id = id.clone();
    let cleanup_subscriber_id = subscriber_id.clone();
    let request = serde_json::to_vec(&DaemonRequest::SubscribeSession { id, subscriber_id })
        .map_err(|error| error.to_string())?;
    stream
        .write_all(&request)
        .map_err(|error| error.to_string())?;
    let _ = stream.shutdown(Shutdown::Write);
    std::thread::spawn(move || {
        let cleanup = || {
            let _ = send_daemon_request(DaemonRequest::UnsubscribeSession {
                id: cleanup_id.clone(),
                subscriber_id: cleanup_subscriber_id.clone(),
            });
        };
        let reader = BufReader::new(stream);
        for line in reader.lines() {
            let line = match line {
                Ok(line) => line,
                Err(error) => {
                    eprintln!("terminal workspace daemon stream read failed: {error}");
                    break;
                }
            };
            let response = match serde_json::from_str::<DaemonResponse>(&line) {
                Ok(response) => response,
                Err(error) => {
                    eprintln!("terminal workspace daemon stream parse failed: {error}");
                    break;
                }
            };

            let event = match response {
                DaemonResponse::SnapshotSession { data } => PtyStreamEvent {
                    data,
                    snapshot: true,
                },
                DaemonResponse::SessionData { data } => PtyStreamEvent {
                    data,
                    snapshot: false,
                },
                DaemonResponse::Error { message } => {
                    eprintln!("terminal workspace daemon stream error: {message}");
                    break;
                }
                _ => continue,
            };

            if on_data.send(event).is_err() {
                // The WebView channel can close before the daemon notices that this
                // stream's socket is stale. Unsubscribe over a fresh control request
                // immediately, otherwise every subsequent PTY chunk repeats a
                // Broken pipe against the dead subscriber (observed ~300/5 min).
                cleanup();
                break;
            }
        }
        cleanup();
    });

    Ok(())
}

#[tauri::command]
pub fn daemon_unsubscribe_session(id: String, subscriber_id: String) -> Result<(), String> {
    match send_daemon_request(DaemonRequest::UnsubscribeSession { id, subscriber_id })? {
        DaemonResponse::UnsubscribeSession { ok: true } => Ok(()),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_get_session_cwd(id: String) -> Result<String, String> {
    match send_daemon_request(DaemonRequest::GetSessionCwd { id })? {
        DaemonResponse::GetSessionCwd { cwd } => Ok(cwd),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

/// TF-230: record a press on a map card in the terminal service's log (what was pressed, what the app did).
#[tauri::command]
pub fn daemon_record_press(id: String, action: String, result: Option<String>) -> Result<(), String> {
    match send_daemon_request(DaemonRequest::RecordPress { id, action, result })? {
        DaemonResponse::RecordPress { ok: true } => Ok(()),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_kill_session(id: String, user_requested: Option<bool>, by: Option<String>) -> Result<(), String> {
    // TF-230: the card's own close names "you"; any other caller of this command names itself.
    let user_requested = user_requested.unwrap_or(false);
    match send_daemon_request(DaemonRequest::KillSession {
        id,
        user_requested,
        by: by.or_else(|| user_requested.then(|| "you".to_string())),
        asleep: false,
    })? {
        DaemonResponse::KillSession { ok: true } => Ok(()),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_restore_session(id: String, reviewed: Option<bool>) -> Result<(), String> {
    match send_daemon_request(DaemonRequest::RestoreSession {
        id,
        reviewed: reviewed.unwrap_or(false),
    })? {
        DaemonResponse::RestoreSession { ok: true } => Ok(()),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_list_sessions(existing_only:Option<bool>) -> Result<Vec<PtySessionSummary>, String> {
    let response=if existing_only==Some(true){crate::daemon::send_existing_managed_request(DaemonRequest::ListSessions)}
        else{send_daemon_request(DaemonRequest::ListSessions)}?;
    match response {
        DaemonResponse::ListSessions { sessions } => Ok(sessions),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn daemon_list_session_events() -> Result<Vec<PtySessionEvent>, String> {
    match send_daemon_request(DaemonRequest::ListSessionEvents)? {
        DaemonResponse::ListSessionEvents { events } => Ok(events),
        DaemonResponse::Error { message } => Err(message),
        response => Err(format!("Unexpected daemon response: {response:?}")),
    }
}

#[tauri::command]
pub fn lifecycle_audit(id: String, kind: String, reason: Option<String>) {
    crate::pty::append_lifecycle_audit(&id, &kind, reason.as_deref());
}

#[tauri::command]
pub fn terminal_matrix() -> Vec<crate::pty::TerminalMatrixRecord> {
    crate::pty::terminal_matrix()
}

#[tauri::command]
pub fn grid_attach(
    grids: State<'_, GridManager>,
    id: String,
    cols: Option<usize>,
    rows: Option<usize>,
    attach_token: Option<String>,
    on_clipboard_copy: Channel<Osc52ClipboardCopy>,
) -> Result<(), String> {
    let cols = cols.filter(|value| *value > 0).unwrap_or(DEFAULT_COLS);
    let rows = rows.filter(|value| *value > 0).unwrap_or(DEFAULT_ROWS);
    crate::daemon::trace_pty("grid.attach", format!("id={id} cols={cols} rows={rows}"));
    grids.attach_with_clipboard(&id, cols, rows, attach_token, Some(on_clipboard_copy))
}

#[tauri::command]
pub fn grid_snapshot(grids: State<'_, GridManager>, id: String) -> Result<String, String> {
    grids.snapshot(&id)
}

/// Live visible text of a pane, for Approve all's last-moment check.
#[tauri::command]
pub fn grid_screen_text(grids: State<'_, GridManager>, id: String) -> Result<String, String> {
    grids.screen_text(&id)
}

#[tauri::command]
pub fn grid_revision(grids: State<'_, GridManager>, id: String) -> Result<u64, String> {
    grids.revision(&id)
}

#[tauri::command]
pub fn grid_feed_status(
    grids: State<'_, GridManager>,
    id: String,
    attach_token: String,
) -> Result<crate::vt_grid::GridFeedStatus, String> {
    grids.feed_status(&id, &attach_token)
}

#[tauri::command]
pub fn grid_selection_text(
    grids: State<'_, GridManager>,
    id: String,
    start_row: i32,
    start_col: usize,
    end_row: i32,
    end_col: usize,
) -> Result<String, String> {
    grids.selection_text(&id, start_row, start_col, end_row, end_col)
}

#[tauri::command]
pub fn grid_detach(grids: State<'_, GridManager>, id: String, attach_token: Option<String>) {
    grids.detach(&id, attach_token.as_deref());
}

#[tauri::command]
pub fn grid_search(
    grids: State<'_, GridManager>,
    id: String,
    query: String,
    case_sensitive: bool,
) -> Result<Vec<crate::search::Match>, String> {
    grids.search(&id, &query, case_sensitive)
}

#[tauri::command]
pub fn grid_resize(
    grids: State<'_, GridManager>,
    id: String,
    cols: usize,
    rows: usize,
) -> Result<(), String> {
    crate::daemon::trace_pty("grid.resize", format!("id={id} cols={cols} rows={rows}"));
    grids.resize(&id, cols, rows)
}

#[tauri::command]
pub fn grid_scroll(grids: State<'_, GridManager>, id: String, delta: i32) -> Result<(), String> {
    crate::daemon::trace_pty("grid.scroll", format!("id={id} delta={delta}"));
    grids.scroll(&id, delta)
}

#[tauri::command]
pub fn grid_scroll_to_bottom(grids: State<'_, GridManager>, id: String) -> Result<(), String> {
    crate::daemon::trace_pty("grid.scroll_to_bottom", format!("id={id}"));
    grids.scroll_to_bottom(&id)
}

#[tauri::command]
pub fn grid_subscribe_diffs(
    grids: State<'_, GridManager>,
    id: String,
    on_diff: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
) -> Result<(), String> {
    grids.subscribe_diffs(&id, on_diff)
}

#[tauri::command]
pub fn pty_spawn(
    state: State<'_, PtyManager>,
    app: tauri::AppHandle,
    id: Option<String>,
    cwd: Option<String>,
    command: Option<String>,
) -> Result<String, String> {
    state.spawn(&app, id, cwd, command)
}

#[tauri::command]
pub fn pty_ensure(
    state: State<'_, PtyManager>,
    app: tauri::AppHandle,
    id: Option<String>,
    cwd: Option<String>,
    command: Option<String>,
) -> Result<PtyEnsureResult, String> {
    let (id, reused) = state.ensure(&app, id, cwd, command)?;
    let (cols, rows) = match state.session_size(&id) {
        Some((c, r)) => (Some(c), Some(r)),
        None => (None, None),
    };
    Ok(PtyEnsureResult {
        id,
        reused,
        cols,
        rows,
    })
}

#[tauri::command]
pub fn pty_write(state: State<'_, PtyManager>, id: String, data: String) -> Result<(), String> {
    state.write(&id, &data)
}

#[tauri::command]
pub fn pty_resize(
    state: State<'_, PtyManager>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state.resize(&id, cols, rows)
}

#[tauri::command]
pub fn pty_kill(state: State<'_, PtyManager>, id: String) -> Result<(), String> {
    state.kill(&id)
}

#[tauri::command]
pub fn pty_forget_persisted_session(id: String) -> Result<(), String> {
    match send_daemon_request(DaemonRequest::ForgetCheckpoint{id})?{
        DaemonResponse::RecoveryUpdated{ok:true}=>Ok(()),DaemonResponse::Error{message}=>Err(message),
        _=>Err("native checkpoint removal reply unverified".into())}
}

#[tauri::command]
pub fn pty_get_cwd(state: State<'_, PtyManager>, id: String) -> Result<String, String> {
    state.get_cwd(&id)
}

#[tauri::command]
pub fn pty_snapshot(state: State<'_, PtyManager>, id: String) -> Result<String, String> {
    state.snapshot(&id)
}

#[tauri::command]
pub fn fs_home_dir() -> Result<String, String> {
    dirs::home_dir()
        .map(|path| path.to_string_lossy().to_string())
        .ok_or_else(|| "Could not resolve home directory".to_string())
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextTaskSummaryInput {
    workspace: Option<String>,
    opening_request: Option<String>,
    operator_request: Option<String>,
    main_task: Option<String>,
    conversation_summary: Option<String>,
    plan: Vec<String>,
    current_step: Option<String>,
    recent_activity: Option<String>,
}

fn clipped(value: Option<&str>, limit: usize) -> Option<String> {
    value.map(|text| text.chars().take(limit).collect())
}

/// Ask the operator's local model to name the whole conversation once. The frontend
/// fingerprints and caches the result, so the four-second status poll never turns into
/// repeated inference. Failure is intentionally quiet: the deterministic task ladder
/// remains the complete offline fallback.
#[tauri::command]
pub async fn agent_context_task_title(
    context: ContextTaskSummaryInput,
    rejected_title: Option<String>,
) -> Result<Option<String>, String> {
    use tokio::io::AsyncWriteExt;

    let endpoint = std::env::var("TERMFLEET_OLLAMA_URL")
        .ok()
        .filter(|url| url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:"))
        .unwrap_or_else(|| "http://127.0.0.1:11434".to_string());
    let endpoint = endpoint.trim_end_matches('/');
    let endpoint = if endpoint.ends_with("/api/generate") {
        endpoint.to_string()
    } else {
        format!("{endpoint}/api/generate")
    };
    let timeout_ms = std::env::var("TERMFLEET_CONTEXT_TITLE_TIMEOUT_MS")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .unwrap_or(25_000)
        .clamp(1_000, 60_000);
    let timeout_seconds = format!("{:.3}", timeout_ms as f64 / 1000.0);
    let model =
        std::env::var("TERMFLEET_TASK_CONTEXT_MODEL").unwrap_or_else(|_| "qwen2.5:7b".to_string());
    let bounded_context = serde_json::json!({
        "workspace": clipped(context.workspace.as_deref(), 160),
        "originalRequest": clipped(context.opening_request.as_deref(), 5000),
        "latestRequest": clipped(context.operator_request.as_deref(), 1200),
        "declaredTask": clipped(context.main_task.as_deref(), 600),
        "conversationSummary": clipped(context.conversation_summary.as_deref(), 1200),
        "plan": context.plan.iter().take(16).map(|item| item.chars().take(500).collect::<String>()).collect::<Vec<_>>(),
        "currentStep": clipped(context.current_step.as_deref(), 600),
        "recentActivity": clipped(context.recent_activity.as_deref(), 600),
    });
    let correction = rejected_title
        .as_deref()
        .map(|title| format!(" Previous draft was rejected: {title}. It omitted or distorted the concrete subject. Identify the most specific named feature or object in conversationSummary first, then include that exact subject in the rewrite."))
        .unwrap_or_default();
    let prompt = format!(
        "Return only JSON: {{\"title\":string}}. Name the WHOLE conversation for a nontechnical person. Use 6 to 12 ordinary words separated by spaces; concatenated words are invalid. Follow this spacing shape only: {{\"title\":\"Keeping Example Product customer outcome clear and reliable\"}}. Replace every word after Keeping with words from the supplied context; Example, Product, customer, and outcome may not appear in the answer. The FIRST WORD MUST BE one of: Making, Improving, Protecting, Simplifying, Restoring, Redesigning, Connecting, Keeping, Helping. NEVER begin with Testing, Checking, Verifying, Adding, Implementing, Reviewing, Running, Investigating, Tracing, or Auditing. Include the recognizable workspace or product name AND the central user-facing subject from the original request, processed agent outcome, or plan. If the processed agent outcome names a concrete feature or object, preserve that subject verbatim. Never replace a named subject with a generic stand-in such as fix, task, work, issue, change, process, or outcome. Preserve every distinct user-facing outcome explicitly named in the original request; do not collapse a multi-part goal into a generic flow. Say the shared user or product outcome, not one plan step. Never name implementation, tests, coverage, tools, branches, sandboxes, files, checks, progress, or the latest reply. Never claim real transactions, production readiness, deployment, completion, or success. Ground every product, subject, and outcome noun in the supplied context; do not introduce a domain or feature that the context does not name.{correction} Context={bounded_context}"
    );
    let body = serde_json::json!({
        "model": model,
        "prompt": prompt,
        "stream": false,
        "format": {
            "type": "object",
            "properties": {
                "title": {
                    "type": "string",
                    "minLength": 20,
                    "maxLength": 120,
                    "pattern": r"^[^\s]+(?:\s+[^\s]+){5,11}$"
                }
            },
            "required": ["title"]
        },
        "options": {
            "temperature": 0,
            "num_ctx": 4096,
            "num_predict": 80
        }
    })
    .to_string();

    let mut child = tokio::process::Command::new("curl")
        .args([
            "--silent",
            "--show-error",
            "--fail",
            "--max-time",
            timeout_seconds.as_str(),
            "--header",
            "content-type: application/json",
            "--data-binary",
            "@-",
            endpoint.as_str(),
        ])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|error| format!("start local task model: {error}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(body.as_bytes())
            .await
            .map_err(|error| format!("write local task model request: {error}"))?;
    }
    let output = child
        .wait_with_output()
        .await
        .map_err(|error| format!("wait for local task model: {error}"))?;
    if !output.status.success() {
        return Ok(None);
    }
    let outer: serde_json::Value = match serde_json::from_slice(&output.stdout) {
        Ok(value) => value,
        Err(_) => return Ok(None),
    };
    let generated = match outer.get("response").and_then(|value| value.as_str()) {
        Some(value) => value.trim(),
        None => return Ok(None),
    };
    if std::env::var("TERMFLEET_CONTEXT_TITLE_TRACE").as_deref() == Ok("1") {
        eprintln!(
            "TERMFLEET_CONTEXT_TITLE_TRACE context={} generated={}",
            bounded_context, generated
        );
    }
    let json = match (generated.find('{'), generated.rfind('}')) {
        (Some(start), Some(end)) if end > start => &generated[start..=end],
        _ => generated,
    };
    let parsed: serde_json::Value = match serde_json::from_str(json) {
        Ok(value) => value,
        Err(_) => return Ok(None),
    };
    Ok(parsed
        .get("title")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string))
}

/// Resolve + validate an agent-status sidecar file inside the fixed status directory.
/// The frontend computes the file NAME (fnv-keyed; see `src/lib/agentStatusSidecar.ts`,
/// parity with `scripts/lib/agent-status-paths.mjs`); Rust owns the directory so a
/// hostile name can't escape it. `dirs::data_dir()` honors `XDG_DATA_HOME`, matching
/// the node hook's `statusDir()`.
fn agent_status_sidecar_file(file_name: &str) -> Result<std::path::PathBuf, String> {
    let valid = !file_name.is_empty()
        && file_name.len() <= 64
        && file_name.ends_with(".json")
        && !file_name.contains("..")
        && file_name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '.');
    if !valid {
        return Err(format!("invalid agent-status file name: {file_name}"));
    }
    Ok(dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("terminal-workspace")
        .join("agent-status")
        .join(file_name))
}

/// Read an agent-status sidecar file for the cockpit title/TASKS panel. Lets the app
/// read the agent's real task list directly from disk in EVERY launch mode, instead of
/// depending on the launcher-lifetime HTTP status server (which desktop launches never
/// had — the root cause the panel kept going dark). Missing file → `Ok(None)`.
/// Does a live process for this provider hold this exact path open?
fn path_is_open_by_agent_provider(path: &std::path::Path, provider: &str) -> bool {
    let Ok(entries) = fs::read_dir("/proc") else {
        return true; // cannot tell -> assume owned (fail closed)
    };
    let self_pid = std::process::id();
    for entry in entries.flatten() {
        let Some(pid) = entry
            .file_name()
            .to_str()
            .filter(|value| value.bytes().all(|byte| byte.is_ascii_digit()))
            .and_then(|value| value.parse::<u32>().ok())
            .filter(|pid| *pid > 1 && *pid != self_pid)
        else {
            continue;
        };
        if !crate::pane_process::process_matches_agent_provider(pid, provider) {
            continue;
        }
        let Ok(fds) = fs::read_dir(entry.path().join("fd")) else {
            continue;
        };
        for fd in fds.flatten() {
            if fs::read_link(fd.path()).is_ok_and(|target| target == path) {
                return true;
            }
        }
    }
    false
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentConversationOwner {
    pub provider: String,
    pub provider_session_id: String,
    pub provider_pid: u32,
    pub daemon_pane_id: String,
    pub daemon_root_pid: u32,
}

fn conversation_owner_from_sessions_with(
    first: &[PtySessionSummary],
    second: &[PtySessionSummary],
    persisted: &[PersistedSessionSummary],
    daemon_pid: u32,
    provider: &str,
    session_id: &str,
    process_is_owned: impl Fn(u32, u32) -> bool,
    runtime_owner: impl Fn(u32) -> Option<crate::pane_process::PaneAgentRuntimeOwner>,
    provider_owner: impl Fn(u32) -> Option<crate::pane_process::PaneAgentProviderOwner>,
) -> Result<Option<AgentConversationOwner>, String> {
    let mut matches = Vec::new();
    for session in first.iter().filter(|session| session.last_exit.is_none()) {
        let Some(root_pid) = live_session_root_pid_with(first, second, &session.id, |_, pid| {
            process_is_owned(pid, daemon_pid)
        }) else {
            continue;
        };
        // A provider's startup argv can retain the exact conversation id, but
        // long-running Codex/Claude processes are not required to do so.  The
        // daemon-persisted identity is the durable authority for this exact
        // daemon pane; argv is only the stronger live observation when present.
        if let Some(owner) = runtime_owner(root_pid) {
            if owner.provider == provider && owner.provider_session_id == session_id {
                matches.push(AgentConversationOwner {
                    provider: owner.provider,
                    provider_session_id: owner.provider_session_id,
                    provider_pid: owner.provider_pid,
                    daemon_pane_id: session.id.clone(),
                    daemon_root_pid: root_pid,
                });
            }
            continue;
        }
        let Some(owner) = provider_owner(root_pid) else {
            continue;
        };
        let durable_identity_matches = persisted.iter().any(|persisted| {
            persisted.id == session.id
                && !persisted.backup_only
                && persisted.provider.as_deref() == Some(provider)
                && persisted.provider_session_id.as_deref() == Some(session_id)
        });
        if owner.provider == provider && durable_identity_matches {
            matches.push(AgentConversationOwner {
                provider: provider.to_string(),
                provider_session_id: session_id.to_string(),
                provider_pid: owner.provider_pid,
                daemon_pane_id: session.id.clone(),
                daemon_root_pid: root_pid,
            });
        }
    }
    match matches.len() {
        0 => Ok(None),
        1 => Ok(matches.pop()),
        _ => Err("conversation has more than one verified daemon owner".to_string()),
    }
}

/// Return the exact live provider process and canonical daemon pane that owns a
/// conversation. This is read-only and fails closed unless two daemon snapshots
/// agree on the same directly owned live pane root.
#[tauri::command]
pub fn agent_conversation_owner(
    provider: String,
    session_id: String,
) -> Result<Option<AgentConversationOwner>, String> {
    let session_id = session_id.trim();
    if session_id.is_empty() || !matches!(provider.as_str(), "codex" | "claude" | "opencode") {
        return Err("invalid provider conversation identity".to_string());
    }
    let DaemonResponse::ListSessions { sessions: first } =
        send_daemon_request(DaemonRequest::ListSessions)?
    else {
        return Err("daemon did not return its session list".to_string());
    };
    let daemon_pid = current_daemon_status()
        .pid
        .ok_or_else(|| "daemon identity is unavailable".to_string())?;
    let DaemonResponse::ListSessions { sessions: second } =
        send_daemon_request(DaemonRequest::ListSessions)?
    else {
        return Err("daemon did not confirm its session list".to_string());
    };
    let persisted = list_persisted_sessions();
    conversation_owner_from_sessions_with(
        &first,
        &second,
        &persisted,
        daemon_pid,
        &provider,
        session_id,
        crate::pane_process::process_has_parent,
        crate::pane_process::agent_runtime_owner_for_process_tree,
        crate::pane_process::agent_provider_owner_for_process_tree,
    )
}

/// Is this provider conversation already open in a live agent OTHER than the
/// one in `pane_id`?
///
/// Answers the question the cockpit must ask before typing a resume command
/// into a terminal. A pane can be an empty shell while its original agent is
/// still running, because the PTY daemon deliberately survives a window
/// replacement — so "no agent in this pane" does not mean "nobody owns this
/// conversation". Resuming anyway makes the provider reject it with "already
/// has an active writer", and when two writers briefly overlap the transcript
/// gains a duplicated record, which permanently breaks forking that
/// conversation (observed 2026-08-12).
///
/// Ownership is determined the only way that cannot lie: whether a live process
/// holds the conversation's transcript open. Fails closed — an error answers
/// "owned", because a missed reconnect is fixable by hand and a corrupted
/// transcript is not.
#[tauri::command]
pub fn agent_conversation_has_other_owner(
    provider: String,
    session_id: String,
    pane_id: String,
) -> Result<bool, String> {
    if session_id.trim().is_empty() {
        return Ok(true);
    }
    if !matches!(provider.as_str(), "codex" | "claude" | "opencode") {
        return Ok(true);
    }
    let _ = &pane_id;

    // Codex publishes ownership explicitly: while a conversation is open its
    // writer holds `~/.codex/thread-writer-locks/<id>.lock` open. Verified live
    // on 2026-08-12 — the process blocking a resume held both that lock and the
    // rollout. When no process holds the lock, nobody owns the conversation, so
    // this settles the common case without walking every process.
    if let Some(home) = dirs::home_dir() {
        let lock = home
            .join(".codex/thread-writer-locks")
            .join(format!("{}.lock", session_id.trim()));
        if lock.exists() && !path_is_open_by_agent_provider(&lock, &provider) {
            return Ok(false);
        }
    }

    let Ok(entries) = fs::read_dir("/proc") else {
        return Ok(true);
    };
    let self_pid = std::process::id();
    for entry in entries.flatten() {
        let Some(pid) = entry
            .file_name()
            .to_str()
            .filter(|value| value.bytes().all(|byte| byte.is_ascii_digit()))
            .and_then(|value| value.parse::<u32>().ok())
            .filter(|pid| *pid > 1 && *pid != self_pid)
        else {
            continue;
        };
        if !crate::pane_process::process_matches_agent_provider(pid, &provider) {
            continue;
        }
        let fd_dir = entry.path().join("fd");
        let Ok(fds) = fs::read_dir(&fd_dir) else {
            continue; // not ours to inspect
        };
        for fd in fds.flatten() {
            let Ok(target) = fs::read_link(fd.path()) else {
                continue;
            };
            let target = target.to_string_lossy();
            let is_transcript =
                target.contains("/.codex/sessions/") || target.contains("/.claude/projects/");
            if is_transcript && target.contains(session_id.trim()) {
                let _ = pid;
                return Ok(true);
            }
        }
    }
    Ok(false)
}

// Off the main thread (TF-044): a sync Tauri command runs on the UI thread, so one
// slow read (a 338 MB Codex log) queued every other status request behind it.
#[tauri::command(async)]
pub fn agent_status_read_sidecar(file_name: String) -> Result<Option<String>, String> {
    let path = agent_status_sidecar_file(&file_name)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("read {}: {error}", path.display())),
    }
}

// FEATURE-64: a parent agent's CLI drops `<id>.request.json` here; the app takes
// each request once and writes `<id>.result.json` back for the CLI to read.
pub(crate) fn child_requests_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("terminal-workspace")
        .join("child-requests")
}

fn valid_child_request_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Take (read and remove) pending child-terminal requests, oldest name first.
#[tauri::command(async)]
pub fn child_requests_take(project_launch_version: Option<u32>,owner_exclusive_launch_version:Option<u32>) -> Result<Vec<String>, String> {
    const MAX_REQUESTS: usize = 16;
    const MAX_BYTES: u64 = 64 * 1024;
    // Heartbeat: lets `termfleet-child` tell "app listening" from "app closed / listener off"
    // in a second instead of timing out silently.
    let updated_at=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d|d.as_millis()).unwrap_or(0);
    if project_launch_version==Some(2){publish_child_launch_heartbeat(&child_requests_dir(),owner_exclusive_launch_version,updated_at)?;}
    else{publish_child_heartbeat_files(&child_requests_dir(),None,updated_at)?;}
    let entries = match fs::read_dir(child_requests_dir()) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    let mut paths: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| name.strip_suffix(".request.json"))
                .is_some_and(valid_child_request_id)
        })
        .collect();
    paths.sort();
    let mut taken = Vec::new();
    let now_ms = crate::child_intake::now_ms();
    for path in paths.into_iter().take(MAX_REQUESTS) {
        // The app process starts simple requests itself; the window must not take those (S2.41).
        if fs::read_to_string(&path).is_ok_and(|text| crate::child_intake::backend_handles(&text, now_ms)) { continue; }
        if let Some(text) = crate::child_request_claim::take(&path, MAX_BYTES) {
            taken.push(text);
        }
    }
    Ok(taken)
}

/// Record the outcome of a child-terminal request for the waiting CLI.
#[tauri::command(async)]
pub fn child_request_complete(request_id: String, result: String) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
    if !valid_child_request_id(&request_id) {
        return Err("invalid child request id".into());
    }
    let dir = child_requests_dir();
    if !dir.exists() { fs::DirBuilder::new().recursive(true).mode(0o700).create(&dir).map_err(|error| error.to_string())?; }
    let meta = fs::symlink_metadata(&dir).map_err(|error| error.to_string())?;
    if !meta.is_dir() || meta.uid() != unsafe { libc::geteuid() } || meta.mode() & 0o022 != 0
        || fs::canonicalize(&dir).ok().as_deref() != Some(dir.as_path()) {
        return Err("child result directory is not canonical, owned and secure".into());
    }
    let target = dir.join(format!("{request_id}.result.json"));
    let validate_destination = || -> Result<(), String> {
        match fs::symlink_metadata(&target) {
            Ok(meta) if meta.is_file() && meta.uid() == unsafe { libc::geteuid() }
                && meta.nlink() == 1 && meta.mode() & 0o022 == 0 => Ok(()),
            Ok(_) => Err("child result destination is not an owned secure regular file".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    };
    validate_destination()?;
    let tmp = dir.join(format!(".{request_id}.result-{}.tmp", uuid::Uuid::new_v4()));
    let published = (|| {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_CLOEXEC).open(&tmp).map_err(|error| error.to_string())?;
        file.write_all(result.as_bytes()).and_then(|_| file.sync_all()).map_err(|error| error.to_string())?;
        validate_destination()?;
        fs::rename(&tmp, &target).map_err(|error| error.to_string())?;
        fs::File::open(&dir).and_then(|directory| directory.sync_all()).map_err(|error| error.to_string())
    })();
    if published.is_err() { let _ = fs::remove_file(&tmp); }
    published
}

/// Return the contents of pane status sidecars for the one-time recovery
/// migration. The frontend applies the age/project/close-tombstone policy.
#[tauri::command]
pub fn agent_status_list_sidecars() -> Result<Vec<String>, String> {
    let dir = dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("terminal-workspace")
        .join("agent-status");
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    Ok(entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            (name.starts_with("pane-") && name.ends_with(".json"))
                .then(|| fs::read_to_string(entry.path()).ok())
                .flatten()
        })
        .collect())
}

const CLIPBOARD_READ_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(1500);
const CLIPBOARD_WRITE_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(2000);

/// Read the OS clipboard's text from the backend, NOT the webview.
///
/// `navigator.clipboard.readText()` is unreliable/blocked inside a WebKitGTK
/// webview (copy via writeText works, read does not), which is why Ctrl+Shift+V
/// text paste kept breaking. We read the real X11/Wayland clipboard here instead.
///
/// This is an `async` command on purpose: a *synchronous* clipboard read can
/// deadlock the GTK main thread on WebKitGTK (tauri-apps/plugins-workspace#2267).
/// Running `tokio::process` keeps it off the blocking path. Returns "" (not an
/// error) when the clipboard has no text — e.g. it holds an image — so the caller
/// can fall back to forwarding Ctrl-V (`\x16`) and let the agent read the image.
#[tauri::command]
pub async fn clipboard_read_text(corr_id: Option<String>) -> Result<String, String> {
    let cid = corr_id.unwrap_or_default();
    // Wayland first, then X11. Each returns text only; on an image-only clipboard
    // they exit non-zero / empty, so we surface "" and let the image path run.
    let attempts: [(&str, &[&str]); 3] = [
        ("wl-paste", &["--no-newline", "--type", "text/plain"]),
        ("xclip", &["-selection", "clipboard", "-o"]),
        ("xsel", &["--clipboard", "--output"]),
    ];
    for (bin, args) in attempts {
        // Only a SUCCESSFUL read is authoritative. A non-zero exit means either the
        // wrong display server (e.g. wl-paste on X11) or no text on the clipboard —
        // both indistinguishable here — so fall through to the next tool, and only
        // report "" (→ image/agent path) once every tool has been tried.
        let start = std::time::Instant::now();
        // Bounded: xclip/xsel block forever when the selection owner is gone or
        // slow, which used to wedge every later paste (paste-debug.log 2026-10-01).
        // kill_on_drop reaps the child when the timeout drops the future.
        let read = tokio::time::timeout(
            CLIPBOARD_READ_TIMEOUT,
            tokio::process::Command::new(bin)
                .args(args)
                .stdin(std::process::Stdio::null())
                .kill_on_drop(true)
                .output(),
        )
        .await;
        let read = match read {
            Ok(read) => read,
            Err(_) => {
                plog(
                    &cid,
                    &format!(
                        "backend.read TIMEOUT tool={} ms={} -> empty (agent path)",
                        bin,
                        start.elapsed().as_millis()
                    ),
                );
                // A hung owner hangs the next tool too; answer "" now.
                return Ok(String::new());
            }
        };
        match read {
            Ok(output) if output.status.success() => {
                let text = String::from_utf8_lossy(&output.stdout).to_string();
                plog(
                    &cid,
                    &format!(
                        "backend.read OK tool={} len={} ms={} display={}",
                        bin,
                        text.len(),
                        start.elapsed().as_millis(),
                        display_backend()
                    ),
                );
                return Ok(text);
            }
            Ok(output) => plog(
                &cid,
                &format!(
                    "backend.read miss tool={} exit={:?} stderr={:?} ms={}",
                    bin,
                    output.status.code(),
                    String::from_utf8_lossy(&output.stderr).trim(),
                    start.elapsed().as_millis()
                ),
            ),
            Err(err) => plog(
                &cid,
                &format!(
                    "backend.read spawn-fail tool={} err={} ms={}",
                    bin,
                    err,
                    start.elapsed().as_millis()
                ),
            ),
        }
    }
    plog(
        &cid,
        &format!(
            "backend.read EMPTY (all tools exhausted) display={}",
            display_backend()
        ),
    );
    Ok(String::new())
}

/// Write text to the OS clipboard from the backend, NOT the webview.
///
/// `navigator.clipboard.writeText()` is unreliable in WebKitGTK (tauri#10835), so
/// copying inside the app would silently not land on the clipboard. We set the
/// real X11/Wayland selection here. The clipboard tools daemonize themselves to
/// keep serving the selection after we return, so a later `clipboard_read_text`
/// (or any app) can read it.
#[tauri::command]
pub async fn clipboard_write_text(text: String, corr_id: Option<String>) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    // One write at a time. Concurrent writes each start a clipboard tool that
    // grabs ownership, and whichever finishes last wins — a burst of ~20 left the
    // clipboard holding stale or empty text (2026-09-30).
    static CLIPBOARD_WRITE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _serialized = CLIPBOARD_WRITE_LOCK.lock().await;
    let cid = corr_id.unwrap_or_default();
    let attempts: [(&str, &[&str]); 3] = [
        ("wl-copy", &[]),
        ("xclip", &["-selection", "clipboard"]),
        ("xsel", &["--clipboard", "--input"]),
    ];
    for (bin, args) in attempts {
        let start = std::time::Instant::now();
        let spawned = tokio::process::Command::new(bin)
            .args(args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
        let mut child = match spawned {
            Ok(child) => child,
            Err(err) => {
                plog(
                    &cid,
                    &format!("backend.write spawn-fail tool={} err={}", bin, err),
                );
                continue; // tool not installed / wrong display server
            }
        };
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(text.as_bytes()).await;
            let _ = stdin.shutdown().await; // close stdin so the tool takes ownership
        }
        // The foreground process forks a daemon to serve the selection and exits;
        // waiting on it returns promptly while the daemon keeps the clipboard set.
        // Bounded so a stuck tool can't hold the write lock forever.
        if tokio::time::timeout(CLIPBOARD_WRITE_TIMEOUT, child.wait())
            .await
            .is_err()
        {
            let _ = child.kill().await;
            plog(&cid, &format!("backend.write TIMEOUT tool={}", bin));
        }
        plog(
            &cid,
            &format!(
                "backend.write OK tool={} len={} ms={} display={}",
                bin,
                text.len(),
                start.elapsed().as_millis(),
                display_backend()
            ),
        );
        return Ok(());
    }
    plog(
        &cid,
        &format!(
            "backend.write FAILED (no clipboard tool) display={}",
            display_backend()
        ),
    );
    Err("no clipboard tool available".into())
}

/// Path of the rolling paste-diagnostics log (so the user/agent can `tail` it).
pub fn paste_log_path() -> std::path::PathBuf {
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("terminal-workspace")
        .join("paste-debug.log")
}

/// Active display server, logged on every clipboard op so X11/Wayland mismatches
/// (e.g. wl-paste failing on X11) are obvious in the trace.
fn display_backend() -> &'static str {
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        "wayland"
    } else if std::env::var_os("DISPLAY").is_some() {
        "x11"
    } else {
        "none"
    }
}

/// Append a correlated diagnostic line: `<ts> corr=<id> <msg>`. The correlation id
/// (generated per copy/paste in the frontend) threads the webview keystroke, this
/// backend read/write, and the PTY injection into one ordered trace.
fn plog(corr_id: &str, msg: &str) {
    append_paste_log(&format!(
        "corr={} {}",
        if corr_id.is_empty() { "-" } else { corr_id },
        msg
    ));
}

fn sanitize_paste_log_line(line: &str) -> String {
    const MAX_LINE_BYTES: usize = 900;
    let mut out = String::with_capacity(line.len().min(MAX_LINE_BYTES));
    for ch in line.chars() {
        let mapped = if ch == '\n' || ch == '\r' || ch == '\t' {
            ' '
        } else if ch.is_ascii_graphic() || ch == ' ' {
            ch
        } else {
            '?'
        };
        if out.len() + mapped.len_utf8() > MAX_LINE_BYTES {
            out.push_str("...");
            break;
        }
        out.push(mapped);
    }
    out
}

fn rotate_paste_log_if_needed(path: &std::path::Path) {
    const MAX_LOG_BYTES: u64 = 256 * 1024;
    if std::fs::metadata(path)
        .map(|metadata| metadata.len() <= MAX_LOG_BYTES)
        .unwrap_or(true)
    {
        return;
    }
    let rotated = path.with_extension("log.1");
    let _ = std::fs::rename(path, rotated);
}

/// Append one timestamped ASCII diagnostic line. Best-effort, never fails a paste.
pub(crate) fn append_paste_log(line: &str) {
    use std::io::Write;
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = paste_log_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    rotate_paste_log_if_needed(&path);
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = writeln!(f, "{ms} {}", sanitize_paste_log_line(line));
    }
}

/// Frontend hook into the same paste-diagnostics log so a single ordered trace
/// captures both the React paste path and the backend clipboard read.
#[tauri::command]
pub fn paste_debug_log(line: String) {
    append_paste_log(&format!("ui.{line}"));
}

fn normalize_selected_folder(raw: &str) -> Option<String> {
    let selected = raw.trim();
    if selected.is_empty() {
        return None;
    }
    Some(
        selected
            .strip_prefix("file://")
            .unwrap_or(selected)
            .to_string(),
    )
}

fn run_folder_picker(command: &str, args: &[String]) -> Result<Option<String>, String> {
    let output = Command::new(command)
        .args(args)
        .output()
        .map_err(|error| error.to_string())?;

    if output.status.success() {
        let selected = String::from_utf8_lossy(&output.stdout);
        return Ok(normalize_selected_folder(&selected));
    }

    if output.status.code() == Some(1) {
        return Ok(None);
    }

    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Err(if stderr.is_empty() {
        format!("{command} exited with status {}", output.status)
    } else {
        stderr
    })
}

#[tauri::command]
pub fn fs_pick_project_folder(current_path: Option<String>) -> Result<Option<String>, String> {
    let start_path = current_path
        .filter(|path| !path.trim().is_empty())
        .or_else(|| dirs::home_dir().map(|path| path.to_string_lossy().to_string()))
        .unwrap_or_else(|| "/".to_string());

    let pickers: [(&str, Vec<String>); 3] = [
        (
            "kdialog",
            vec![
                "--title".to_string(),
                "Choose project folder".to_string(),
                "--getexistingdirectory".to_string(),
                start_path.clone(),
            ],
        ),
        (
            "zenity",
            vec![
                "--file-selection".to_string(),
                "--directory".to_string(),
                "--title=Choose project folder".to_string(),
                format!("--filename={start_path}"),
            ],
        ),
        (
            "yad",
            vec![
                "--file-selection".to_string(),
                "--directory".to_string(),
                "--title=Choose project folder".to_string(),
                format!("--filename={start_path}"),
            ],
        ),
    ];

    let mut failures = Vec::new();
    for (command, args) in pickers {
        match run_folder_picker(command, &args) {
            Ok(selection) => return Ok(selection),
            Err(error) => failures.push(format!("{command}: {error}")),
        }
    }

    Err(format!(
        "Could not open a folder picker. Tried kdialog, zenity, and yad. {}",
        failures.join("; ")
    ))
}

#[tauri::command]
pub fn fs_list_dir(path: String) -> Result<Vec<FileEntry>, String> {
    let dir = PathBuf::from(path);
    let read_dir = fs::read_dir(&dir).map_err(|error| error.to_string())?;
    let mut entries = Vec::new();

    for entry in read_dir {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        entries.push(FileEntry {
            is_hidden: name.starts_with('.'),
            name,
            path: entry.path().to_string_lossy().to_string(),
            is_dir: file_type.is_dir(),
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(entries)
}

#[tauri::command]
pub fn fs_find_master_plan_roots() -> Result<Vec<String>, String> {
    fn walk(dir: &std::path::Path, depth: usize, roots: &mut Vec<String>) {
        if depth > 8 {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        let mut has_plan = false;
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if path.is_file() && name == "MASTER_PLAN.md" {
                has_plan = true;
            }
        }
        if has_plan {
            roots.push(dir.to_string_lossy().to_string());
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if path.is_dir()
                && !name.starts_with('.')
                && !matches!(
                    name.as_str(),
                    "node_modules" | "target" | "dist" | "build" | "waha-sessions"
                )
            {
                walk(&path, depth + 1, roots);
            }
        }
    }
    let config = user_config::load();
    let mut roots = Vec::new();
    for configured in user_config::project_roots(&config) {
        let root = PathBuf::from(configured);
        if root.is_dir() {
            walk(&root, 0, &mut roots);
        }
    }
    roots.sort();
    roots.dedup();
    Ok(roots)
}

/// Project folders (git repositories) for the New agent picker, so a project that
/// is not on the map yet can still be found by name. Walks the configured project
/// roots, or else the folder the map's projects share. A repository is one
/// project: its insides (libraries, worktrees) are not listed separately.
#[tauri::command]
pub fn fs_find_project_folders(hints: Vec<String>) -> Result<Vec<String>, String> {
    let config = user_config::load();
    let mut roots: Vec<PathBuf> = user_config::project_roots(&config)
        .into_iter()
        .map(PathBuf::from)
        .collect();
    if roots.is_empty() {
        roots.extend(shared_project_parent(&hints));
    }
    let mut found = Vec::new();
    for root in roots.iter().filter(|root| root.is_dir()) {
        walk_project_folders(root, 0, &mut found);
    }
    found.sort();
    found.dedup();
    Ok(found)
}

const PROJECT_SCAN_MAX_DEPTH: usize = 6;
const PROJECT_SCAN_MAX_RESULTS: usize = 2000;

fn shared_project_parent(hints: &[String]) -> Option<PathBuf> {
    let mut paths = hints.iter().map(PathBuf::from).filter(|path| path.is_absolute());
    let mut common: Vec<std::ffi::OsString> = paths.next()?.parent()?.iter().map(|part| part.to_os_string()).collect();
    for path in paths {
        let parent: Vec<_> = path.parent().map(|parent| parent.iter().map(|part| part.to_os_string()).collect()).unwrap_or_default();
        let shared = common.iter().zip(parent.iter()).take_while(|(a, b)| a == b).count();
        common.truncate(shared);
    }
    // Never scan the whole disk or a bare mount point.
    (common.len() >= 3).then(|| common.iter().collect())
}

fn skip_project_scan_dir(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    name.starts_with('.')
        || matches!(lower.as_str(), "node_modules" | "target" | "dist" | "build" | "vendor" | "waha-sessions")
        || lower.contains("archive")
        || lower.contains("backup")
}

fn walk_project_folders(dir: &std::path::Path, depth: usize, found: &mut Vec<String>) {
    if depth > PROJECT_SCAN_MAX_DEPTH || found.len() >= PROJECT_SCAN_MAX_RESULTS {
        return;
    }
    if depth > 0 && dir.join(".git").exists() {
        found.push(dir.to_string_lossy().to_string());
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) && !skip_project_scan_dir(&name) {
            walk_project_folders(&entry.path(), depth + 1, found);
        }
    }
}

#[tauri::command]
pub fn fs_create(path: String, is_dir: bool) -> Result<(), String> {
    let path = PathBuf::from(path);
    if is_dir {
        fs::create_dir_all(&path).map_err(|error| error.to_string())
    } else {
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub fn fs_rename(path: String, new_name: String) -> Result<String, String> {
    if new_name.contains('/') || new_name.trim().is_empty() {
        return Err("New name must be a single non-empty path segment".to_string());
    }

    let source = PathBuf::from(path);
    let target = source
        .parent()
        .ok_or_else(|| "Cannot rename path without a parent".to_string())?
        .join(new_name);
    fs::rename(&source, &target).map_err(|error| error.to_string())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn fs_delete(path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if path.parent().is_none() {
        return Err("Refusing to delete a filesystem root".to_string());
    }

    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.is_dir() {
        fs::remove_dir_all(&path).map_err(|error| error.to_string())
    } else {
        fs::remove_file(&path).map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub fn fs_read_file(path: String) -> Result<String, String> {
    fs::read_to_string(path).map_err(|error| error.to_string())
}

const AGENT_OPS_PLAN_FILE: &str = "MASTER_PLAN.md";
const AGENT_OPS_TOOL_FILE: &str = "agent_ops.py";
const AGENT_OPS_UNCONFIGURED: &str =
    "No shared agent queue is configured. Set agentOpsRoot in the TermFleet config file, or TERMFLEET_AGENT_OPS_ROOT.";
const TASK_RUN_REGISTRY_RELATIVE_PATH: &str = ".local/share/terminal-workspace/task-runs.json";

fn task_run_registry_path() -> Result<PathBuf, String> {
    let home =
        std::env::var_os("HOME").ok_or_else(|| "Home directory is unavailable".to_string())?;
    Ok(PathBuf::from(home).join(TASK_RUN_REGISTRY_RELATIVE_PATH))
}

#[tauri::command]
pub fn task_run_registry_read() -> Result<String, String> {
    let path = task_run_registry_path()?;
    match fs::read_to_string(path) {
        Ok(contents) => {
            let value: serde_json::Value = serde_json::from_str(&contents)
                .map_err(|error| format!("Task run registry is invalid: {error}"))?;
            if !value.is_array() {
                return Err("Task run registry must contain an array".to_string());
            }
            Ok(contents)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok("[]".to_string()),
        Err(error) => Err(format!("Could not read task run registry: {error}")),
    }
}

#[tauri::command]
pub fn task_run_registry_write(contents: String) -> Result<(), String> {
    if contents.len() > 256 * 1024 {
        return Err("Task run registry is too large".to_string());
    }
    let value: serde_json::Value = serde_json::from_str(&contents)
        .map_err(|error| format!("Task run registry is invalid: {error}"))?;
    if !value.is_array() {
        return Err("Task run registry must contain an array".to_string());
    }
    let path = task_run_registry_path()?;
    let parent = path
        .parent()
        .ok_or_else(|| "Task run registry has no parent".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create task run registry directory: {error}"))?;
    let lock = path.with_extension("json.lock");
    let _lock = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&lock)
        .map_err(|_| "Task run registry is busy".to_string())?;
    let temp = path.with_extension(format!("json.{}.tmp", std::process::id()));
    let result = (|| {
        fs::write(&temp, contents)
            .map_err(|error| format!("Could not write task run registry: {error}"))?;
        fs::rename(&temp, &path)
            .map_err(|error| format!("Could not promote task run registry: {error}"))
    })();
    let _ = fs::remove_file(&temp);
    let _ = fs::remove_file(&lock);
    result
}

#[tauri::command]
pub fn agent_ops(
    operation: String,
    task_id: Option<String>,
    status: Option<String>,
    agent: Option<String>,
    include_done: Option<bool>,
    note: Option<String>,
    evidence: Option<String>,
) -> Result<serde_json::Value, String> {
    let config = user_config::load();
    let root = user_config::agent_ops_root(&config)
        .ok_or_else(|| AGENT_OPS_UNCONFIGURED.to_string())?;
    let script = PathBuf::from(&root).join(AGENT_OPS_TOOL_FILE);
    let plan = PathBuf::from(&root).join(AGENT_OPS_PLAN_FILE);
    if !script.is_file() || !plan.is_file() {
        return Err(format!(
            "Canonical agent-ops queue is unavailable at {root}"
        ));
    }
    if operation == "authority" {
        return Ok(serde_json::json!({
            "schemaVersion": 1,
            "source": plan.to_string_lossy(),
            "mutationBoundary": script.to_string_lossy(),
        }));
    }
    let readback_task_id = task_id.clone();
    let mut command = Command::new("python3");
    command.arg(&script).arg("--plan").arg(&plan);
    match operation.as_str() {
        "list" => {
            command.arg("list").arg("--json");
            if include_done.unwrap_or(true) {
                command.arg("--all");
            }
        }
        "read" => {
            command
                .arg("read")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--json");
        }
        "validate" => {
            command.arg("validate").arg("--json");
        }
        "claim" => {
            command
                .arg("claim")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--agent")
                .arg(agent.ok_or_else(|| "An agent identity is required".to_string())?);
        }
        "progress" => {
            command
                .arg("progress")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--agent")
                .arg(agent.ok_or_else(|| "An agent identity is required".to_string())?)
                .arg("--note")
                .arg(note.ok_or_else(|| "A progress note is required".to_string())?);
        }
        "done" => {
            command
                .arg("done")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--agent")
                .arg(agent.ok_or_else(|| "An agent identity is required".to_string())?)
                .arg("--evidence")
                .arg(evidence.ok_or_else(|| "Completion evidence is required".to_string())?);
        }
        "transition" => {
            let task_id = task_id.ok_or_else(|| "A task ID is required".to_string())?;
            let status = status.ok_or_else(|| "A status is required".to_string())?;
            let agent = agent.ok_or_else(|| "An agent identity is required".to_string())?;
            command
                .arg("transition")
                .arg(task_id)
                .arg("--status")
                .arg(status)
                .arg("--agent")
                .arg(agent)
                .arg("--json");
        }
        _ => return Err("Unsupported canonical agent-ops operation".to_string()),
    }
    let output = command
        .output()
        .map_err(|error| format!("Could not start canonical agent-ops: {error}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    let value: serde_json::Value = if matches!(operation.as_str(), "claim" | "progress" | "done") {
        let mut readback = Command::new("python3");
        readback
            .arg(&script)
            .arg("--plan")
            .arg(&plan)
            .arg("read")
            .arg(readback_task_id.ok_or_else(|| "A task ID is required".to_string())?)
            .arg("--json");
        let read_output = readback
            .output()
            .map_err(|error| format!("Could not read the canonical task back: {error}"))?;
        if !read_output.status.success() {
            return Err(String::from_utf8_lossy(&read_output.stderr)
                .trim()
                .to_string());
        }
        serde_json::from_slice(&read_output.stdout).map_err(|error| {
            format!("Canonical agent-ops read-back returned invalid JSON: {error}")
        })?
    } else {
        serde_json::from_slice(&output.stdout)
            .map_err(|error| format!("Canonical agent-ops returned invalid JSON: {error}"))?
    };
    if value
        .get("schemaVersion")
        .and_then(serde_json::Value::as_u64)
        != Some(1)
    {
        return Err("Canonical agent-ops returned an unsupported schema".to_string());
    }
    Ok(value
        .get("tasks")
        .cloned()
        .map(|tasks| serde_json::json!({"schemaVersion": 1, "tasks": tasks}))
        .or_else(|| {
            value
                .get("task")
                .cloned()
                .map(|task| serde_json::json!({"schemaVersion": 1, "task": task}))
        })
        .unwrap_or(value))
}

#[tauri::command]
pub fn fs_open_external(path: String) -> Result<(), String> {
    let launchers: [(&str, &[&str]); 3] = [("kate", &[]), ("xdg-open", &[]), ("gio", &["open"])];

    for (command, args) in launchers {
        let mut child = Command::new(command);
        child
            .args(args)
            .arg(&path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if child.spawn().is_ok() {
            return Ok(());
        }
    }

    Err(
        "Could not find Kate or another desktop opener (tried kate, xdg-open, and gio)."
            .to_string(),
    )
}

#[tauri::command]
pub fn fs_write_file(path: String, contents: String) -> Result<(), String> {
    fs::write(path, contents).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn cockpit_snapshot_write(contents: String) -> Result<(), String> {
    let Some(permit) = crate::cockpit_health::SNAPSHOT_WRITER.try_acquire() else {
        return Ok(()); // Keep at most one blocking writer, even after a deadline.
    };
    let write = tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit; // Worker owns the guard; timeout does not release it.
        let started = std::time::Instant::now();
        let result = write_cockpit_snapshot(contents);
        if started.elapsed() > std::time::Duration::from_secs(2) {
            eprintln!("cockpit snapshot write slow: {} ms", started.elapsed().as_millis());
        }
        result
    });
    tokio::time::timeout(std::time::Duration::from_secs(3), write)
        .await.map_err(|_| "Cockpit snapshot write deadline exceeded".to_string())?
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn cockpit_heartbeat_write() -> Result<(), String> {
    let Some(permit) = crate::cockpit_health::HEARTBEAT_WRITER.try_acquire() else {
        return Ok(());
    };
    let runtime = std::env::var_os("XDG_RUNTIME_DIR")
        .map(std::path::PathBuf::from)
        .ok_or_else(|| "Runtime directory unavailable".to_string())?;
    let write = tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        crate::cockpit_health::write_heartbeat(&runtime, std::process::id())
            .map(|_| ()).map_err(|error| error.to_string())
    });
    tokio::time::timeout(std::time::Duration::from_secs(3), write)
        .await.map_err(|_| "Cockpit heartbeat deadline exceeded".to_string())?
        .map_err(|error| error.to_string())?
}

fn write_cockpit_snapshot(contents: String) -> Result<(), String> {
    use std::io::Write;
    const MAX_TRACE_BYTES: u64 = 25 * 1024 * 1024;

    // Older dock windows can outlive a release restart and still call this command.
    // Drop only their retired synthetic panes; one stale pane must not suppress the
    // current dock's rendered evidence for every other pane.
    let contents = match serde_json::from_str::<serde_json::Value>(&contents) {
        Ok(mut payload) => {
            if let Some(terminals) = payload
                .get_mut("terminals")
                .and_then(serde_json::Value::as_array_mut)
            {
                terminals.retain(|entry| {
                    let text = entry.to_string();
                    !text.contains("Working toward:")
                        && !text.contains("Ready to work in the ")
                        && !text.contains("Supporting work in the ")
                        && !text.contains("Ready to receive work in ")
                });
                for entry in terminals.iter_mut() {
                    let Some(record) = entry.as_object_mut() else {
                        continue;
                    };
                    let task = record
                        .get("task")
                        .and_then(serde_json::Value::as_str)
                        .map(str::trim)
                        .unwrap_or_default()
                        .to_string();
                    let context = record
                        .get("context")
                        .and_then(serde_json::Value::as_str)
                        .map(str::trim)
                        .unwrap_or_default()
                        .to_string();
                    if !task.is_empty() && task.eq_ignore_ascii_case(&context) {
                        record.insert(
                            "context".to_string(),
                            serde_json::Value::String(String::new()),
                        );
                        record.insert(
                            "contextSource".to_string(),
                            serde_json::Value::String("missing".to_string()),
                        );
                        record.remove("mainUserAsk");
                    }
                    let context = record
                        .get("context")
                        .and_then(serde_json::Value::as_str)
                        .map(str::trim)
                        .unwrap_or_default()
                        .to_string();
                    let normalized_task = task.split_whitespace().collect::<Vec<_>>().join(" ");
                    let task_is_neutral = normalized_task.is_empty()
                        || normalized_task.len() < 8
                        || matches!(
                            normalized_task.to_ascii_lowercase().as_str(),
                            "task not captured"
                                | "activity not captured"
                                | "goal not captured"
                                | "context not captured"
                                | "status unavailable"
                                | "waiting for a clear task"
                                | "no task declared"
                                | "no active work"
                                | "ready"
                                | "idle"
                                | "working"
                                | "unknown"
                        );
                    if task_is_neutral && context.starts_with("Keep this pane focused on ") {
                        record.insert(
                            "context".to_string(),
                            serde_json::Value::String(String::new()),
                        );
                        record.insert(
                            "contextSource".to_string(),
                            serde_json::Value::String("missing".to_string()),
                        );
                        record.remove("mainUserAsk");
                        continue;
                    }
                    if context.is_empty() {
                        record.insert(
                            "contextSource".to_string(),
                            serde_json::Value::String("missing".to_string()),
                        );
                    }
                }
            }
            serde_json::to_string(&payload).map_err(|error| error.to_string())?
        }
        Err(_) => contents,
    };

    let root = std::env::var_os("TERMFLEET_COCKPIT_SNAPSHOT_PATH")
        .map(std::path::PathBuf::from)
        .and_then(|path| path.parent().map(std::path::Path::to_path_buf))
        .or_else(|| crate::pty::data_root_dir().map(|dir| dir.join("agent-status")))
        .ok_or_else(|| "Could not resolve data directory".to_string())?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    let snapshot = std::env::var_os("TERMFLEET_COCKPIT_SNAPSHOT_PATH")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| root.join("cockpit-snapshot.json"));
    let temporary = snapshot.with_extension("json.tmp");
    fs::write(&temporary, contents.as_bytes()).map_err(|error| error.to_string())?;
    fs::rename(&temporary, &snapshot).map_err(|error| error.to_string())?;

    let trace = root.join("cockpit-header-trace.jsonl");
    let incoming_bytes = contents.len() as u64 + 1;
    if fs::metadata(&trace)
        .map(|metadata| metadata.len().saturating_add(incoming_bytes) > MAX_TRACE_BYTES)
        .unwrap_or(false)
    {
        let previous = root.join("cockpit-header-trace.jsonl.1");
        let _ = fs::remove_file(&previous);
        fs::rename(&trace, &previous).map_err(|error| error.to_string())?;
    }
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(trace)
        .map_err(|error| error.to_string())?;
    writeln!(file, "{contents}").map_err(|error| error.to_string())?;

    Ok(())
}

/// Path of the durable workspace-layout mirror. Lives next to the per-session
/// scrollback so the tab→session mapping survives a localStorage wipe (verifier
/// `RESET_STATE`, dev↔release origin change, browser data clear).
fn workspace_layout_file() -> Result<PathBuf, String> {
    let root = crate::pty::data_root_dir()
        .ok_or_else(|| "Could not resolve data directory".to_string())?;
    use std::os::unix::fs::DirBuilderExt;
    if !root.exists() {
        fs::DirBuilder::new().recursive(true).mode(0o700).create(&root).map_err(|error| error.to_string())?;
    }
    Ok(root.join("workspace.json"))
}

#[tauri::command]
pub fn workspace_layout_save(contents: String) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let path = workspace_layout_file()?;
    let source_lock = crate::mutation_lock::MutationLock::acquire(&path)?;
    let parent = path.parent().ok_or("Workspace parent is unavailable")?;
    let metadata = fs::symlink_metadata(parent).map_err(|error| error.to_string())?;
    if !metadata.is_dir() || metadata.uid() != unsafe { libc::geteuid() }
        || fs::canonicalize(parent).ok().as_deref() != Some(parent) {
        return Err("Workspace parent is not a canonical owned secure directory".into());
    }
    let validate_destination = || -> Result<(), String> {
        match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_file() && meta.uid() == unsafe { libc::geteuid() }
                && meta.nlink() == 1 && meta.mode() & 0o022 == 0 => Ok(()),
            Ok(_) => Err("Workspace destination is not an owned secure regular file".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    };
    validate_destination()?;
    // A unique create_new temporary cannot follow the historical json.tmp link.
    let tmp = parent.join(format!(".workspace-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_CLOEXEC).open(&tmp).map_err(|error| error.to_string())?;
        file.write_all(contents.as_bytes()).and_then(|_| file.sync_all()).map_err(|error| error.to_string())?;
        source_lock.validate()?;
        validate_destination()?;
        fs::rename(&tmp, &path).map_err(|error| error.to_string())?;
        fs::File::open(parent).and_then(|directory| directory.sync_all()).map_err(|error| error.to_string())
    })();
    if result.is_err() { let _ = fs::remove_file(&tmp); }
    result
}

#[tauri::command]
pub fn workspace_layout_load() -> Result<Option<String>, String> {
    let path = workspace_layout_file()?;
    match fs::read_to_string(&path) {
        Ok(contents) => Ok(Some(contents)),
        Err(ref error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn workspace_persisted_sessions() -> Vec<crate::pty::PersistedSessionSummary> {
    crate::pty::list_persisted_sessions()
}

#[cfg(test)]
mod tests {
    use super::{
        agent_status_sidecar_file, classify_daemon_pane_with,
        conversation_owner_from_sessions_with, is_managed_termfleet_worktree_path,
        live_session_root_pid_with, normalize_selected_folder, parse_meminfo_bytes,
        parse_pressure_avg10, sanitize_paste_log_line, shell_quote,
        workstream_prepare_dedicated_worktree, workstream_remove_dedicated_worktree,
        worktree_branch_for, worktree_target_for, sanitize_latency_trace_value,
        daemon_input_trace_details, trim_latency_trace_file, DaemonInputEvent, DaemonPaneRoot,
    };
    use crate::pane_process::{PaneAgentProviderOwner, PaneAgentRuntimeOwner};
    use crate::pty::{PersistedSessionSummary, PtyExitStatus, PtySessionSummary, SessionLifecycle};
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[cfg(target_os = "linux")]
    #[test]
    fn child_result_publication_is_private_and_never_follows_old_temporary_symlink() {
        use std::os::unix::fs::{MetadataExt, symlink};
        const CHILD: &str = "TF_PRIVATE_CHILD_RESULT_UMASK_CHILD";
        if std::env::var_os(CHILD).is_none() {
            let root = std::env::temp_dir().join(format!("tf-result-writer-{}", uuid::Uuid::new_v4()));
            fs::create_dir(&root).unwrap();
            let status = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "commands::tests::child_result_publication_is_private_and_never_follows_old_temporary_symlink", "--nocapture"])
                .env(CHILD, "1").env("XDG_DATA_HOME", &root).status().unwrap();
            fs::remove_dir_all(root).unwrap();
            assert!(status.success(), "isolated child result fixture failed");return;
        }
        unsafe { libc::umask(0o002); }
        let result = r#"{"ok":true,"received":false}"#;
        super::child_request_complete("private-result-one".into(), result.into()).unwrap();
        let dir = super::child_requests_dir();
        let path = dir.join("private-result-one.result.json");
        let metadata = fs::metadata(&path).unwrap();
        let victim = dir.join("victim");fs::write(&victim, "untouched").unwrap();
        let old_tmp = dir.join("private-result-two.result.json.tmp");symlink(&victim, &old_tmp).unwrap();
        super::child_request_complete("private-result-two".into(), result.into()).unwrap();
        assert_eq!((metadata.mode() & 0o777, fs::read_to_string(&victim).unwrap()), (0o600, "untouched".to_owned()), "result must be private and must never follow historical temporary links");
        assert!(fs::symlink_metadata(old_tmp).unwrap().is_symlink());
        assert_eq!(metadata.uid(), unsafe { libc::geteuid() });assert_eq!(metadata.nlink(), 1);
        assert_eq!(fs::read_to_string(&path).unwrap(), result);
        assert_eq!(fs::read_to_string(dir.join("private-result-two.result.json")).unwrap(), result);
        assert!(super::child_request_complete("../invalid".into(), result.into()).is_err());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn workspace_save_is_private_and_never_follows_old_temporary_symlink() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
        const CHILD: &str = "TF_PRIVATE_WORKSPACE_UMASK_CHILD";
        if std::env::var_os(CHILD).is_none() {
            let root = std::env::temp_dir().join(format!("tf-workspace-writer-{}", uuid::Uuid::new_v4()));
            fs::create_dir(&root).unwrap();
            let status = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "commands::tests::workspace_save_is_private_and_never_follows_old_temporary_symlink", "--nocapture"])
                .env(CHILD, "1").env("XDG_DATA_HOME", &root).status().unwrap();
            fs::remove_dir_all(root).unwrap();
            assert!(status.success(), "isolated workspace publication fixture failed");
            return;
        }
        unsafe { libc::umask(0o002); }
        let path = super::workspace_layout_file().unwrap();
        let victim = path.parent().unwrap().join("victim");
        fs::write(&victim, "untouched").unwrap();
        let old_temp = path.with_extension("json.tmp");
        symlink(&victim, &old_temp).unwrap();
        super::workspace_layout_save("exact workspace".into()).unwrap();
        assert_eq!(fs::read_to_string(&victim).unwrap(), "untouched", "workspace publication followed the predictable temporary symlink");
        assert_eq!(fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        assert!(fs::symlink_metadata(old_temp).unwrap().is_symlink());
        assert_eq!(fs::read_to_string(&path).unwrap(), "exact workspace");
        // Parent mode is not part of the selected workspace-file contract.
        fs::set_permissions(path.parent().unwrap(), fs::Permissions::from_mode(0o775)).unwrap();
        super::workspace_layout_save("exact workspace".into()).unwrap();
        assert_eq!(fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        fs::remove_file(&path).unwrap();
        symlink(&victim, &path).unwrap();
        assert!(super::workspace_layout_save("forbidden linked destination".into()).is_err());
        assert_eq!(fs::read_to_string(&victim).unwrap(), "untouched");
        fs::remove_file(&path).unwrap();
        super::workspace_layout_save("exact workspace".into()).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o664)).unwrap();
        assert!(super::workspace_layout_save("forbidden replacement".into()).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "exact workspace");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn workspace_save_respects_native_creation_source_lock() {
        use std::io::{Read, Write};
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        use std::process::Stdio;
        // This fixture deliberately exercises the real selected workspace path.
        // Refuse host execution before creating or modifying that path.
        let home = std::env::var("HOME").unwrap();
        assert!(home.starts_with("/tmp/") && home.ends_with("/home"), "private HOME required");
        let mounted = fs::read_to_string("/proc/self/mountinfo").unwrap();
        // The passwd home names the mount masked by the private process runner;
        // HOME alone is insufficient evidence of filesystem isolation.
        let passwd_home = unsafe {
            let entry = libc::getpwuid(libc::geteuid());
            assert!(!entry.is_null());
            std::ffi::CStr::from_ptr((*entry).pw_dir).to_str().unwrap().to_owned()
        };
        assert!(mounted.lines().any(|line| line.split(' ').nth(4) == Some(passwd_home.as_str())), "physical private home mount required");
        let path = super::workspace_layout_file().unwrap();
        // This is an owned private fixture, not migration of a saved layout.
        fs::set_permissions(path.parent().unwrap(), fs::Permissions::from_mode(0o700)).unwrap();
        fs::write(&path, "original workspace").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        let lock_path = PathBuf::from(format!("{}.mutation.lock", path.display()));
        let lock = fs::OpenOptions::new().write(true).create(true).truncate(false).mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK).open(&lock_path).unwrap();
        drop(lock);
        let mut owner = Command::new("/usr/bin/flock").arg("-n").arg(&lock_path)
            .args(["/bin/sh", "-c", "printf held; cat >/dev/null"])
            .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        let mut ready = [0; 4]; owner.stdout.as_mut().unwrap().read_exact(&mut ready).unwrap();
        assert_eq!(&ready,b"held");
        let result = super::workspace_layout_save("changed workspace".into());
        // Release the holder before assertions, even on the meaningful RED.
        owner.stdin.take().unwrap().flush().unwrap();
        assert!(owner.wait().unwrap().success());
        assert!(result.is_err(), "workspace save crossed held native source lock");
        assert_eq!(fs::read_to_string(&path).unwrap(), "original workspace");
        super::workspace_layout_save("changed workspace".into()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "changed workspace");
    }

    #[test]
    fn latency_trace_sanitizer_removes_terminal_contents_recursively() {
        let mut trace = serde_json::json!({
            "data": "typed-secret",
            "key": "x",
            "nested": { "output": "private-output", "durationMs": 12 }
        });
        sanitize_latency_trace_value(&mut trace);
        assert_eq!(trace["dataLength"], "typed-secret".len());
        assert_eq!(trace["keyCategory"], "printable");
        assert_eq!(trace["nested"]["durationMs"], 12);
        assert!(trace.get("data").is_none());
        assert!(trace["nested"].get("output").is_none());
        assert!(!trace.to_string().contains("typed-secret"));
        assert!(!trace.to_string().contains("private-output"));
    }

    #[test]
    fn daemon_input_latency_trace_keeps_metadata_without_typed_text() {
        let event: DaemonInputEvent = serde_json::from_str(
            r#"{"id":"pane-1","data":"private-typed-text","seqIds":[4,5]}"#,
        )
        .unwrap();
        let details = daemon_input_trace_details(&event);
        assert!(details.contains("id=pane-1"));
        assert!(details.contains("bytes=18"));
        assert!(details.contains("seq_ids=Some([4, 5])"));
        assert!(!details.contains("private-typed-text"));
    }

    #[test]
    fn latency_trace_rotation_keeps_recent_complete_lines() {
        let path = std::env::temp_dir().join(format!(
            "termfleet-latency-rotation-test-{}.jsonl",
            std::process::id()
        ));
        fs::write(&path, "old line\nkeep one\nkeep two\n").unwrap();
        trim_latency_trace_file(&path, 20).unwrap();
        let contents = fs::read_to_string(&path).unwrap();
        let _ = fs::remove_file(path);
        assert_eq!(contents, "keep one\nkeep two\n");
    }

    fn session_summary(
        id: &str,
        pid: Option<u32>,
        last_exit: Option<PtyExitStatus>,
    ) -> PtySessionSummary {
        PtySessionSummary {
            id: id.to_string(),
            pid,
            initial_cwd: None,
            command: "/bin/bash".to_string(),
            scrollback_bytes: 0,
            subscriber_count: 0,
            last_exit,
            runtime_run_id: None,
            managed_agent_provider: None,
        }
    }

    #[test]
    fn exact_runtime_uses_live_daemon_ownership_without_historical_spawn_events() {
        let ended = session_summary(
            "terminal-ended",
            Some(4242),
            Some(PtyExitStatus {
                code: 0,
                success: true,
                description: "exited".to_string(),
            }),
        );
        let live = session_summary("terminal-live", Some(4343), None);
        assert_eq!(
            live_session_root_pid_with(
                &[ended, live.clone()],
                &[live.clone()],
                "terminal-ended",
                |_, _| true,
            ),
            None
        );
        assert_eq!(
            live_session_root_pid_with(
                &[live.clone()],
                &[live.clone()],
                "terminal-live",
                |session, pid| session.id == "terminal-live" && pid == 4343,
            ),
            Some(4343)
        );
        assert_eq!(
            live_session_root_pid_with(&[live.clone()], &[live], "terminal-live", |_, _| false,),
            None,
            "a PID that is not currently owned by the daemon session must fail closed"
        );
        assert_eq!(
            classify_daemon_pane_with(
                &[session_summary("terminal-live", Some(4343), None)],
                &[session_summary("terminal-live", Some(4343), None)],
                "terminal-live",
                |_, _| false,
            ),
            DaemonPaneRoot::Unverified,
            "an owned daemon pane with failed live ownership must not fall back to env identity"
        );
        assert_eq!(
            classify_daemon_pane_with(
                &[session_summary("terminal-other", Some(4343), None)],
                &[session_summary("terminal-other", Some(4343), None)],
                "terminal-missing",
                |_, _| false,
            ),
            DaemonPaneRoot::Missing,
            "only an authoritative daemon response with no exact session may use env fallback"
        );
        assert_eq!(
            classify_daemon_pane_with(
                &[session_summary("terminal-live", Some(4343), None)],
                &[session_summary("terminal-live", Some(4444), None)],
                "terminal-live",
                |_, _| true,
            ),
            DaemonPaneRoot::Unverified,
            "a pane whose daemon child changes between live observations must fail closed"
        );
    }

    #[test]
    fn exact_conversation_owner_returns_the_canonical_daemon_pane_and_provider_pid() {
        let first = vec![
            session_summary("terminal-saved-shell", Some(4100), None),
            session_summary("terminal-live-owner", Some(4200), None),
        ];
        let second = first.clone();
        let owner = conversation_owner_from_sessions_with(
            &first,
            &second,
            &[],
            4000,
            "codex",
            "019fae67-cccc-4ccc-8ccc-cccccccccccc",
            |pid, daemon_pid| daemon_pid == 4000 && matches!(pid, 4100 | 4200),
            |root_pid| {
                (root_pid == 4200).then(|| PaneAgentRuntimeOwner {
                    provider: "codex".to_string(),
                    provider_session_id: "019fae67-cccc-4ccc-8ccc-cccccccccccc".to_string(),
                    provider_pid: 4201,
                })
            },
            |_| None,
        )
        .unwrap()
        .unwrap();

        assert_eq!(owner.daemon_pane_id, "terminal-live-owner");
        assert_eq!(owner.daemon_root_pid, 4200);
        assert_eq!(owner.provider_pid, 4201);
    }

    #[test]
    fn exact_conversation_owner_uses_durable_pane_identity_when_live_argv_loses_it() {
        let first = vec![session_summary("terminal-live-owner", Some(4200), None)];
        let persisted = vec![PersistedSessionSummary {
            id: "terminal-live-owner".to_string(),
            cwd: Some("/work".to_string()),
            scrollback_bytes: 1,
            lifecycle: SessionLifecycle::Recoverable,
            backup_only: false,
            command: Some("codex".to_string()),
            provider: Some("codex".to_string()),
            provider_session_id: Some("019fae67-cccc-4ccc-8ccc-cccccccccccc".to_string()),
            outcome: None,
        }];
        let owner = conversation_owner_from_sessions_with(
            &first,
            &first,
            &persisted,
            4000,
            "codex",
            "019fae67-cccc-4ccc-8ccc-cccccccccccc",
            |pid, daemon_pid| daemon_pid == 4000 && pid == 4200,
            |_| None,
            |root_pid| {
                (root_pid == 4200).then(|| PaneAgentProviderOwner {
                    provider: "codex".to_string(),
                    provider_pid: 4201,
                })
            },
        )
        .unwrap()
        .unwrap();

        assert_eq!(owner.daemon_pane_id, "terminal-live-owner");
        assert_eq!(owner.provider_pid, 4201);
    }

    #[test]
    fn system_pressure_meminfo_parser_converts_kib_to_bytes() {
        let parsed = parse_meminfo_bytes(
            "MemTotal:       81788928 kB\nMemAvailable:   30408704 kB\nSwapTotal:      33554428 kB\nSwapFree:       11534336 kB\n",
        );

        assert_eq!(parsed.get("MemTotal"), Some(&(81788928 * 1024)));
        assert_eq!(parsed.get("MemAvailable"), Some(&(30408704 * 1024)));
        assert_eq!(parsed.get("SwapTotal"), Some(&(33554428 * 1024)));
        assert_eq!(parsed.get("SwapFree"), Some(&(11534336 * 1024)));
    }

    #[test]
    fn system_pressure_psi_parser_reads_some_avg10() {
        let parsed = parse_pressure_avg10(
            "some avg10=4.25 avg60=2.00 avg300=1.00 total=123\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n",
        );

        assert_eq!(parsed, Some(4.25));
    }

    #[test]
    fn agent_status_sidecar_file_accepts_valid_names_inside_status_dir() {
        let path = agent_status_sidecar_file("pane-0888c672.json").expect("valid pane name");
        assert!(path.ends_with("terminal-workspace/agent-status/pane-0888c672.json"));
        let cwd_keyed = agent_status_sidecar_file("41ad229e.json").expect("valid cwd name");
        assert!(cwd_keyed.ends_with("terminal-workspace/agent-status/41ad229e.json"));
    }

    #[test]
    fn agent_status_sidecar_file_rejects_traversal_and_foreign_names() {
        for name in [
            "",
            "../secrets.json",
            "..%2fsecrets.json",
            "/etc/passwd",
            "pane/../../x.json",
            "pane-0888c672.txt",
            "PANE-0888C672.JSON",
            "pane 0888c672.json",
            "cockpit-header-trace.jsonl",
        ] {
            assert!(
                agent_status_sidecar_file(name).is_err(),
                "expected rejection for {name:?}"
            );
        }
    }

    fn unique_test_dir(name: &str) -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("termfleet-{name}-{suffix}"))
    }

    fn git(cwd: &Path, args: &[&str]) {
        let output = Command::new("git")
            .arg("-C")
            .arg(cwd)
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
    }

    fn create_git_repo(root: &Path) {
        fs::create_dir_all(root).unwrap();
        git(root, &["init"]);
        git(
            root,
            &["config", "user.email", "termfleet-test@example.invalid"],
        );
        git(root, &["config", "user.name", "TermFleet Test"]);
        fs::write(root.join("README.md"), "termfleet test\n").unwrap();
        git(root, &["add", "README.md"]);
        git(root, &["commit", "-m", "initial"]);
    }

    #[test]
    fn selected_folder_output_is_trimmed() {
        assert_eq!(
            normalize_selected_folder("/home/operator/project\n"),
            Some("/home/operator/project".to_string())
        );
    }

    #[test]
    fn selected_folder_output_accepts_file_url_prefix() {
        assert_eq!(
            normalize_selected_folder("file:///home/operator/project\n"),
            Some("/home/operator/project".to_string())
        );
    }

    #[test]
    fn empty_selected_folder_means_cancelled() {
        assert_eq!(normalize_selected_folder("\n"), None);
    }

    #[test]
    fn paste_log_lines_are_ascii_single_line() {
        assert_eq!(
            sanitize_paste_log_line("read returned len=27 \u{2192} sending\nnext\tfield"),
            "read returned len=27 ? sending next field"
        );
    }

    #[test]
    fn paste_log_lines_are_bounded() {
        let sanitized = sanitize_paste_log_line(&"x".repeat(1200));
        assert!(sanitized.len() <= 903);
        assert!(sanitized.ends_with("..."));
    }

    #[test]
    fn shell_quote_handles_single_quotes() {
        assert_eq!(
            shell_quote("/tmp/termfleet's adapter.sh"),
            "'/tmp/termfleet'\\''s adapter.sh'"
        );
    }

    #[test]
    fn worktree_branch_sanitizes_run_id() {
        assert_eq!(
            worktree_branch_for("codex-LX 12_3/ABC"),
            "termfleet/codex-lx-12_3-abc"
        );
    }

    #[test]
    fn worktree_target_uses_sibling_termfleet_directory() {
        let target = worktree_target_for(&PathBuf::from("/tmp/my repo"), "codex/run 1").unwrap();
        assert_eq!(
            target,
            PathBuf::from("/tmp/.termfleet-worktrees/my-repo/codex-run-1")
        );
    }

    #[test]
    fn cleanup_guard_accepts_only_managed_worktree_paths() {
        assert!(is_managed_termfleet_worktree_path(&PathBuf::from(
            "/tmp/.termfleet-worktrees/repo/run"
        )));
        assert!(!is_managed_termfleet_worktree_path(&PathBuf::from(
            "/tmp/repo"
        )));
    }

    #[test]
    fn dedicated_worktree_can_be_provisioned_and_removed() {
        let root = unique_test_dir("worktree-cycle");
        let repo = root.join("repo");
        create_git_repo(&repo);

        let prepared = workstream_prepare_dedicated_worktree(
            Some(repo.display().to_string()),
            "codex-proof-run".to_string(),
        )
        .unwrap();
        assert_eq!(prepared.isolation_status.as_deref(), Some("ready"));
        let worktree_path = prepared.worktree_path.expect("worktree path");
        let worktree = PathBuf::from(&worktree_path);
        assert!(worktree.join(".git").exists());
        assert_eq!(
            fs::read_to_string(worktree.join("README.md")).unwrap(),
            "termfleet test\n"
        );

        let cleanup = workstream_remove_dedicated_worktree(worktree_path).unwrap();
        assert_eq!(cleanup.status, "removed");
        assert!(!worktree.exists());

        fs::remove_dir_all(root).unwrap();
    }
}

// ---------------------------------------------------------------------------
// TC-060: vendor session records + a pane's running command.
//
// Claude Code and Codex each write a complete session record to disk on their
// own, with no hook involvement, so these cover hand-started and long-running
// panes — the exact class that used to render "Task not captured". Rust owns the
// directories so a hostile session id can't escape them; the frontend supplies
// only the id and does all parsing (see `src/lib/sessionTranscript.ts`).
// ---------------------------------------------------------------------------

/// Rollouts reach 11.7 MB; only the tail carries current state.
// Status polling reads this tail for every agent pane on each refresh. Keep it large
// enough for the recent records parser, but small enough that dozens of panes cannot
// turn a 4-second badge sweep into sustained disk pressure.
pub const TRANSCRIPT_TAIL_BYTES: usize = 32 * 1024;
pub const TRANSCRIPT_CONTEXT_BYTES: usize = 262_144;

fn valid_session_id(session_id: &str) -> bool {
    !session_id.is_empty()
        && session_id.len() <= 64
        && session_id
            .chars()
            .all(|c| c.is_ascii_hexdigit() || c == '-')
}

fn read_tail(path: &std::path::Path, max_bytes: usize) -> Result<String, String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let len = file
        .metadata()
        .map_err(|e| format!("stat {}: {e}", path.display()))?
        .len();
    let take = std::cmp::min(max_bytes as u64, len);
    file.seek(SeekFrom::Start(len - take))
        .map_err(|e| format!("seek {}: {e}", path.display()))?;
    let mut buf = vec![0u8; take as usize];
    file.read_exact(&mut buf)
        .map_err(|e| format!("read {}: {e}", path.display()))?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

fn is_relevant_transcript_record(line: &str) -> bool {
    let Ok(record) = serde_json::from_str::<serde_json::Value>(line) else {
        return false;
    };
    if record.get("isSidechain").and_then(|value| value.as_bool()) == Some(true) {
        return false;
    }
    if record.get("type").and_then(|value| value.as_str()) == Some("user") {
        let content = record
            .get("message")
            .and_then(|message| message.get("content"));
        return content.is_some_and(|content| {
            content.is_string()
                || content.as_array().is_some_and(|blocks| {
                    blocks.iter().any(|block| {
                        block.get("type").and_then(|value| value.as_str()) == Some("text")
                    })
                })
        });
    }
    record
        .get("payload")
        .and_then(|payload| payload.get("type"))
        .and_then(|value| value.as_str())
        == Some("user_message")
}

fn read_relevant_transcript_records(
    path: &std::path::Path,
    max_bytes: usize,
) -> Result<String, String> {
    use std::collections::VecDeque;
    use std::io::BufRead;

    let file = std::fs::File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut records: VecDeque<String> = VecDeque::new();
    let mut bytes = 0usize;
    for line in std::io::BufReader::new(file).lines() {
        let line = line.map_err(|e| format!("read {}: {e}", path.display()))?;
        let line_bytes = line.len() + 1;
        if line_bytes > max_bytes || !is_relevant_transcript_record(&line) {
            continue;
        }
        while bytes + line_bytes > max_bytes {
            if let Some(removed) = records.pop_front() {
                bytes -= removed.len() + 1;
            } else {
                break;
            }
        }
        bytes += line_bytes;
        records.push_back(line);
    }
    Ok(records.into_iter().collect::<Vec<_>>().join("\n"))
}

fn find_file_named(
    root: &std::path::Path,
    depth: usize,
    matches: &dyn Fn(&str) -> bool,
) -> Option<std::path::PathBuf> {
    let entries = std::fs::read_dir(root).ok()?;
    let mut dirs = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_dir {
            dirs.push(entry.path());
        } else if matches(&name) {
            return Some(entry.path());
        }
    }
    if depth == 0 {
        return None;
    }
    for dir in dirs {
        if let Some(found) = find_file_named(&dir, depth - 1, matches) {
            return Some(found);
        }
    }
    None
}

fn session_transcript_path_in(
    home: &std::path::Path,
    provider: &str,
    session_id: &str,
) -> Result<Option<std::path::PathBuf>, String> {
    if !valid_session_id(session_id) {
        return Err(format!("invalid session id: {session_id}"));
    }
    match provider {
        "claude" => {
            let wanted = format!("{session_id}.jsonl");
            Ok(find_file_named(
                &home.join(".claude").join("projects"),
                2,
                &|name| name == wanted,
            ))
        }
        "codex" => {
            let suffix = format!("-{session_id}.jsonl");
            Ok(find_file_named(
                &home.join(".codex").join("sessions"),
                4,
                &|name| name.starts_with("rollout-") && name.ends_with(&suffix),
            ))
        }
        other => Err(format!("unknown provider: {other}")),
    }
}

#[derive(Clone)]
struct TranscriptPathCacheEntry {
    path: Option<std::path::PathBuf>,
}

type TranscriptPathCache = std::sync::Mutex<
    std::collections::HashMap<(std::path::PathBuf, String, String), TranscriptPathCacheEntry>,
>;

fn cached_transcript_path(
    cache: &TranscriptPathCache,
    key: (std::path::PathBuf, String, String),
    resolve: impl FnOnce() -> Result<Option<std::path::PathBuf>, String>,
) -> Result<Option<std::path::PathBuf>, String> {
    if let Some(entry) = cache
        .lock()
        .map_err(|_| "transcript path cache lock poisoned".to_string())?
        .get(&key)
        .cloned()
    {
        match entry.path {
            Some(path) if path.is_file() => return Ok(Some(path)),
            None => return Ok(None),
            _ => {}
        }
    }

    let path = resolve()?;
    cache
        .lock()
        .map_err(|_| "transcript path cache lock poisoned".to_string())?
        .insert(
            key,
            TranscriptPathCacheEntry { path: path.clone() },
        );
    Ok(path)
}

fn transcript_path_cache() -> &'static TranscriptPathCache {
    static CACHE: std::sync::OnceLock<TranscriptPathCache> = std::sync::OnceLock::new();
    CACHE.get_or_init(TranscriptPathCache::default)
}

pub fn session_transcript_path(
    provider: &str,
    session_id: &str,
) -> Result<Option<std::path::PathBuf>, String> {
    let home = dirs::home_dir().ok_or_else(|| "no home directory".to_string())?;
    let key = (home.clone(), provider.to_string(), session_id.to_string());
    cached_transcript_path(
        transcript_path_cache(),
        key,
        || session_transcript_path_in(&home, provider, session_id),
    )
}

/// Tail of a vendor session record for the cockpit task line. Missing file → `Ok(None)`.
// Off the main thread (TF-044): a sync Tauri command runs on the UI thread, so one
// slow read (a 338 MB Codex log) queued every other status request behind it.
#[tauri::command(async)]
pub fn session_transcript_read(
    provider: String,
    session_id: String,
) -> Result<Option<String>, String> {
    match session_transcript_path(&provider, &session_id)? {
        Some(path) => Ok(Some(read_tail(&path, TRANSCRIPT_TAIL_BYTES)?)),
        None => Ok(None),
    }
}

/// A larger tail for "Copy last reply": the newest agent message can be long and sit
/// behind big tool output, which the 32 KiB status tail would cut off.
#[tauri::command(async)]
pub fn session_transcript_reply_read(
    provider: String,
    session_id: String,
) -> Result<Option<String>, String> {
    const REPLY_TAIL_BYTES: usize = 4 * 1024 * 1024;
    match session_transcript_path(&provider, &session_id)? {
        Some(path) => Ok(Some(read_tail(&path, REPLY_TAIL_BYTES)?)),
        None => Ok(None),
    }
}

/// Bounded request history from across the record. This recovers concrete goals that
/// verbose tool output pushed out of both the opening and tail windows.
// Off the main thread (TF-044): a sync Tauri command runs on the UI thread, so one
// slow read (a 338 MB Codex log) queued every other status request behind it.
#[tauri::command(async)]
pub fn session_transcript_context_read(
    provider: String,
    session_id: String,
) -> Result<Option<String>, String> {
    match session_transcript_path(&provider, &session_id)? {
        Some(path) => Ok(Some(read_relevant_transcript_records(
            &path,
            TRANSCRIPT_CONTEXT_BYTES,
        )?)),
        None => Ok(None),
    }
}

/// The operator's opening request lives at the START of the record, so the tail can never
/// carry it — the tail holds the latest prompt ("/done", "go"). Without this the Task row
/// had to fall back to the agent's own session title, which is sometimes a slug
/// ("exercise-demo-gif-pipeline") that says nothing a week later.
pub const TRANSCRIPT_HEAD_BYTES: usize = 65_536;
pub const TRANSCRIPT_OPENING_SCAN_BYTES: usize = 4 * 1024 * 1024;

fn read_head(path: &std::path::Path, max_bytes: usize) -> Result<String, String> {
    use std::io::Read;
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut buf = vec![0u8; max_bytes];
    let read = file
        .read(&mut buf)
        .map_err(|e| format!("read {}: {e}", path.display()))?;
    buf.truncate(read);
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

fn is_opening_record(record: &serde_json::Value, provider: &str) -> bool {
    match provider {
        "claude" => {
            record.get("type").and_then(serde_json::Value::as_str) == Some("user")
                && record
                    .get("isSidechain")
                    .and_then(serde_json::Value::as_bool)
                    != Some(true)
        }
        "codex" => {
            let payload = match record.get("payload") {
                Some(value) => value,
                None => return false,
            };
            payload.get("type").and_then(serde_json::Value::as_str) == Some("user_message")
                || (record.get("type").and_then(serde_json::Value::as_str) == Some("response_item")
                    && payload.get("type").and_then(serde_json::Value::as_str) == Some("message")
                    && payload.get("role").and_then(serde_json::Value::as_str) == Some("user"))
        }
        _ => false,
    }
}

fn read_opening_record(
    path: &std::path::Path,
    provider: &str,
    max_bytes: usize,
) -> Result<String, String> {
    use std::io::BufRead;

    let file = std::fs::File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut reader = std::io::BufReader::new(file);
    let mut line = String::new();
    let mut scanned = 0usize;
    let mut records = Vec::new();
    while scanned < max_bytes {
        line.clear();
        let read = reader
            .read_line(&mut line)
            .map_err(|e| format!("read {}: {e}", path.display()))?;
        if read == 0 {
            break;
        }
        scanned = scanned.saturating_add(read);
        if let Ok(record) = serde_json::from_str::<serde_json::Value>(&line) {
            if is_opening_record(&record, provider) {
                records.push(line.trim_end_matches(['\r', '\n']).to_string());
                if records.len() >= 8 {
                    break;
                }
            }
        }
    }
    if records.is_empty() {
        read_head(path, TRANSCRIPT_HEAD_BYTES)
    } else {
        Ok(records.join("\n"))
    }
}

/// Head of a vendor session record — the opening request. Missing file → `Ok(None)`.
/// Same allowlisted directories and the same session-id validation as the tail reader.
// Off the main thread (TF-044): a sync Tauri command runs on the UI thread, so one
// slow read (a 338 MB Codex log) queued every other status request behind it.
#[tauri::command(async)]
pub fn session_transcript_head_read(
    provider: String,
    session_id: String,
) -> Result<Option<String>, String> {
    match session_transcript_path(&provider, &session_id)? {
        Some(path) => Ok(Some(read_opening_record(
            &path,
            &provider,
            TRANSCRIPT_OPENING_SCAN_BYTES,
        )?)),
        None => Ok(None),
    }
}

/// A plain shell has no declared task, so the honest answer is what it is actually
/// running. The daemon already owns each pane's PTY and pid, so this needs no
/// cooperation from anything. `root` is injectable so the parse is testable.
pub fn foreground_command_from_proc(root: &std::path::Path, pid: u32) -> Option<String> {
    let stat = std::fs::read_to_string(root.join(pid.to_string()).join("stat")).ok()?;
    // The comm field is parenthesised and may contain spaces; fields resume after ") ".
    let rest = stat.rsplit_once(") ")?.1;
    // After ") " the fields are state, ppid, pgrp, session, tty_nr, tpgid.
    let tpgid: i32 = rest.split_whitespace().nth(5)?.parse().ok()?;
    if tpgid <= 0 || tpgid as u32 == pid {
        return None;
    }
    let raw = std::fs::read(root.join(tpgid.to_string()).join("cmdline")).ok()?;
    let text = String::from_utf8_lossy(&raw)
        .split('\0')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let trimmed = text.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.chars().take(80).collect())
    }
}

/// The command a pane is running right now, or `None` when it sits at its prompt.
#[tauri::command]
pub fn pane_foreground_command(pid: u32) -> Result<Option<String>, String> {
    Ok(foreground_command_from_proc(
        std::path::Path::new("/proc"),
        pid,
    ))
}

fn root_is_idle_shell_from_proc(root: &std::path::Path, pid: u32) -> bool {
    let raw = match std::fs::read(root.join(pid.to_string()).join("cmdline")) {
        Ok(raw) => raw,
        Err(_) => return false,
    };
    let cmdline = String::from_utf8_lossy(&raw);
    let executable = cmdline
        .split('\0')
        .find(|part| !part.is_empty())
        .unwrap_or_default()
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .trim_start_matches('-');
    matches!(executable, "bash" | "dash" | "fish" | "sh" | "zsh")
        && foreground_command_from_proc(root, pid).is_none()
}

/// Fail-closed proof used before replacing a stalled recovery pane. `None` from
/// `pane_foreground_command` is not sufficient because a root-level vim/ssh/TUI
/// also has no distinct foreground process group.
#[tauri::command]
pub fn pane_root_is_idle_shell(pid: u32) -> Result<bool, String> {
    Ok(root_is_idle_shell_from_proc(
        std::path::Path::new("/proc"),
        pid,
    ))
}

#[cfg(test)]
mod tc060_tests {
    use super::*;

    /// Times the transcript readers on a real session:
    /// `TF_SESSION=<uuid> cargo test --lib live_transcript_read_time -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_transcript_read_time() {
        let session = std::env::var("TF_SESSION").expect("TF_SESSION");
        for (name, read) in [
            ("tail", session_transcript_read as fn(String, String) -> Result<Option<String>, String>),
            ("context", session_transcript_context_read),
            ("head", session_transcript_head_read),
        ] {
            let started = std::time::Instant::now();
            let out = read("codex".into(), session.clone());
            println!(
                "{name}: {:?} bytes in {:?}",
                out.map(|text| text.map(|text| text.len())),
                started.elapsed()
            );
        }
    }

    /// Live probe of the exact commands the status poll calls (TF-044):
    /// `TF_PANE=terminal-<tab>-<pane> cargo test --lib live_pane_badge_path -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_pane_badge_path() {
        let pane = std::env::var("TF_PANE").expect("TF_PANE");
        println!("root={:?}", daemon_pane_root(&pane));
        println!("provider={:?}", pane_agent_provider(pane.clone()));
        println!(
            "lifecycle={:?}",
            pane_agent_lifecycle(pane).map(|report| (report.state, report.updated_at_ms))
        );
    }

    #[test]
    fn transcript_path_cache_reuses_positive_hits_and_rechecks_removed_files() {
        let root = std::env::temp_dir().join("tf-tc060-path-cache");
        std::fs::create_dir_all(&root).unwrap();
        let record = root.join("session.jsonl");
        std::fs::write(&record, "{}\n").unwrap();
        let cache = TranscriptPathCache::default();
        let key = (root.clone(), "codex".to_string(), "session-id".to_string());

        let first = cached_transcript_path(&cache, key.clone(), || Ok(Some(record.clone()))).unwrap();
        assert_eq!(first.as_deref(), Some(record.as_path()));

        let cached = cached_transcript_path(&cache, key.clone(), || {
            panic!("positive cache hit must not rescan the session tree")
        })
        .unwrap();
        assert_eq!(cached.as_deref(), Some(record.as_path()));

        std::fs::remove_file(&record).unwrap();
        let refreshed = cached_transcript_path(&cache, key, || Ok(None)).unwrap();
        assert!(refreshed.is_none());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn transcript_path_cache_reuses_negative_hits_for_the_session_id() {
        let cache = TranscriptPathCache::default();
        let key = (
            std::path::PathBuf::from("/nonexistent-home"),
            "codex".to_string(),
            "session-id".to_string(),
        );

        assert!(
            cached_transcript_path(&cache, key.clone(), || Ok(None))
                .unwrap()
                .is_none()
        );
        assert!(cached_transcript_path(&cache, key.clone(), || {
            panic!("fresh negative cache hit must not rescan the session tree")
        })
        .unwrap()
        .is_none());

        assert!(cached_transcript_path(
            &cache,
            key,
            || panic!("a miss for the same immutable session id must stay cached"),
        )
        .unwrap()
        .is_none());
    }

    #[test]
    fn rejects_hostile_session_ids() {
        let home = std::path::Path::new("/nonexistent-home");
        assert!(session_transcript_path_in(home, "claude", "../../etc/passwd").is_err());
        assert!(session_transcript_path_in(home, "claude", "").is_err());
        assert!(
            session_transcript_path_in(home, "nope", "abcdef12-1111-2222-3333-444444444444")
                .is_err()
        );
    }

    #[test]
    fn finds_a_session_record_by_id() {
        let home = std::env::temp_dir().join("tf-tc060-home");
        std::fs::remove_dir_all(&home).ok();
        let claude = home.join(".claude").join("projects").join("-some-project");
        std::fs::create_dir_all(&claude).unwrap();
        let id = "abcdef12-1111-2222-3333-444444444444";
        std::fs::write(claude.join(format!("{id}.jsonl")), "{}\n").unwrap();
        let found = session_transcript_path_in(&home, "claude", id).unwrap();
        assert!(found.is_some(), "claude record should be found");

        let codex = home.join(".codex").join("sessions").join("2026").join("07");
        std::fs::create_dir_all(&codex).unwrap();
        std::fs::write(
            codex.join(format!("rollout-2026-07-22T10-00-00-{id}.jsonl")),
            "{}\n",
        )
        .unwrap();
        assert!(session_transcript_path_in(&home, "codex", id)
            .unwrap()
            .is_some());
        std::fs::remove_dir_all(&home).ok();
    }

    #[test]
    fn reads_the_opening_lines_of_a_large_file() {
        // The operator's first request lives at the START; the tail can never carry it.
        let dir = std::env::temp_dir().join("tf-tc060-head");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("big.jsonl");
        let mut body = String::from("{\"first\":\"the opening ask\"}\n");
        body.push_str(&"y".repeat(TRANSCRIPT_HEAD_BYTES * 2));
        std::fs::write(&file, body).unwrap();
        let head = read_head(&file, TRANSCRIPT_HEAD_BYTES).unwrap();
        assert!(head.starts_with("{\"first\":\"the opening ask\"}"));
        assert!(head.len() <= TRANSCRIPT_HEAD_BYTES);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn finds_the_first_codex_user_message_after_oversized_startup_context() {
        let dir = std::env::temp_dir().join("tf-tc060-large-codex-opening");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("rollout.jsonl");
        let oversized = serde_json::json!({
            "type": "response_item",
            "payload": {
                "type": "message",
                "role": "developer",
                "content": [{"type": "input_text", "text": "x".repeat(TRANSCRIPT_HEAD_BYTES * 2)}]
            }
        });
        let opening = r#"{"type":"event_msg","payload":{"type":"user_message","message":"Continue the Bina paid-reservation work with refunds"}}"#;
        std::fs::write(&file, format!("{oversized}\n{opening}\n")).unwrap();

        let head = read_opening_record(&file, "codex", TRANSCRIPT_OPENING_SCAN_BYTES).unwrap();

        assert_eq!(head, opening);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn keeps_scanning_after_a_codex_user_role_instruction_wrapper() {
        let dir = std::env::temp_dir().join("tf-tc060-codex-wrapper");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("rollout.jsonl");
        let wrapper = r##"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions for the project"}]}}"##;
        let opening = r#"{"type":"event_msg","payload":{"type":"user_message","message":"Continue the Bina paid-reservation work with refunds"}}"#;
        std::fs::write(&file, format!("{wrapper}\n{opening}\n")).unwrap();

        let head = read_opening_record(&file, "codex", TRANSCRIPT_OPENING_SCAN_BYTES).unwrap();

        assert!(head.contains(wrapper));
        assert!(head.contains(opening));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn tails_only_the_last_bytes_of_a_large_file() {
        let dir = std::env::temp_dir().join("tf-tc060-tail");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("big.jsonl");
        std::fs::write(&file, "x".repeat(TRANSCRIPT_TAIL_BYTES + 5000)).unwrap();
        let tail = read_tail(&file, TRANSCRIPT_TAIL_BYTES).unwrap();
        assert_eq!(tail.len(), TRANSCRIPT_TAIL_BYTES);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn recovers_relevant_user_records_from_the_transcript_middle() {
        let dir = std::env::temp_dir().join("tf-tc060-context");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("big.jsonl");
        let concrete =
            r#"{"type":"user","message":{"content":"redesign the arcade game and its controls"}}"#;
        let body = [
            r#"{"type":"user","message":{"content":"lets continue from where we left off"}}"#,
            &"x".repeat(TRANSCRIPT_TAIL_BYTES),
            concrete,
            &"y".repeat(TRANSCRIPT_TAIL_BYTES),
            r#"{"type":"user","message":{"content":"lets start on the first task"}}"#,
        ]
        .join("\n");
        std::fs::write(&file, body).unwrap();

        let context = read_relevant_transcript_records(&file, TRANSCRIPT_CONTEXT_BYTES).unwrap();

        assert!(context.contains(concrete));
        assert!(context.len() <= TRANSCRIPT_CONTEXT_BYTES);
        std::fs::remove_dir_all(&dir).ok();
    }

    fn write_fake_proc(root: &std::path::Path, pid: u32, tpgid: i32, cmdline: &str) {
        let dir = root.join(pid.to_string());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("stat"),
            format!("{pid} (bash) S 1 2 3 4 {tpgid} 0 0 0 0"),
        )
        .unwrap();
        std::fs::write(dir.join("cmdline"), cmdline.replace(' ', "\0")).unwrap();
    }

    #[test]
    fn reports_the_foreground_command() {
        let root = std::env::temp_dir().join("tf-tc060-proc");
        std::fs::remove_dir_all(&root).ok();
        write_fake_proc(&root, 100, 200, "bash");
        write_fake_proc(&root, 200, 200, "npm run build");
        assert_eq!(
            foreground_command_from_proc(&root, 100).as_deref(),
            Some("npm run build")
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn reports_none_when_the_shell_itself_is_in_front() {
        let root = std::env::temp_dir().join("tf-tc060-proc2");
        std::fs::remove_dir_all(&root).ok();
        write_fake_proc(&root, 100, 100, "bash");
        assert_eq!(foreground_command_from_proc(&root, 100), None);
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn idle_shell_proof_rejects_root_level_non_shell_commands() {
        let root = std::env::temp_dir().join("tf-idle-shell-proof");
        std::fs::remove_dir_all(&root).ok();
        write_fake_proc(&root, 100, 100, "bash");
        write_fake_proc(&root, 200, 200, "ssh example.test");
        assert!(root_is_idle_shell_from_proc(&root, 100));
        assert!(!root_is_idle_shell_from_proc(&root, 200));
        assert!(!root_is_idle_shell_from_proc(&root, 300));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn a_missing_process_is_not_an_error() {
        let root = std::env::temp_dir().join("tf-tc060-missing");
        assert_eq!(foreground_command_from_proc(&root, 999_999), None);
    }

    #[test]
    fn git_status_facts_fail_closed_for_unavailable_repositories() {
        let missing = PathBuf::from("/definitely-not-a-termfleet-git-repository");
        assert_eq!(git_status_facts(&missing), (None, None));
    }

    #[test]
    fn git_status_facts_distinguish_clean_dirty_and_conflicted_work() {
        assert_eq!(parse_git_status_facts(""), (false, false));
        assert_eq!(parse_git_status_facts(" M src/main.ts\n"), (true, false));
        assert_eq!(parse_git_status_facts("UU src/main.ts\n"), (true, true));
    }

    #[test]
    fn geometry_log_tail_keeps_newest_records_on_whole_lines() {
        // Under the keep size nothing is dropped.
        assert_eq!(keep_log_tail(b"a\nb\n", 100), b"a\nb\n");
        // Over it, the oldest bytes go and what remains starts on a whole line, so the
        // log never begins with a torn record.
        let data = b"first\nsecond\nthird\n";
        assert_eq!(keep_log_tail(data, 12), b"third\n");
        // No newline inside the window: keep what we have rather than nothing.
        assert_eq!(keep_log_tail(b"no-newlines-here", 4), b"no-newlines-here");
    }

    #[test]
    fn geometry_log_expires_at_two_days_but_not_for_future_timestamps() {
        let now = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000);
        let two_days = GEOMETRY_LOG_RETENTION;
        assert!(log_is_expired(now - two_days, now));
        assert!(!log_is_expired(now - (two_days - std::time::Duration::from_secs(1)), now));
        assert!(!log_is_expired(now + std::time::Duration::from_secs(1), now));
    }
}

#[cfg(test)]
mod project_folder_scan_tests {
    use super::*;

    #[test]
    fn finds_repositories_once_and_skips_archives_and_insides() {
        let root = std::env::temp_dir().join(format!("tf-project-scan-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for dir in ["a/app/.git", "a/app/libs/inner/.git", "b/deep/tool/.git", "Archive/old/.git", "c/node_modules/pkg/.git", "plain/notes"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        let mut found = Vec::new();
        walk_project_folders(&root, 0, &mut found);
        found.sort();
        let rel: Vec<String> = found.iter().map(|path| path.trim_start_matches(&*root.to_string_lossy()).to_string()).collect();
        assert_eq!(rel, vec!["/a/app".to_string(), "/b/deep/tool".to_string()]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn shared_parent_of_map_projects_is_the_scan_root() {
        let hints = vec![
            "/media/user/data/my-projects/ai-development/devops/termfleet".to_string(),
            "/media/user/data/my-projects/productivity/flow-state/android".to_string(),
        ];
        assert_eq!(shared_project_parent(&hints), Some(PathBuf::from("/media/user/data/my-projects")));
        assert_eq!(shared_project_parent(&["/a/b".to_string(), "/c/d".to_string()]), None, "never scans the whole disk");
        assert_eq!(shared_project_parent(&[]), None);
    }
}

#[tauri::command]
pub fn daemon_exclusive_owner_launch(request:crate::pty::ExclusiveOwnerLaunchRequest)->Result<serde_json::Value,String>{
    match crate::daemon::send_existing_managed_request(DaemonRequest::ExclusiveOwnerLaunch(request))? {
        DaemonResponse::ExclusiveOwnerLaunch{receipt}=>Ok(receipt),DaemonResponse::Error{message}=>Err(message),_=>Err("exclusive_launch_response_invalid".into())
    }
}

fn child_launch_capability(owner_version:Option<u32>,updated_at:u128)->String{
    if owner_version==Some(1){format!("{{\"version\":2,\"updatedAt\":{updated_at},\"ownerExclusiveLaunchVersion\":1}}")}
    else{format!("{{\"version\":2,\"updatedAt\":{updated_at}}}")}
}
#[cfg(test)]mod exclusive_listener_tests{
 #[test]fn exclusive_listener_capability_is_explicit_and_old_ui_removes_it(){
  let fresh:serde_json::Value=serde_json::from_str(&super::child_launch_capability(Some(1),100)).unwrap();assert_eq!(fresh["ownerExclusiveLaunchVersion"],1);
  let dir=std::env::temp_dir().join(format!("tf-owner-cap-{}",uuid::Uuid::new_v4()));std::fs::create_dir(&dir).unwrap();let file=dir.join(".project-launch");std::fs::write(&file,super::child_launch_capability(Some(1),100)).unwrap();
  std::fs::write(&file,super::child_launch_capability(None,101)).unwrap();let old:serde_json::Value=serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();assert!(old.get("ownerExclusiveLaunchVersion").is_none());
  let unknown:serde_json::Value=serde_json::from_str(&super::child_launch_capability(Some(2),102)).unwrap();assert!(unknown.get("ownerExclusiveLaunchVersion").is_none());std::fs::remove_dir_all(dir).unwrap();
 }
}

fn publish_child_launch_heartbeat(dir:&std::path::Path,owner_version:Option<u32>,at:u128)->Result<(),String>{publish_child_heartbeat_files(dir,Some(owner_version),at)}
fn publish_child_heartbeat_files(dir:&std::path::Path,project:Option<Option<u32>>,at:u128)->Result<(),String>{
 use std::os::unix::fs::{DirBuilderExt,MetadataExt};
 if !dir.exists(){std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(|e|e.to_string())?;}
 let metadata=std::fs::symlink_metadata(dir).map_err(|e|e.to_string())?;
 if !metadata.is_dir()||metadata.uid()!=unsafe{libc::geteuid()}||metadata.mode()&0o022!=0||std::fs::canonicalize(dir).ok().as_deref()!=Some(dir){return Err("child_listener_directory_untrusted".into());}
 // Every poll replaces capability state: an older UI cannot retain a newer
 // listener's still-fresh authority advertisement.
 let capability=match project{Some(owner_version)=>child_launch_capability(owner_version,at),None=>format!("{{\"version\":0,\"updatedAt\":{at}}}")};
 let files=vec![(".listener",at.to_string()),(".project-launch",capability)];
 for(name,bytes)in files{write_child_file(dir,name,&bytes)?;}
 Ok(())
}
/// One hardened write into the child-requests folder (0600, no symlinks, one link, atomic rename).
pub(crate) fn write_child_file(dir:&std::path::Path,name:&str,bytes:&str)->Result<(),String>{
 use std::os::unix::fs::{MetadataExt,OpenOptionsExt};use std::io::Write;
 let target=dir.join(name);match std::fs::symlink_metadata(&target){Ok(meta)=>if !meta.is_file()||meta.uid()!=unsafe{libc::geteuid()}||meta.nlink()!=1{return Err("child_listener_target_untrusted".into());},Err(e)if e.kind()==std::io::ErrorKind::NotFound=>{},Err(e)=>return Err(e.to_string())}
 // The trust boundary is the private folder (checked by the caller: ours, not group/other-writable). An existing file of ours with one link is replaced by the atomic rename below whatever mode an older build left on it (a 0664 file from a umask-002 build once made every poll fail); symlinks, other owners and hard links are still refused.
 let temp=dir.join(format!(".{name}-{}.tmp",uuid::Uuid::new_v4()));
 let result=(||{let mut file=std::fs::OpenOptions::new().create_new(true).write(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(&temp).map_err(|e|e.to_string())?;file.write_all(bytes.as_bytes()).and_then(|_|file.sync_all()).map_err(|e|e.to_string())?;std::fs::rename(&temp,&target).map_err(|e|e.to_string())?;std::fs::File::open(dir).and_then(|file|file.sync_all()).map_err(|e|e.to_string())})();
 if result.is_err(){let _=std::fs::remove_file(&temp);}result
}
/// The window's own state, written from the moment the window runs (even while the workspace is still loading), so a missing `.listener` can be told apart from a window that is alive but not yet polling.
fn publish_child_window_state(dir:&std::path::Path,state:&str,reason:Option<&str>,at:u128)->Result<(),String>{
 use std::os::unix::fs::{DirBuilderExt,MetadataExt};
 if !matches!(state,"loading"|"polling"|"failed"){return Err("child_window_state_invalid".into());}
 if !dir.exists(){std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(|e|e.to_string())?;}
 let metadata=std::fs::symlink_metadata(dir).map_err(|e|e.to_string())?;
 if !metadata.is_dir()||metadata.uid()!=unsafe{libc::geteuid()}||metadata.mode()&0o022!=0||std::fs::canonicalize(dir).ok().as_deref()!=Some(dir){return Err("child_listener_directory_untrusted".into());}
 let reason=reason.map(|r|serde_json::to_string(&r.chars().take(300).collect::<String>()).unwrap_or_else(|_|"null".into())).unwrap_or_else(||"null".into());
 write_child_file(dir,".window-state",&format!("{{\"state\":\"{state}\",\"updatedAt\":{at},\"reason\":{reason}}}"))
}
/// Checked write for files the app process itself publishes into the request folder.
pub(crate) fn write_child_file_checked(dir:&std::path::Path,name:&str,bytes:&str)->Result<(),String>{
 use std::os::unix::fs::{DirBuilderExt,MetadataExt};
 if !dir.exists(){std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(|e|e.to_string())?;}
 let metadata=std::fs::symlink_metadata(dir).map_err(|e|e.to_string())?;
 if !metadata.is_dir()||metadata.uid()!=unsafe{libc::geteuid()}||metadata.mode()&0o022!=0||std::fs::canonicalize(dir).ok().as_deref()!=Some(dir){return Err("child_listener_directory_untrusted".into());}
 write_child_file(dir,name,bytes)
}
/// Started helper sessions the window has not attached a card to yet (S2.41).
#[tauri::command(async)]
pub fn child_intake_list()->Result<Vec<String>,String>{Ok(crate::child_intake::pending_for_window(&child_requests_dir()))}
/// The window reports `attached` or `refused` for a started record.
#[tauri::command(async)]
pub fn child_intake_mark(request_id:String,state:String,reason:Option<String>)->Result<(),String>{
 crate::child_intake::mark(&child_requests_dir(),&request_id,&state,reason.as_deref(),crate::child_intake::now_ms())
}
#[tauri::command(async)]
pub fn child_requests_window_state(state:String,reason:Option<String>)->Result<(),String>{
 let at=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d|d.as_millis()).unwrap_or(0);
 publish_child_window_state(&child_requests_dir(),&state,reason.as_deref(),at)
}
#[cfg(test)]mod exclusive_heartbeat_tests{
 use std::os::unix::fs::{PermissionsExt,MetadataExt};
 #[test]fn legacy_group_writable_listener_files_are_replaced_with_private_ones_but_symlinks_are_refused(){
  use std::os::unix::fs::symlink;
  let dir=std::env::temp_dir().join(format!("tf-legacy-mode-{}",uuid::Uuid::new_v4()));
  super::publish_child_heartbeat_files(&dir,None,1).unwrap();
  for name in [".listener",".project-launch"]{std::fs::set_permissions(dir.join(name),std::fs::Permissions::from_mode(0o664)).unwrap();}
  super::publish_child_heartbeat_files(&dir,None,2).expect("a legacy 0664 file of ours must be replaced, not rejected");
  for name in [".listener",".project-launch"]{assert_eq!(std::fs::metadata(dir.join(name)).unwrap().mode()&0o777,0o600);}
  assert_eq!(std::fs::read_to_string(dir.join(".listener")).unwrap(),"2");
  std::fs::remove_file(dir.join(".listener")).unwrap();symlink("/etc/hostname",dir.join(".listener")).unwrap();
  assert!(super::publish_child_heartbeat_files(&dir,None,3).is_err(),"a symlink target stays refused");
  std::fs::remove_dir_all(dir).unwrap();
 }
 #[test]fn window_state_carries_the_poll_error_reason(){
  let dir=std::env::temp_dir().join(format!("tf-window-reason-{}",uuid::Uuid::new_v4()));
  super::publish_child_window_state(&dir,"failed",Some("child_listener_target_untrusted \"x\""),9).unwrap();
  let text=std::fs::read_to_string(dir.join(".window-state")).unwrap();
  assert!(text.contains("\"state\":\"failed\"")&&text.contains("child_listener_target_untrusted"));
  assert!(serde_json::from_str::<serde_json::Value>(&text).is_ok(),"state file must stay valid JSON");
  std::fs::remove_dir_all(dir).unwrap();
 }
 #[test]fn window_state_is_written_while_loading_and_rejects_unknown_states(){
  let dir=std::env::temp_dir().join(format!("tf-window-state-{}",uuid::Uuid::new_v4()));
  super::publish_child_window_state(&dir,"loading",None,7).unwrap();
  let text=std::fs::read_to_string(dir.join(".window-state")).unwrap();
  assert!(text.contains("\"state\":\"loading\"")&&text.contains("\"updatedAt\":7"));
  assert_eq!(std::fs::metadata(dir.join(".window-state")).unwrap().mode()&0o777,0o600);
  assert!(super::publish_child_window_state(&dir,"anything",None,8).is_err());
  assert!(!dir.join(".listener").exists(),"window state must not pretend the poller is listening");
  std::fs::remove_dir_all(dir).unwrap();
 }
 #[test]fn exclusive_legacy_poll_clears_previous_project_capability(){
  let dir=std::env::temp_dir().join(format!("tf-legacy-heartbeat-{}",uuid::Uuid::new_v4()));
  super::publish_child_launch_heartbeat(&dir,Some(1),100).unwrap();
  super::publish_child_heartbeat_files(&dir,None,101).unwrap();
  let raw:serde_json::Value=serde_json::from_slice(&std::fs::read(dir.join(".project-launch")).unwrap()).unwrap();
  assert!(raw.get("ownerExclusiveLaunchVersion").is_none(),"legacy poll retained exclusive launch capability");
  assert_ne!(raw.get("version"),Some(&serde_json::json!(2)),"legacy poll must not advertise project-v2 support");
  std::fs::remove_dir_all(dir).unwrap();
 }
 #[test]fn exclusive_heartbeat_is_private_under_group_writable_umask_and_rejects_foreign_paths(){
  const CHILD:&str="TF_PRIVATE_HEARTBEAT_UMASK_CHILD";
  if std::env::var_os(CHILD).is_none(){
   let status=std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact","commands::exclusive_heartbeat_tests::exclusive_heartbeat_is_private_under_group_writable_umask_and_rejects_foreign_paths","--nocapture"]).env(CHILD,"1").status().unwrap();
   assert!(status.success(),"isolated umask fixture failed");return;
  }
  let root=std::env::temp_dir().join(format!("tf-heartbeat-{}",uuid::Uuid::new_v4()));std::fs::create_dir(&root).unwrap();
  let dir=root.join("requests");let old=unsafe{libc::umask(0o002)};let result=super::publish_child_launch_heartbeat(&dir,Some(1),100);unsafe{libc::umask(old)};result.unwrap();
  for file in [".listener",".project-launch"]{assert_eq!(std::fs::metadata(dir.join(file)).unwrap().mode()&0o777,0o600);}
  std::fs::set_permissions(&dir,std::fs::Permissions::from_mode(0o775)).unwrap();assert!(super::publish_child_launch_heartbeat(&dir,Some(1),101).is_err());std::fs::set_permissions(&dir,std::fs::Permissions::from_mode(0o700)).unwrap();
  let target=dir.join(".project-launch");std::fs::remove_file(&target).unwrap();std::os::unix::fs::symlink(root.join("absent"),&target).unwrap();assert!(super::publish_child_launch_heartbeat(&dir,Some(1),102).is_err());assert!(!root.join("absent").exists());
  std::fs::remove_file(&target).unwrap();super::publish_child_launch_heartbeat(&dir,Some(1),103).unwrap();super::publish_child_launch_heartbeat(&dir,None,104).unwrap();let raw:serde_json::Value=serde_json::from_slice(&std::fs::read(target).unwrap()).unwrap();assert!(raw.get("ownerExclusiveLaunchVersion").is_none());std::fs::remove_dir_all(root).unwrap();
 }
}

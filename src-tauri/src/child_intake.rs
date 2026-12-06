//! S2.41: the app process (not the window) takes simple helper-start requests,
//! starts the daemon session exactly once and records it in an intake record.
//! The window only attaches the card later, so a closed, loading or stuck window
//! no longer stops an agent from starting another instance.
//!
//! Scope of this first version: version-1 requests with an absolute `cwd` and no
//! handover (`replace`, `handoff`), project launch (`projectId`) or `near`. Those
//! shapes need workspace state and stay with the window; `backend_handles` is the
//! one place that decides who takes a request.
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};

const MAX_BYTES: u64 = 64 * 1024;
const MAX_TASK_CHARS: usize = 4000;
const MAX_AGE_MS: u128 = 5 * 60_000;
const MAX_STARTS_PER_MINUTE: usize = 6;
const MAX_PER_TICK: usize = 16;
const TICK_MS: u64 = 1_500;
/// A started record whose session has vanished and that nobody attached becomes abandoned after this.
const ABANDON_AFTER_MS: u128 = 120_000;
const KEEP_RECORDS_MS: u128 = 24 * 3_600_000;
/// Same start size as the window path (card 1180x720).
const START_COLS: u16 = 139;
const START_ROWS: u16 = 27;

static ENABLED: AtomicBool = AtomicBool::new(false);
/// Record transitions are read-modify-write: serialise them across the tick thread and window commands.
static RECORDS: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq)]
pub struct SimpleRequest {
    pub request_id: String,
    pub parent_pane_id: Option<String>,
    pub provider: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub task: String,
    pub cwd: String,
    /// The conversation a closed card's finished helper continues in its new card (send door, 26 Nov): Codex or Claude only.
    pub resume: Option<String>,
    pub raw: Value,
}

fn valid_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn is_uuid(text: &str) -> bool {
    let b = text.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                *c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

/// `terminal-<tabUuid>-<paneUuid>`.
fn is_runtime_pane_id(id: &str) -> bool {
    id.len() == 82 && id.starts_with("terminal-") && is_uuid(&id[9..45]) && &id[45..46] == "-" && is_uuid(&id[46..])
}

fn present(record: &serde_json::Map<String, Value>, key: &str) -> bool {
    record.get(key).is_some_and(|v| !v.is_null())
}

/// `Some` only for a request the backend may start on its own. Everything else (invalid,
/// expired, project launch, handover, near) returns `None` and stays with the window.
pub fn classify(raw: &str, now_ms: u128) -> Option<SimpleRequest> {
    let value: Value = serde_json::from_str(raw).ok()?;
    let record = value.as_object()?;
    if record.get("version")?.as_u64()? != 1 {
        return None;
    }
    let request_id = record.get("requestId")?.as_str()?;
    if !valid_id(request_id) {
        return None;
    }
    let provider = record.get("provider")?.as_str()?;
    if !matches!(provider, "claude" | "codex" | "opencode" | "agy" | "shell") {
        return None;
    }
    let task = record.get("task")?.as_str()?.trim();
    if task.is_empty() || task.chars().count() > MAX_TASK_CHARS {
        return None;
    }
    let cwd = record.get("cwd")?.as_str()?;
    if !cwd.starts_with('/') || cwd.contains('\0') {
        return None;
    }
    if ["handoff", "kind", "projectId", "near"].iter().any(|key| present(record, key))
        || record.get("replace").is_some_and(|v| !v.is_null() && v != &Value::Bool(false))
    {
        return None;
    }
    let parent_pane_id = match record.get("parentPaneId") {
        None | Some(Value::Null) => None,
        Some(Value::String(id)) if is_runtime_pane_id(id.trim()) => Some(id.trim().to_string()),
        _ => return None,
    };
    let model = match record.get("model") {
        None | Some(Value::Null) => None,
        Some(Value::String(m)) if crate::pty::valid_model_for_provider(provider, m) => {
            Some(m.clone())
        }
        _ => return None,
    };
    let effort = match record.get("effort") {
        None | Some(Value::Null) => None,
        Some(Value::String(e)) if crate::pty::valid_effort_for_provider(provider, e) => {
            Some(e.clone())
        }
        _ => return None,
    };
    let resume = match record.get("resume") {
        None | Some(Value::Null) => None,
        Some(Value::String(id)) if matches!(provider, "codex" | "claude") && is_uuid(id) => Some(id.clone()),
        _ => return None,
    };
    let created_at = record.get("createdAt")?.as_f64()?;
    if !created_at.is_finite() || (now_ms as f64) - created_at > MAX_AGE_MS as f64 {
        return None;
    }
    Some(SimpleRequest {
        request_id: request_id.to_string(),
        parent_pane_id,
        provider: provider.to_string(),
        model,
        effort,
        task: task.to_string(),
        cwd: cwd.to_string(),
        resume,
        raw: value.clone(),
    })
}

/// Who takes this request? The window's `child_requests_take` asks this and leaves backend requests alone.
pub fn backend_handles(raw: &str, now_ms: u128) -> bool {
    ENABLED.load(Ordering::Relaxed) && classify(raw, now_ms).is_some()
}

/// Mirror of `childStartupCommand` in src/lib/childTerminals.ts, for the shell provider only
/// (agent providers start through the managed launch, not a command string).
pub fn shell_startup_command(task: &str) -> String {
    format!("{task}; exec \"${{SHELL:-bash}}\" -l")
}

/// What the backend needs from the daemon. The real one talks to the daemon; tests use a fake.
pub trait Starter {
    fn provider_available(&self, provider: &str) -> Result<(), String>;
    /// Idempotent by session id.
    fn start(&self, session_id: &str, request: &SimpleRequest) -> Result<(), String>;
    /// Ids of sessions that are still running (a session that exited is not listed).
    fn live_sessions(&self) -> Result<Vec<String>, String>;
    /// Live sessions with their exact daemon `runtime_run_id` (S2.76 launch identity).
    fn live_session_runs(&self) -> Result<Vec<(String, Option<String>)>, String> {
        Ok(self.live_sessions()?.into_iter().map(|id| (id, None)).collect())
    }
}

fn record_path(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.intake.json"))
}

fn read_record(path: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

fn write_record(dir: &Path, id: &str, record: &Value) -> Result<(), String> {
    crate::commands::write_child_file(dir, &format!("{id}.intake.json"), &record.to_string())
}

fn write_result(dir: &Path, id: &str, now_ms: u128, result: Value) -> Result<(), String> {
    let mut body = json!({"requestId": id, "completedAt": now_ms as u64});
    if let (Some(out), Some(extra)) = (body.as_object_mut(), result.as_object()) {
        for (k, v) in extra {
            out.insert(k.clone(), v.clone());
        }
    }
    crate::commands::write_child_file(dir, &format!("{id}.result.json"), &body.to_string())
}

fn all_records(dir: &Path) -> Vec<(String, Value)> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut rows: Vec<(String, Value)> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            let id = name.strip_suffix(".intake.json")?.to_string();
            if !valid_id(&id) {
                return None;
            }
            read_record(&e.path()).map(|r| (id, r))
        })
        .collect();
    rows.sort_by(|a, b| a.0.cmp(&b.0));
    rows
}

fn state_of(record: &Value) -> &str {
    record.get("state").and_then(Value::as_str).unwrap_or("")
}

fn updated_at(record: &Value) -> u128 {
    record.get("updatedAt").and_then(Value::as_u64).unwrap_or(0) as u128
}

fn change(record: &Value, state: &str, now_ms: u128, extra: Value) -> Value {
    let mut next = record.clone();
    if let Some(map) = next.as_object_mut() {
        map.insert("state".into(), json!(state));
        map.insert("updatedAt".into(), json!(now_ms as u64));
        if let Some(more) = extra.as_object() {
            for (k, v) in more {
                map.insert(k.clone(), v.clone());
            }
        }
    }
    next
}

/// Return the helper's exact provider session id when known at launch time
/// (`providerSessionId` or `resume`). For a brand-new helper whose provider
/// session id does not exist yet, returns `None` so we NEVER create an orphan
/// board claim bound to a synthetic pane/request id that the helper's own
/// process cannot write under or release (opus builder report, 29 Nov 15:08).
fn resolve_helper_board_session(request: &SimpleRequest) -> Option<String> {
    if let Some(explicit) = request
        .raw
        .get("providerSessionId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 200)
    {
        return Some(explicit.to_owned());
    }
    if let Some(resumed) = request.resume.as_deref().filter(|s| !s.trim().is_empty()) {
        return Some(resumed.to_owned());
    }
    None
}

fn started_result(record: &Value, pane: &str) -> Value {
    let mut out = json!({
        "ok": true, "parentPaneId": record["parentPaneId"], "childTabId": record["childTabId"],
        "childPaneId": pane, "replacedTabId": Value::Null, "provider": record["provider"], "attached": false,
    });
    if let Some(map) = out.as_object_mut() {
        if let Some(run_id) = record.get("runtimeRunId").filter(|v| !v.is_null()) {
            map.insert("runtimeRunId".into(), run_id.clone());
        }
        if let Some(req_id) = record.get("requestId") {
            map.insert("helperBoardRequest".into(), req_id.clone());
        }
        if let Some(session) = record.get("helperBoardSession") {
            map.insert("helperBoardSession".into(), session.clone());
        }
        if let Some(model) = record.get("model").filter(|v| !v.is_null()) {
            map.insert("model".into(), model.clone());
        }
        if let Some(effort) = record.get("effort").filter(|v| !v.is_null()) {
            map.insert("effort".into(), effort.clone());
        }
        if let Some(status) = record.get("helperBoardClaimStatus") {
            map.insert("helperBoardClaimStatus".into(), status.clone());
        }
    }
    out
}

fn start_request(dir: &Path, request: &SimpleRequest, now_ms: u128, starter: &dyn Starter) {
    let id = &request.request_id;
    if record_path(dir, id).exists() {
        return; // already taken once; never mint twice
    }
    let recent = all_records(dir)
        .iter()
        .filter(|(_, r)| r.get("startedAt").and_then(Value::as_u64).is_some_and(|t| now_ms.saturating_sub(t as u128) < 60_000))
        .count();
    if recent >= MAX_STARTS_PER_MINUTE {
        let _ = write_result(dir, id, now_ms, json!({"ok": false, "reason": "rate-limited"}));
        return;
    }
    if let Err(detail) = starter.provider_available(&request.provider) {
        let _ = write_result(dir, id, now_ms, json!({"ok": false, "reason": "provider-unavailable", "detail": detail}));
        return;
    }
    let tab_id = uuid::Uuid::new_v4().to_string();
    let pane_id = uuid::Uuid::new_v4().to_string();
    let child_pane_id = format!("terminal-{tab_id}-{pane_id}");
    let mut record = json!({
        "requestId": id, "state": "starting", "request": request.raw, "provider": request.provider,
        "parentPaneId": request.parent_pane_id, "childTabId": tab_id, "childPaneId": child_pane_id,
        "activePaneId": pane_id, "startedAt": now_ms as u64, "updatedAt": now_ms as u64,
    });
    if let Some(map) = record.as_object_mut() {
        if let Some(model) = &request.model {
            map.insert("model".into(), json!(model));
        }
        if let Some(effort) = &request.effort {
            map.insert("effort".into(), json!(effort));
        }
    }
    // Written BEFORE the start, so a crash in between is found and reconciled, never started twice.
    if let Err(error) = write_record(dir, id, &record) {
        let _ = write_result(dir, id, now_ms, json!({"ok": false, "reason": "intake-unwritable", "detail": error}));
        return;
    }
    let outcome = starter.start(&child_pane_id, request).and_then(|_| {
        starter.live_session_runs().and_then(|live| {
            live.into_iter()
                .find(|(s, _)| s == &child_pane_id)
                .map(|(_, run_id)| run_id)
                .ok_or_else(|| "session not listed after start".to_string())
        })
    });
    match outcome {
        Ok(runtime_run_id) => {
            // S2.123 — Only bind a board helper claim at launch when the exact
            // provider session id is already known (resume / providerSessionId).
            // Brand-new helpers do not have a session id yet; deferring avoids
            // orphan claims bound to a request/pane id that lock the folder.
            let helper_board_session = resolve_helper_board_session(request);
            let starter_session = std::env::var("CODEX_THREAD_ID")
                .or_else(|_| std::env::var("CLAUDE_CODE_SESSION_ID"))
                .or_else(|_| std::env::var("MASTER_PLAN_SESSION"))
                .ok();
            let claim_status = match (&helper_board_session, crate::board_helper_lifecycle::default_board_door_path()) {
                (None, _) => "deferred-to-helper",
                (Some(session), Some(door)) => {
                    let claim = crate::board_helper_lifecycle::HelperStartClaim {
                        request: id.to_owned(),
                        owner: format!("termfleet-{} helper", request.provider),
                        task: request.raw.get("taskId").and_then(Value::as_str).map(str::to_owned),
                        session: session.clone(),
                        cwd: PathBuf::from(&request.cwd),
                    };
                    match crate::board_helper_lifecycle::invoke_board_helper_start(
                        &door,
                        &claim,
                        starter_session.as_deref(),
                    ) {
                        Ok(crate::board_helper_lifecycle::BoardLifecycleOutcome::Applied(_)) => "claimed",
                        Ok(crate::board_helper_lifecycle::BoardLifecycleOutcome::SkippedOff) => "skipped-off",
                        Ok(crate::board_helper_lifecycle::BoardLifecycleOutcome::SkippedNoDoor) => "skipped-no-door",
                        Ok(crate::board_helper_lifecycle::BoardLifecycleOutcome::FailedOpen(_)) => "failed-open",
                        Err(_) => "refused",
                    }
                }
                (Some(_), None) => "skipped-no-door",
            };
            let started_record = change(
                &record,
                "started",
                now_ms,
                json!({
                    "runtimeRunId": runtime_run_id,
                    "helperBoardRequest": id,
                    "helperBoardSession": helper_board_session,
                    "helperBoardClaimStatus": claim_status,
                }),
            );
            let _ = write_record(dir, id, &started_record);
            let _ = write_result(dir, id, now_ms, started_result(&started_record, &child_pane_id));
        }
        Err(detail) => {
            let _ = write_record(dir, id, &change(&record, "failed", now_ms, json!({"reason": "start-failed", "detail": detail})));
            let _ = write_result(dir, id, now_ms, json!({"ok": false, "reason": "start-failed", "detail": detail, "childPaneId": child_pane_id}));
        }
    }
}

/// Records left in `starting` by an earlier process: reconcile against the daemon, never start again.
fn reconcile_starting(dir: &Path, now_ms: u128, starter: &dyn Starter) {
    for (id, record) in all_records(dir) {
        if state_of(&record) != "starting" {
            continue;
        }
        let pane = record.get("childPaneId").and_then(Value::as_str).unwrap_or("").to_string();
        let Ok(live) = starter.live_session_runs() else { return };
        let _guard = RECORDS.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, run_id)) = live.into_iter().find(|(s, _)| s == &pane) {
            let started_record = change(&record, "started", now_ms, json!({"runtimeRunId": run_id}));
            let _ = write_record(dir, &id, &started_record);
            let _ = write_result(dir, &id, now_ms, started_result(&started_record, &pane));
        } else {
            let _ = write_record(dir, &id, &change(&record, "failed", now_ms, json!({"reason": "start-unverified"})));
            let _ = write_result(dir, &id, now_ms, json!({
                "ok": false, "reason": "start-unverified", "childPaneId": pane, "reconciliationRequired": true,
                "detail": "the app restarted while this was starting and the session was not found; it was not retried",
            }));
        }
    }
}

/// Started records nobody attached whose session is gone become abandoned; old finished records are pruned.
fn tidy(dir: &Path, now_ms: u128, starter: &dyn Starter) {
    let rows = all_records(dir);
    let waiting: Vec<&(String, Value)> = rows
        .iter()
        .filter(|(_, r)| state_of(r) == "started" && now_ms.saturating_sub(updated_at(r)) > ABANDON_AFTER_MS)
        .collect();
    if !waiting.is_empty() {
        if let Ok(live) = starter.live_sessions() {
            let _guard = RECORDS.lock().unwrap_or_else(|e| e.into_inner());
            for (id, record) in waiting {
                let pane = record.get("childPaneId").and_then(Value::as_str).unwrap_or("");
                // Re-read under the lock: the window may have attached it in the meantime.
                let fresh = read_record(&record_path(dir, id)).unwrap_or_else(|| record.clone());
                if state_of(&fresh) == "started" && !live.iter().any(|s| s == pane) {
                    let _ = write_record(dir, id, &change(&fresh, "abandoned", now_ms, json!({})));
                }
            }
        }
    }
    for (id, record) in &rows {
        if matches!(state_of(record), "attached" | "failed" | "abandoned" | "refused") && now_ms.saturating_sub(updated_at(record)) > KEEP_RECORDS_MS {
            let _ = fs::remove_file(record_path(dir, id));
        }
    }
}

/// One pass: take backend requests, reconcile leftovers, tidy. Returns how many requests were taken.
pub fn tick(dir: &Path, now_ms: u128, starter: &dyn Starter) -> usize {
    reconcile_starting(dir, now_ms, starter);
    let mut paths: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(entries) => entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .and_then(|n| n.strip_suffix(".request.json"))
                    .is_some_and(valid_id)
            })
            .collect(),
        Err(_) => Vec::new(),
    };
    paths.sort();
    let mut taken = 0;
    for path in paths.into_iter().take(MAX_PER_TICK) {
        let Ok(text) = fs::read_to_string(&path) else { continue };
        if text.len() as u64 > MAX_BYTES || classify(&text, now_ms).is_none() {
            continue; // the window's, or invalid: its own path answers
        }
        // Exactly one taker across backend ticks and any window.
        let Some(claimed) = crate::child_request_claim::take(&path, MAX_BYTES) else { continue };
        let Some(request) = classify(&claimed, now_ms) else { continue };
        taken += 1;
        let _guard = RECORDS.lock().unwrap_or_else(|e| e.into_inner());
        start_request(dir, &request, now_ms, starter);
    }
    tidy(dir, now_ms, starter);
    taken
}

/// Records the window should attach: started, not yet attached. Oldest first.
pub fn pending_for_window(dir: &Path) -> Vec<String> {
    all_records(dir)
        .into_iter()
        .filter(|(_, r)| state_of(r) == "started")
        .map(|(_, r)| r.to_string())
        .collect()
}

/// The window reports what it did with a started record. Only `started` can move.
pub fn mark(dir: &Path, request_id: &str, state: &str, reason: Option<&str>, now_ms: u128) -> Result<(), String> {
    if !valid_id(request_id) || !matches!(state, "attached" | "refused") {
        return Err("invalid intake mark".into());
    }
    let _guard = RECORDS.lock().unwrap_or_else(|e| e.into_inner());
    let record = read_record(&record_path(dir, request_id)).ok_or("no such intake record")?;
    if state_of(&record) != "started" {
        return Err(format!("intake record is {}, not started", state_of(&record)));
    }
    write_record(dir, request_id, &change(&record, state, now_ms, json!({"reason": reason})))
}

pub fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

// ---- the real starter, talking to the daemon -------------------------------------------------

struct DaemonStarter;

impl Starter for DaemonStarter {
    fn provider_available(&self, provider: &str) -> Result<(), String> {
        if provider == "shell" {
            return Ok(());
        }
        match crate::commands::agent_provider_statuses().into_iter().find(|s| s.id == provider) {
            Some(status) if status.available => Ok(()),
            Some(status) => Err(status.message),
            None => Err(format!("unknown provider {provider}")),
        }
    }

    fn start(&self, session_id: &str, request: &SimpleRequest) -> Result<(), String> {
        use crate::daemon::{send_daemon_request, send_existing_managed_request, DaemonRequest, DaemonResponse};
        let response = if request.provider == "shell" {
            send_daemon_request(DaemonRequest::EnsureSession {
                id: Some(session_id.to_string()),
                cwd: Some(request.cwd.clone()),
                command: Some(shell_startup_command(&request.task)),
                cols: Some(START_COLS),
                rows: Some(START_ROWS),
            })
        } else {
            let capabilities = crate::daemon::daemon_status().capabilities;
            let launch = match &request.resume {
                Some(conversation) => crate::pty::ManagedAgentLaunch::resuming_with_options(
                    &request.provider,
                    conversation,
                    &request.task,
                    request.model.clone(),
                    request.effort.clone(),
                ),
                None => crate::pty::ManagedAgentLaunch::with_options(
                    &request.provider,
                    &request.task,
                    request.model.clone(),
                    request.effort.clone(),
                ),
            }
            .for_daemon_capabilities(&capabilities);
            send_existing_managed_request(DaemonRequest::EnsureManagedAgentSession {
                id: session_id.to_string(),
                cwd: Some(request.cwd.clone()),
                launch,
                cols: Some(START_COLS),
                rows: Some(START_ROWS),
            })
        }?;
        match response {
            DaemonResponse::EnsureSession { .. } => Ok(()),
            DaemonResponse::Error { message } => Err(message),
            other => Err(format!("unexpected daemon response: {other:?}")),
        }
    }

    fn live_sessions(&self) -> Result<Vec<String>, String> {
        Ok(self.live_session_runs()?.into_iter().map(|(id, _)| id).collect())
    }

    fn live_session_runs(&self) -> Result<Vec<(String, Option<String>)>, String> {
        use crate::daemon::{send_daemon_request, DaemonRequest, DaemonResponse};
        match send_daemon_request(DaemonRequest::ListSessions)? {
            DaemonResponse::ListSessions { sessions } => Ok(sessions
                .into_iter()
                .filter(|s| s.last_exit.is_none())
                .map(|s| (s.id, s.runtime_run_id))
                .collect()),
            other => Err(format!("unexpected daemon response: {other:?}")),
        }
    }
}

/// Start the intake timer in the app process. `TERMFLEET_CHILD_INTAKE=off` leaves everything to the window.
pub fn start() {
    if std::env::var("TERMFLEET_CHILD_INTAKE").is_ok_and(|v| v == "off") {
        return;
    }
    ENABLED.store(true, Ordering::Relaxed);
    let _ = std::thread::Builder::new().name("child-intake".into()).spawn(|| {
        let dir = crate::commands::child_requests_dir();
        loop {
            let now = now_ms();
            // Heartbeat first: it tells the CLI the app process (not only a window) can take requests.
            let beat = json!({"updatedAt": now as u64, "pid": std::process::id()}).to_string();
            match crate::commands::write_child_file_checked(&dir, ".intake-heartbeat", &beat) {
                Ok(()) => {
                    tick(&dir, now, &DaemonStarter);
                }
                Err(error) => eprintln!("[child-intake] heartbeat failed: {error}"),
            }
            std::thread::sleep(std::time::Duration::from_millis(TICK_MS));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    const TAB: &str = "11111111-2222-3333-4444-555555555555";
    const PANE: &str = "66666666-7777-8888-9999-000000000000";

    fn request_json(extra: Value) -> String {
        let mut base = json!({
            "version": 1, "requestId": "req-aaaaaaaa-0001", "provider": "shell", "task": "echo hi",
            "cwd": "/tmp", "createdAt": 1_000_000u64,
        });
        if let (Some(b), Some(e)) = (base.as_object_mut(), extra.as_object()) {
            for (k, v) in e {
                if v.is_null() && k.starts_with('-') {
                    b.remove(&k[1..]);
                } else {
                    b.insert(k.clone(), v.clone());
                }
            }
        }
        base.to_string()
    }

    #[test]
    fn a_closed_cards_finished_helper_continues_its_conversation_only_with_a_valid_id_for_codex_or_claude() {
        let id = "01a218b1-4484-7d33-afef-53fd40f380b0";
        let ok = classify(&request_json(json!({"provider": "codex", "resume": id})), 1_000_100).expect("a valid resume is a backend start");
        assert_eq!(ok.resume.as_deref(), Some(id));
        assert_eq!(classify(&request_json(json!({"provider": "codex"})), 1_000_100).expect("plain start").resume, None);
        assert!(classify(&request_json(json!({"provider": "codex", "resume": "not-an-id"})), 1_000_100).is_none());
        assert!(classify(&request_json(json!({"provider": "shell", "resume": id})), 1_000_100).is_none());
    }

    #[derive(Default)]
    struct Fake {
        started: RefCell<Vec<String>>,
        live: RefCell<Vec<String>>,
        fail_start: bool,
        provider_error: Option<String>,
    }

    impl Starter for Fake {
        fn provider_available(&self, _p: &str) -> Result<(), String> {
            self.provider_error.clone().map_or(Ok(()), Err)
        }
        fn start(&self, id: &str, _r: &SimpleRequest) -> Result<(), String> {
            if self.fail_start {
                return Err("daemon down".into());
            }
            // idempotent by session id, like the daemon
            if !self.live.borrow().iter().any(|s| s == id) {
                self.live.borrow_mut().push(id.to_string());
            }
            self.started.borrow_mut().push(id.to_string());
            Ok(())
        }
        fn live_sessions(&self) -> Result<Vec<String>, String> {
            Ok(self.live.borrow().clone())
        }
        fn live_session_runs(&self) -> Result<Vec<(String, Option<String>)>, String> {
            Ok(self
                .live
                .borrow()
                .iter()
                .map(|id| (id.clone(), Some(format!("run-{id}"))))
                .collect())
        }
    }

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("tf-intake-{}-{name}-{}", std::process::id(), uuid::Uuid::new_v4()));
        fs::create_dir_all(&d).unwrap();
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&d, fs::Permissions::from_mode(0o700)).unwrap();
        fs::canonicalize(&d).unwrap()
    }

    fn drop_request(d: &Path, text: &str) -> String {
        let id = serde_json::from_str::<Value>(text).unwrap()["requestId"].as_str().unwrap().to_string();
        fs::write(d.join(format!("{id}.request.json")), text).unwrap();
        id
    }

    fn result_of(d: &Path, id: &str) -> Value {
        serde_json::from_str(&fs::read_to_string(d.join(format!("{id}.result.json"))).unwrap()).unwrap()
    }

    #[test]
    fn shapes_the_backend_takes_and_shapes_it_leaves_to_the_window() {
        let now = 1_000_500;
        assert!(classify(&request_json(json!({})), now).is_some());
        assert!(classify(&request_json(json!({"provider": "codex", "parentPaneId": format!("terminal-{TAB}-{PANE}")})), now).is_some());
        assert!(classify(&request_json(json!({"provider": "claude", "model": "sonnet"})), now).is_some());
        for left_alone in [
            json!({"version": 2, "projectId": "p1"}),
            json!({"version": 3, "kind": "handoff"}),
            json!({"replace": true}),
            json!({"near": "/tmp"}),
            json!({"-cwd": Value::Null}),
            json!({"cwd": "relative/dir"}),
            json!({"provider": "bash"}),
            json!({"task": "   "}),
            json!({"parentPaneId": "terminal-not-a-pane"}),
            json!({"provider": "codex", "model": "sonnet"}),
            json!({"requestId": "short"}),
            json!({"createdAt": 1u64}), // expired: the window answers "expired"
        ] {
            assert!(classify(&request_json(left_alone.clone()), now).is_none(), "{left_alone}");
        }
        assert!(classify("not json", now).is_none());
    }

    #[test]
    fn a_request_is_started_once_recorded_and_answered_without_any_window() {
        let d = dir("once");
        let fake = Fake::default();
        let id = drop_request(&d, &request_json(json!({})));
        assert_eq!(tick(&d, 1_000_500, &fake), 1);
        assert_eq!(fake.started.borrow().len(), 1);
        let record = read_record(&record_path(&d, &id)).unwrap();
        assert_eq!(state_of(&record), "started");
        let pane = record["childPaneId"].as_str().unwrap();
        assert_eq!(pane, format!("terminal-{}-{}", record["childTabId"].as_str().unwrap(), record["activePaneId"].as_str().unwrap()));
        assert!(is_runtime_pane_id(pane));
        let result = result_of(&d, &id);
        assert_eq!(result["ok"], true);
        assert_eq!(result["childPaneId"], pane);
        // The same request id again (CLI retry, second app) starts nothing more.
        drop_request(&d, &request_json(json!({})));
        tick(&d, 1_000_600, &fake);
        assert_eq!(fake.started.borrow().len(), 1);
        assert_eq!(pending_for_window(&d).len(), 1);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn window_shapes_are_left_untouched_in_the_queue() {
        let d = dir("left");
        let fake = Fake::default();
        let id = drop_request(&d, &request_json(json!({"requestId": "req-bbbbbbbb-0002", "replace": true})));
        assert_eq!(tick(&d, 1_000_500, &fake), 0);
        assert!(d.join(format!("{id}.request.json")).exists());
        assert!(fake.started.borrow().is_empty());
        fs::remove_dir_all(d).unwrap();
    }

    struct Shared(std::sync::Arc<Mutex<Vec<String>>>);
    impl Starter for Shared {
        fn provider_available(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
        fn start(&self, id: &str, _: &SimpleRequest) -> Result<(), String> {
            self.0.lock().unwrap().push(id.into());
            Ok(())
        }
        fn live_sessions(&self) -> Result<Vec<String>, String> {
            Ok(self.0.lock().unwrap().clone())
        }
    }

    #[test]
    fn concurrent_ticks_start_a_request_exactly_once() {
        let d = dir("race");
        drop_request(&d, &request_json(json!({})));
        let shared = std::sync::Arc::new(Mutex::new(Vec::<String>::new()));
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(6));
        let threads: Vec<_> = (0..6)
            .map(|_| {
                let (d, s, b) = (d.clone(), shared.clone(), barrier.clone());
                std::thread::spawn(move || {
                    b.wait();
                    tick(&d, 1_000_500, &Shared(s))
                })
            })
            .collect();
        let taken: usize = threads.into_iter().map(|t| t.join().unwrap()).sum();
        assert_eq!(taken, 1);
        assert_eq!(shared.lock().unwrap().len(), 1);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn crash_between_record_and_start_is_reconciled_not_repeated() {
        let d = dir("crash");
        let fake = Fake::default();
        let record = json!({"requestId": "req-cccccccc-0003", "state": "starting", "provider": "shell",
            "parentPaneId": Value::Null, "childTabId": TAB, "childPaneId": format!("terminal-{TAB}-{PANE}"),
            "startedAt": 1_000_000u64, "updatedAt": 1_000_000u64});
        write_record(&d, "req-cccccccc-0003", &record).unwrap();
        // Session never started: failed as unverified, and nothing is started.
        tick(&d, 1_000_500, &fake);
        assert!(fake.started.borrow().is_empty());
        assert_eq!(state_of(&read_record(&record_path(&d, "req-cccccccc-0003")).unwrap()), "failed");
        assert_eq!(result_of(&d, "req-cccccccc-0003")["reconciliationRequired"], true);
        // Session did start before the crash: becomes started, nothing started again.
        write_record(&d, "req-dddddddd-0004", &change(&record, "starting", 1_000_000, json!({"requestId": "req-dddddddd-0004"}))).unwrap();
        fake.live.borrow_mut().push(format!("terminal-{TAB}-{PANE}"));
        tick(&d, 1_000_600, &fake);
        assert!(fake.started.borrow().is_empty());
        assert_eq!(state_of(&read_record(&record_path(&d, "req-dddddddd-0004")).unwrap()), "started");
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn seventh_start_in_a_minute_is_rate_limited() {
        let d = dir("rate");
        let fake = Fake::default();
        for n in 0..7 {
            drop_request(&d, &request_json(json!({"requestId": format!("req-eeeeeeee-{n:04}")})));
        }
        tick(&d, 1_000_500, &fake);
        assert_eq!(fake.started.borrow().len(), 6);
        let limited = (0..7)
            .filter(|n| fs::read_to_string(d.join(format!("req-eeeeeeee-{n:04}.result.json"))).is_ok_and(|t| t.contains("rate-limited")))
            .count();
        assert_eq!(limited, 1);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn failures_are_reported_with_a_reason_and_leave_no_started_card() {
        let d = dir("fail");
        let broken = Fake { fail_start: true, ..Fake::default() };
        let id = drop_request(&d, &request_json(json!({})));
        tick(&d, 1_000_500, &broken);
        let result = result_of(&d, &id);
        assert_eq!((result["ok"].clone(), result["reason"].clone()), (json!(false), json!("start-failed")));
        assert!(pending_for_window(&d).is_empty());
        let missing = Fake { provider_error: Some("codex not installed".into()), ..Fake::default() };
        let id2 = drop_request(&d, &request_json(json!({"requestId": "req-ffffffff-0005", "provider": "codex"})));
        tick(&d, 1_000_600, &missing);
        assert_eq!(result_of(&d, &id2)["reason"], "provider-unavailable");
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn window_marks_attached_once_and_vanished_sessions_become_abandoned() {
        let d = dir("attach");
        let fake = Fake::default();
        let id = drop_request(&d, &request_json(json!({})));
        tick(&d, 1_000_500, &fake);
        mark(&d, &id, "attached", None, 1_000_700).unwrap();
        assert!(mark(&d, &id, "attached", None, 1_000_800).is_err(), "only a started record can move");
        assert!(pending_for_window(&d).is_empty());
        let id2 = drop_request(&d, &request_json(json!({"requestId": "req-gggggggg-0006"})));
        tick(&d, 1_001_000, &fake);
        fake.live.borrow_mut().clear();
        tick(&d, 1_001_000 + ABANDON_AFTER_MS + 1, &fake);
        assert_eq!(state_of(&read_record(&record_path(&d, &id2)).unwrap()), "abandoned");
        assert!(mark(&d, "bad id", "attached", None, 0).is_err());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn shell_command_matches_the_window_builder() {
        // Golden string shared with tests/child-intake-backend.spec.ts (childStartupCommand("shell", ...)).
        assert_eq!(shell_startup_command("echo hi"), "echo hi; exec \"${SHELL:-bash}\" -l");
    }

    #[test]
    fn helper_board_session_uses_original_request_id_and_exact_provider_session() {
        let d = dir("board-identity");
        let fake = Fake::default();
        let resumed_uuid = "11111111-2222-3333-4444-555555555555";
        let id = drop_request(
            &d,
            &request_json(json!({
                "requestId": "req-boardid-0007",
                "provider": "codex",
                "resume": resumed_uuid,
            })),
        );
        tick(&d, 1_000_500, &fake);
        let result = result_of(&d, &id);
        assert_eq!(result["helperBoardRequest"], "req-boardid-0007");
        assert_eq!(result["helperBoardSession"], resumed_uuid);
        assert!(result.get("helperBoardClaimStatus").is_some());

        let id2 = drop_request(
            &d,
            &request_json(json!({
                "requestId": "req-boardid-0008",
                "provider": "codex",
            })),
        );
        tick(&d, 1_000_600, &fake);
        let result2 = result_of(&d, &id2);
        assert_eq!(result2["helperBoardRequest"], "req-boardid-0008");
        assert!(result2["helperBoardSession"].is_null());
        assert_eq!(result2["helperBoardClaimStatus"], "deferred-to-helper");
        let expected_run = format!("run-{}", result2["childPaneId"].as_str().unwrap());
        assert_eq!(result2["runtimeRunId"], expected_run);
        let intake2 = read_record(&record_path(&d, &id2)).unwrap();
        assert_eq!(intake2["runtimeRunId"], expected_run);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn codex_and_claude_model_and_effort_are_classified_and_echoed_in_receipt() {
        let d = dir("model-effort");
        let fake = Fake::default();
        let codex_id = drop_request(
            &d,
            &request_json(json!({
                "requestId": "req-model-codex-1",
                "provider": "codex",
                "model": "gpt-6.2-sol",
                "effort": "medium",
            })),
        );
        let claude_id = drop_request(
            &d,
            &request_json(json!({
                "requestId": "req-model-claude-1",
                "provider": "claude",
                "model": "sonnet",
                "effort": "high",
            })),
        );
        tick(&d, 1_000_500, &fake);
        let codex_res = result_of(&d, &codex_id);
        assert_eq!(codex_res["ok"], true);
        assert_eq!(codex_res["model"], "gpt-6.2-sol");
        assert_eq!(codex_res["effort"], "medium");
        let claude_res = result_of(&d, &claude_id);
        assert_eq!(claude_res["ok"], true);
        assert_eq!(claude_res["model"], "sonnet");
        assert_eq!(claude_res["effort"], "high");

        // Invalid effort or shell model is never silently accepted by backend classify.
        assert!(classify(
            &request_json(json!({
                "requestId": "req-bad-effort-1",
                "provider": "codex",
                "effort": "turbo",
            })),
            1_000_500,
        )
        .is_none());
        assert!(classify(
            &request_json(json!({
                "requestId": "req-bad-shell-1",
                "provider": "shell",
                "model": "gpt-6.2-sol",
            })),
            1_000_500,
        )
        .is_none());
        fs::remove_dir_all(d).unwrap();
    }
}

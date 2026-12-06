use crate::daemon_ipc::{self, LocalStream};
use crate::platform_paths;
use crate::platform_process;
use crate::platform_tty;
use crate::pty::{PtyManager, PtyOutputChunk, PtySessionEvent, PtySessionSummary};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::Shutdown;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, OnceLock,
};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const STATUS_COMMAND: &[u8] = b"status\n";
/// Ceiling on a single control request, so a malformed client that never sends
/// a newline cannot grow the daemon's memory without bound. Large enough for a
/// full-buffer paste; small enough to be an obvious error.
const MAX_REQUEST_BYTES: usize = 16 * 1024 * 1024;
const PROTOCOL_VERSION: u16 = 1;
// Under heavy swap a client can take seconds to get its request onto the
// socket and the daemon seconds to answer. The old 0.5s server budget dropped
// such requests and starting a terminal failed with "Resource temporarily
// unavailable (os error 11)". Each read blocks for at most one slice (no busy
// loop) and a slow-but-alive client gets the whole arrival budget.
const DAEMON_SERVER_READ_SLICE: Duration = Duration::from_secs(2);
const DAEMON_SERVER_WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const DAEMON_REQUEST_ARRIVAL_BUDGET: Duration = Duration::from_secs(10);
// The app waits this long for an answer. Kept moderate because the calling
// command blocks the window while it waits.
const DAEMON_CLIENT_REQUEST_TIMEOUT: Duration = Duration::from_secs(3);
const DAEMON_STATUS_PROBE_TIMEOUT: Duration = Duration::from_secs(1);
pub const DAEMON_ARG: &str = "--terminal-workspace-daemon";
pub const DAEMON_STDIO_ARG: &str = "--terminal-workspace-daemon-stdio";
/// The daemon pins its build identity once, at startup, so a rebuilt binary at
/// the same path (dev) cannot make this still-running, stale-code daemon report
/// the *new* binary's mtime and falsely look current.
static DAEMON_BUILD_ID: OnceLock<String> = OnceLock::new();

/// Identifies the build a binary is running for diagnostics only: protocol
/// version + this binary's on-disk mtime. In `tauri dev` the daemon and app
/// share one binary path, so a Rust relink bumps the mtime; that must not be a
/// replacement trigger because the daemon owns live user processes.
fn current_build_id() -> String {
    let mtime = std::env::current_exe()
        .ok()
        .and_then(|exe| fs::metadata(exe).ok())
        .and_then(|meta| meta.modified().ok())
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|delta| delta.as_millis().to_string())
        .unwrap_or_else(|| "unknown".to_string());
    format!("{PROTOCOL_VERSION}:{mtime}")
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DaemonRequest {
    Status,
    OwnerAdmissionSnapshot(crate::pty::OwnerSnapshotRequest),
    ExclusiveOwnerSnapshot(crate::pty::ExclusiveOwnerSnapshotRequest),
    ExclusiveOwnerLaunch(crate::pty::ExclusiveOwnerLaunchRequest),
    ReserveOwnerWork(crate::pty::OwnerReserveRequest),
    PrepareHelperCreation(crate::pty::PrepareHelperCreationRequest),
    SpawnPreparedHelper(crate::pty::SpawnPreparedHelperRequest),
    ReadHelperCreation(crate::pty::SpawnPreparedHelperRequest),
    SettleOwnerWork { version: u16 },
    SessionAdmissionSnapshot { version: u16, id: String },
    ReserveSessionWork {
        version: u16, id: String,
        #[serde(rename = "authorityId")]
        authority_id: String,
        #[serde(rename = "runtimeRunId")]
        runtime_run_id: String,
        #[serde(rename = "workId")]
        work_id: String,
    },
    SettleSessionWork {
        version: u16, id: String,
        #[serde(rename = "authorityId")]
        authority_id: String,
        #[serde(rename = "runtimeRunId")]
        runtime_run_id: String,
        #[serde(rename = "workId")]
        work_id: String,
        #[serde(rename = "reservationId")]
        reservation_id: String,
    },
    CloseSessionIfUnchanged {
        version: u16, id: String,
        #[serde(rename = "authorityId")]
        authority_id: String,
        #[serde(rename = "runtimeRunId")]
        runtime_run_id: String,
        revision: String,
        #[serde(rename = "completionToken")]
        completion_token: String,
    },
    // Public proposal only. Handler requires a private host bridge before PTY effects.
    HandoffLifecycleQuarantine { proposal:serde_json::Value },
    HandoffUnsentRecover { proposal:serde_json::Value },
    HandoffFramedInput { proposal:serde_json::Value },
    HandoffProviderRegister { proposal:serde_json::Value },
    HandoffProviderActivate { proposal:serde_json::Value },
    EnsureSession {
        id: Option<String>,
        cwd: Option<String>,
        command: Option<String>,
        // Spawn the PTY at the caller's measured size so a fresh shell prints its
        // first prompt at the real width (no spawn-at-80-then-resize duplicate).
        // `default` keeps older clients that omit these fields decodable.
        #[serde(default)]
        cols: Option<u16>,
        #[serde(default)]
        rows: Option<u16>,
    },
    WriteSession {
        id: String,
        data: String,
    },
    EnsureManagedAgentSession { id:String, cwd:Option<String>, launch:crate::pty::ManagedAgentLaunch, cols:Option<u16>, rows:Option<u16> },
    EnsureShellAfterAgentExit { id:String, #[serde(rename="runtimeRunId")] runtime_run_id:String, cols:Option<u16>, rows:Option<u16> },
    WriteAgentSession(crate::pty::AgentSessionInput),
    WriteStartupMenuInput(crate::startup_menu_input::StartupMenuInput),
    InputStream {
        id: String,
    },
    ResizeSession {
        id: String,
        cols: u16,
        rows: u16,
    },
    SnapshotSession {
        id: String,
    },
    ReadSession {
        id: String,
        offset: u64,
    },
    SubscribeSession {
        id: String,
        subscriber_id: String,
    },
    UnsubscribeSession {
        id: String,
        subscriber_id: String,
    },
    GetSessionCwd {
        id: String,
    },
    KillSession {
        id: String,
        /// Only a confirmed UI close may make this an intentional kill. Older
        /// clients omit the field and therefore remain recoverable by default.
        #[serde(default)]
        user_requested: bool,
    },
    RestoreSession {
        id: String,
        #[serde(default)]
        reviewed: bool,
    },
    ForgetCheckpoint {id:String},
    UpdateRecovery {id:String,update:crate::pty::AgentRecoveryManifestUpdate},
    ListSessions,
    ListSessionEvents,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DaemonResponse {
    OwnerAdmission { receipt: crate::pty::OwnerAdmissionReceipt },
    ExclusiveOwnerSnapshot {snapshot:serde_json::Value},
    ExclusiveOwnerLaunch {receipt:serde_json::Value},
    HelperCreation { receipt: crate::pty::HelperCreationReceipt },
    SessionAdmission { receipt: crate::pty::SessionAdmissionReceipt },
    HandoffLifecycle { receipt:serde_json::Value },
    HandoffUnsent { recovery:serde_json::Value },
    HandoffInput { receipt:serde_json::Value },
    HandoffProvider { receipt:serde_json::Value },
    RecoveryUpdated {ok:bool},
    Status(DaemonStatus),
    EnsureSession {
        id: String,
        reused: bool,
        // Current PTY winsize. The map projection reattaches a reused session at
        // this size so an alt-screen TUI rendered wide isn't shrunk/corrupted.
        cols: Option<u16>,
        rows: Option<u16>,
    },
    WriteSession {
        ok: bool,
    },
    ResizeSession {
        ok: bool,
    },
    SnapshotSession {
        data: String,
    },
    ReadSession(PtyOutputChunk),
    SessionData {
        data: String,
    },
    UnsubscribeSession {
        ok: bool,
    },
    GetSessionCwd {
        cwd: String,
    },
    KillSession {
        ok: bool,
    },
    RestoreSession {
        ok: bool,
    },
    ListSessions {
        sessions: Vec<PtySessionSummary>,
    },
    ListSessionEvents {
        events: Vec<PtySessionEvent>,
    },
    Error {
        message: String,
    },
}

pub const CAPABILITY_MANAGED_AGENT_EFFORT: &str = "managed-agent-effort";

pub fn current_capabilities() -> Vec<String> {
    vec![CAPABILITY_MANAGED_AGENT_EFFORT.to_string()]
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DaemonStatus {
    pub socket_path: String,
    pub reachable: bool,
    pub mode: DaemonMode,
    pub protocol_version: u16,
    pub pid: Option<u32>,
    /// Build identity of the *running* daemon (see `current_build_id`). The app
    /// compares it to its own build to decide reuse-vs-replace on startup.
    #[serde(default)]
    pub build_id: String,
    /// Wire capabilities advertised by the *running* daemon. Older daemons omit
    /// this field and deserialize as empty, letting newer clients omit optional
    /// wire fields that an older `deny_unknown_fields` daemon would reject.
    #[serde(default)]
    pub capabilities: Vec<String>,
    /// The cgroup the *running* daemon lives in (from its own `/proc/self/cgroup`).
    /// Lets the app and `npm run doctor` tell whether the daemon got its own
    /// systemd unit or is still parented under the app's unit — where the next
    /// app relaunch would kill it and every terminal with it. Empty when unknown.
    #[serde(default)]
    pub cgroup: Option<String>,
    pub message: String,
}

impl DaemonStatus {
    pub fn supports_capability(&self, capability: &str) -> bool {
        self.capabilities.iter().any(|item| item == capability)
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DaemonMode {
    EmbeddedFallback,
    ExternalDaemon,
}

pub fn daemon_status() -> DaemonStatus {
    let socket_path = daemon_socket_path();
    match query_daemon_status(&socket_path) {
        Ok(status) if status.protocol_version == PROTOCOL_VERSION => status,
        Ok(status) => blocked_daemon_status(
            socket_path,
            format!(
                "terminal daemon protocol {} is incompatible with this app",
                status.protocol_version
            ),
        ),
        Err(error) => embedded_fallback_status(socket_path, error),
    }
}

pub fn daemon_ensure_running() -> DaemonStatus {
    let socket_path = daemon_socket_path();
    if let Ok(status) = query_daemon_status(&socket_path) {
        // A reachable compatible daemon is reused as-is: its PTYs are still live,
        // so the app reattaches to the same foreground processes. Build identity
        // is intentionally *not* part of this decision. In dev, rebuilding the app
        // changes current_build_id(); replacing the daemon at that point kills the
        // user's shells/agents and only cold-restores scrollback plus cwd.
        if should_reuse_running_daemon(&status) {
            return status;
        }
        return blocked_daemon_status(
            socket_path,
            format!(
                "terminal daemon protocol {} is incompatible with this app; refusing to replace the canonical daemon",
                status.protocol_version
            ),
        );
    } else if socket_path.exists() {
        // A saturated daemon may accept a connection but miss the short status
        // deadline.  Never spawn a replacement while the socket is still owned:
        // doing so can unlink the live socket and create two PTY owners.
        match daemon_ipc::connect(&socket_path) {
            Ok(_) => {
                return embedded_fallback_status(
                    socket_path,
                    "terminal daemon socket is owned but status is temporarily unavailable; refusing to start a second daemon".to_string(),
                );
            }
            Err(error) if error.kind() == std::io::ErrorKind::ConnectionRefused => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return embedded_fallback_status(
                    socket_path,
                    format!("terminal daemon socket could not be verified; refusing to start a second daemon: {error}"),
                );
            }
        }
    }

    if let Err(error) = spawn_current_binary_as_daemon() {
        return embedded_fallback_status(socket_path, error);
    }

    for _ in 0..30 {
        if let Ok(status) = query_daemon_status(&socket_path) {
            return status;
        }
        std::thread::sleep(Duration::from_millis(50));
    }

    embedded_fallback_status(
        socket_path,
        "terminal daemon did not become reachable after launch".to_string(),
    )
}

fn should_reuse_running_daemon(status: &DaemonStatus) -> bool {
    should_reuse_running_daemon_with_fresh_request(status, false)
}

fn should_reuse_running_daemon_with_fresh_request(
    status: &DaemonStatus,
    _fresh_requested: bool,
) -> bool {
    status.protocol_version == PROTOCOL_VERSION
}

pub fn trace_pty(label: &str, details: impl AsRef<str>) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default();
    if std::env::var_os("TERMINAL_WORKSPACE_TRACE_LATENCY").is_some() {
        let line = serde_json::json!({
            "label": label,
            "rustEpochMs": now,
            "details": truncate_trace_detail(details.as_ref()),
        });
        let thread_id = format!("{:?}", std::thread::current().id())
            .chars()
            .filter(|char| char.is_ascii_alphanumeric())
            .collect::<String>();
        let _ = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(platform_paths::latency_trace_path(
                std::process::id(),
                &thread_id,
            ))
            .and_then(|mut file| writeln!(file, "{line}"));
    }
    if std::env::var_os("TERMINAL_WORKSPACE_TRACE_PTY").is_none() {
        return;
    }
    let line = format!("[TW-PTY] {now} {label} {}\n", details.as_ref());
    eprint!("{line}");
    let _ = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(platform_paths::pty_trace_path())
        .and_then(|mut file| std::io::Write::write_all(&mut file, line.as_bytes()));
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

pub fn send_daemon_request(request: DaemonRequest) -> Result<DaemonResponse, String> {
    let socket_path = daemon_socket_path();
    let status = daemon_ensure_running();
    if !status.reachable {
        return Err(status.message);
    }
    let mut stream = match daemon_ipc::connect(&socket_path) {
        Ok(stream) => stream,
        Err(initial_error) => {
            let status = daemon_ensure_running();
            if !status.reachable {
                return Err(status.message);
            }
            daemon_ipc::connect(&socket_path).map_err(|retry_error| {
                format!(
                    "terminal daemon became reachable but request connect still failed: {retry_error} (initial: {initial_error})"
                )
            })?
        }
    };
    stream
        .set_read_timeout(Some(DAEMON_CLIENT_REQUEST_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(DAEMON_CLIENT_REQUEST_TIMEOUT))
        .map_err(|error| error.to_string())?;

    let request = serde_json::to_vec(&request).map_err(|error| error.to_string())?;
    stream
        .write_all(&request)
        .map_err(|error| error.to_string())?;
    let _ = stream.shutdown(Shutdown::Write);

    let mut response = String::new();
    stream
        .read_to_string(&mut response)
        .map_err(|error| error.to_string())?;
    serde_json::from_str::<DaemonResponse>(&response).map_err(|error| error.to_string())
}

/// Managed input/launch must never replace the keeper to acquire capability.
/// A lost acknowledgement is reconciliation, not permission to repeat a task.
pub(crate) fn send_existing_managed_request(request:DaemonRequest)->Result<DaemonResponse,String>{
    send_existing_managed_at(&daemon_socket_path(),request)
}
fn send_existing_managed_at(socket_path:&std::path::Path,request:DaemonRequest)->Result<DaemonResponse,String>{
    if !matches!(&request,DaemonRequest::EnsureManagedAgentSession{..}|DaemonRequest::EnsureShellAfterAgentExit{..}|
        DaemonRequest::WriteAgentSession(_)|DaemonRequest::WriteStartupMenuInput(_)|DaemonRequest::ListSessions|DaemonRequest::ExclusiveOwnerLaunch(_)|DaemonRequest::ExclusiveOwnerSnapshot(_)){return Err("managed transport rejects unrelated request".into());}
    let mut stream=daemon_ipc::connect(socket_path).map_err(|_|"existing daemon unavailable; managed effect not initiated")?;
    stream.set_read_timeout(Some(Duration::from_secs(3))).map_err(|e|e.to_string())?;
    stream.set_write_timeout(Some(Duration::from_secs(3))).map_err(|e|e.to_string())?;
    let frame=serde_json::to_vec(&request).map_err(|e|e.to_string())?;
    if frame.len()>MAX_REQUEST_BYTES{return Err("managed request exceeds native frame limit".into());}
    stream.write_all(&frame).and_then(|_|stream.shutdown(Shutdown::Write))
        .map_err(|_|"managed outcome unverified; reconcile without retry")?;
    let mut response=Vec::new();
    stream.take((MAX_REQUEST_BYTES+1) as u64).read_to_end(&mut response)
        .map_err(|_|"managed outcome unverified; reconcile without retry")?;
    if response.len()>MAX_REQUEST_BYTES{return Err("managed reply oversized; reconcile without retry".into());}
    serde_json::from_slice(&response).map_err(|_|"managed reply unverified; reconcile without retry".into())
}

/// Handoff transport cannot start/recycle a daemon or retry an unknown outcome.
pub(crate) fn send_existing_handoff_request(request:DaemonRequest)->Result<DaemonResponse,String>{
    send_existing_handoff_at(&daemon_socket_path(),request)
}
// Private transport seam also permits an isolated fake socket test. The public
// command never accepts a socket path and always uses the existing daemon path.
fn send_existing_handoff_at(socket_path:&std::path::Path,request:DaemonRequest)->Result<DaemonResponse,String>{
    let request_id=match &request {
        DaemonRequest::HandoffLifecycleQuarantine{proposal}=>proposal["requestId"].as_str().unwrap_or("unknown"),
        DaemonRequest::HandoffUnsentRecover{proposal}=>proposal["operationId"].as_str().unwrap_or("unknown"),
        DaemonRequest::HandoffFramedInput{proposal}=>proposal["payload"]["event"]["originalId"].as_str().unwrap_or("unknown"),
        DaemonRequest::HandoffProviderRegister{proposal}|DaemonRequest::HandoffProviderActivate{proposal}=>proposal["payload"]["id"].as_str().unwrap_or("unknown"),
        _=>return Err("handoff-only native transport rejects ordinary request".into()),
    }.to_string();
    let mut stream=daemon_ipc::connect(socket_path).map_err(|_|"existing daemon unavailable; no handoff effect initiated")?;
    stream.set_read_timeout(Some(Duration::from_millis(700))).map_err(|e|e.to_string())?;
    stream.set_write_timeout(Some(Duration::from_millis(700))).map_err(|e|e.to_string())?;
    let frame=serde_json::to_vec(&request).map_err(|e|e.to_string())?;
    if frame.len()>MAX_REQUEST_BYTES{return Err("handoff proposal exceeds native frame limit".into());}
    stream.write_all(&frame).and_then(|_|stream.shutdown(Shutdown::Write))
        .map_err(|_|format!("handoff outcome unverified for {request_id}; reconcile without retry"))?;
    let mut response=Vec::new();
    stream.take((MAX_REQUEST_BYTES+1) as u64).read_to_end(&mut response)
        .map_err(|_|format!("handoff outcome unverified for {request_id}; reconcile without retry"))?;
    if response.len()>MAX_REQUEST_BYTES{return Err(format!("handoff reply oversized for {request_id}; reconcile without retry"));}
    serde_json::from_slice(&response).map_err(|_|format!("handoff reply unverified for {request_id}; reconcile without retry"))
}

pub fn daemon_stdio_bridge_argv(
    session_id: &str,
    cwd: Option<&str>,
    command: Option<&str>,
) -> Result<Vec<String>, String> {
    let current_exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let mut argv = vec![
        current_exe.to_string_lossy().to_string(),
        DAEMON_STDIO_ARG.to_string(),
        "--id".to_string(),
        session_id.to_string(),
    ];
    if let Some(cwd) = cwd.filter(|value| !value.trim().is_empty()) {
        argv.push("--cwd".to_string());
        argv.push(cwd.to_string());
    }
    if let Some(command) = command.filter(|value| !value.trim().is_empty()) {
        argv.push("--command".to_string());
        argv.push(command.to_string());
    }
    Ok(argv)
}

pub fn run_daemon_stdio_bridge_from_args() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let mut id = None;
    let mut cwd = None;
    let mut command = None;

    while let Some(arg) = args.next() {
        match arg.as_str() {
            DAEMON_STDIO_ARG => {}
            "--id" => id = args.next(),
            "--cwd" => cwd = args.next(),
            "--command" => command = args.next(),
            other => return Err(format!("unsupported daemon stdio bridge argument: {other}")),
        }
    }

    let id = id.ok_or_else(|| "daemon stdio bridge requires --id".to_string())?;
    run_daemon_stdio_bridge(id, cwd, command)
}

fn run_daemon_stdio_bridge(
    id: String,
    cwd: Option<String>,
    command: Option<String>,
) -> Result<(), String> {
    let status = daemon_ensure_running();
    if !status.reachable {
        return Err(status.message);
    }

    match send_daemon_request(DaemonRequest::EnsureSession {
        id: Some(id.clone()),
        cwd,
        command,
        // The stdio bridge sizes the session from the controlling TTY via its
        // resize loop; spawn at the daemon default and let that reconcile.
        cols: None,
        rows: None,
    })? {
        DaemonResponse::EnsureSession { .. } => {}
        DaemonResponse::Error { message } => return Err(message),
        response => {
            return Err(format!(
                "Unexpected daemon bridge ensure response: {response:?}"
            ))
        }
    }

    let _raw_guard = platform_tty::RawModeGuard::activate();
    let stop = Arc::new(AtomicBool::new(false));

    {
        let id = id.clone();
        let stop = Arc::clone(&stop);
        std::thread::spawn(move || {
            if let Err(error) = stream_daemon_session_to_stdout(&id, &stop) {
                eprintln!("terminal-workspace daemon stdio output bridge failed: {error}");
            }
            stop.store(true, Ordering::Relaxed);
        });
    }

    {
        let id = id.clone();
        let stop = Arc::clone(&stop);
        std::thread::spawn(move || {
            resize_daemon_session_from_tty(&id, &stop);
        });
    }

    copy_stdin_to_daemon_input_stream(&id)?;
    stop.store(true, Ordering::Relaxed);
    Ok(())
}

fn stream_daemon_session_to_stdout(id: &str, stop: &AtomicBool) -> Result<(), String> {
    let mut stream =
        daemon_ipc::connect(&daemon_socket_path()).map_err(|error| error.to_string())?;
    let request = serde_json::to_vec(&DaemonRequest::SubscribeSession {
        id: id.to_string(),
        subscriber_id: format!("native-vte-stdio-{}", std::process::id()),
    })
    .map_err(|error| error.to_string())?;
    stream
        .write_all(&request)
        .and_then(|()| stream.write_all(b"\n"))
        .map_err(|error| error.to_string())?;

    let mut reader = BufReader::new(stream);
    let mut stdout = std::io::stdout();
    let mut line = String::new();
    while !stop.load(Ordering::Relaxed) {
        line.clear();
        let read = reader
            .read_line(&mut line)
            .map_err(|error| error.to_string())?;
        if read == 0 {
            return Ok(());
        }
        let response =
            serde_json::from_str::<DaemonResponse>(line.trim_end()).map_err(|error| {
                format!("daemon stdio bridge could not parse subscribe response: {error}")
            })?;
        match response {
            DaemonResponse::SnapshotSession { data } | DaemonResponse::SessionData { data } => {
                stdout
                    .write_all(data.as_bytes())
                    .and_then(|()| stdout.flush())
                    .map_err(|error| error.to_string())?;
            }
            DaemonResponse::Error { message } => return Err(message),
            _ => {}
        }
    }
    Ok(())
}

fn copy_stdin_to_daemon_input_stream(id: &str) -> Result<(), String> {
    let mut stream =
        daemon_ipc::connect(&daemon_socket_path()).map_err(|error| error.to_string())?;
    let request = serde_json::to_vec(&DaemonRequest::InputStream { id: id.to_string() })
        .map_err(|error| error.to_string())?;
    stream
        .write_all(&request)
        .and_then(|()| stream.write_all(b"\n"))
        .map_err(|error| error.to_string())?;
    std::io::copy(&mut std::io::stdin(), &mut stream)
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn resize_daemon_session_from_tty(id: &str, stop: &AtomicBool) {
    let mut previous = None;
    while !stop.load(Ordering::Relaxed) {
        if let Some((cols, rows)) = platform_tty::terminal_size() {
            let next = Some((cols, rows));
            if next != previous {
                let _ = send_daemon_request(DaemonRequest::ResizeSession {
                    id: id.to_string(),
                    cols,
                    rows,
                });
                previous = next;
            }
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

fn spawn_current_binary_as_daemon() -> Result<(), String> {
    platform_process::spawn_detached_current_binary(DAEMON_ARG)
}

/// Raise this process's open-file soft limit to its hard limit.
///
/// The daemon holds one fd per PTY master plus one per connected client, and the
/// cockpit opens a fresh control connection per poll. The inherited soft limit is
/// the shell default of 1024, and once it is reached `accept()` fails for *every*
/// caller: the app then reports "socket is owned but status is temporarily
/// unavailable" and falls back to an embedded PTY owner even though the daemon
/// and all its terminals are alive. Done here rather than in the launcher so it
/// holds however the daemon was started (systemd unit, dev run, direct spawn).
fn raise_open_file_limit() {
    #[cfg(unix)]
    {
        // SAFETY: both calls take a pointer to a fully-initialized `rlimit` we own.
        unsafe {
            let mut limit = libc::rlimit {
                rlim_cur: 0,
                rlim_max: 0,
            };
            if libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit) != 0 {
                return;
            }
            if limit.rlim_cur >= limit.rlim_max {
                return;
            }
            let previous = limit.rlim_cur;
            limit.rlim_cur = limit.rlim_max;
            if libc::setrlimit(libc::RLIMIT_NOFILE, &limit) == 0 {
                eprintln!(
                    "terminal-workspace-daemon: raised open-file limit {} -> {}",
                    previous, limit.rlim_max
                );
            }
        }
    }
}

pub fn run_daemon_forever() -> Result<(), String> {
    // Pin the build identity to the binary this daemon launched from, so a later
    // same-path rebuild can't make us report as current (see DAEMON_BUILD_ID).
    let _ = DAEMON_BUILD_ID.set(current_build_id());

    raise_open_file_limit();

    // Announce our cgroup parenting the moment we start. If we inherited the
    // app's unit instead of getting our own, this line is the one breadcrumb
    // that explains why terminals will die on the next app relaunch — the exact
    // failure that has no unit test.
    match platform_process::current_cgroup() {
        Some(cgroup) if platform_process::cgroup_is_own_daemon_unit(&cgroup) => {
            eprintln!("terminal-workspace-daemon: own systemd unit — terminals survive app relaunch ({cgroup})");
        }
        Some(cgroup) if platform_process::cgroup_is_app_unit(&cgroup) => {
            eprintln!("terminal-workspace-daemon: WARNING parented under the app's unit ({cgroup}) — the next app relaunch will kill every terminal");
        }
        Some(cgroup) => {
            eprintln!("terminal-workspace-daemon: cgroup {cgroup}");
        }
        None => {}
    }

    let socket_path = daemon_socket_path();
    prepare_socket_dir(&socket_path)?;
    remove_stale_socket(&socket_path)?;
    let listener = daemon_ipc::bind(&socket_path).map_err(|error| error.to_string())?;
    // The daemon is the persistent PTY owner, so it checkpoints session
    // scrollback to disk. If it is restarted (reboot, OOM, dev relaunch) it
    // rebuilds each session's content from those checkpoints on reattach.
    let host_config = crate::user_config::load_daemon_owner_config();
    let pty_manager = Arc::new(PtyManager::persistent_with_config(&host_config));
    // Registration runs in the actual persistent daemon process, never the UI.
    // An absent existing private authority keeps protected operations denied;
    // ordinary sessions continue. No UID/cookie/JSON/env grants this authority.
    crate::handoff_native_bridge::register_daemon_bridge()?;
    let _protected_host_available=crate::handoff_native_host::initialize_daemon_host(pty_manager.clone())?;
    // Agent terminals that were live when the previous service stopped come back from here, with no window involved.
    let revival_manager = pty_manager.clone();
    std::thread::Builder::new()
        .name("agent-revival".to_string())
        .spawn(move || {
            let outcomes = revival_manager.revive_live_agents(8, Duration::from_secs(1));
            for (id, outcome) in outcomes {
                match outcome {
                    Ok(reused) => eprintln!("terminal-workspace-daemon: agent {id} revived (already live: {reused})"),
                    Err(error) => eprintln!("terminal-workspace-daemon: agent {id} could not be revived: {error}"),
                }
            }
        })
        .map_err(|error| format!("could not start agent revival: {error}"))?;
    let reaper_manager = pty_manager.clone();
    std::thread::Builder::new()
        .name("pty-session-reaper".to_string())
        .spawn(move || loop {
            std::thread::sleep(Duration::from_secs(5));
            let removed = reaper_manager.reap_ended_sessions();
            if removed > 0 {
                eprintln!("terminal-workspace-daemon: reaped {removed} ended PTY session(s)");
            }
        })
        .map_err(|error| format!("could not start PTY session reaper: {error}"))?;

    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                // Defense-in-depth: only this user may drive the PTYs, even if the
                // socket ever lands somewhere more permissive than the 0700 dir.
                if !daemon_ipc::peer_is_authorized(&stream) {
                    eprintln!(
                        "terminal-workspace-daemon: rejected connection from unauthorized peer uid"
                    );
                    continue;
                }
                let socket_path = socket_path.clone();
                let pty_manager = pty_manager.clone();
                std::thread::spawn(move || {
                    let mut stream = stream;
                    if let Err(error) =
                        handle_daemon_client(&mut stream, &socket_path, &pty_manager)
                    {
                        if !is_expected_client_disconnect(&error) {
                            eprintln!("terminal-workspace-daemon client error: {error}");
                        }
                    }
                });
            }
            Err(error) => eprintln!("terminal-workspace-daemon accept error: {error}"),
        }
    }

    Ok(())
}

fn is_expected_client_disconnect(error: &str) -> bool {
    [
        "Broken pipe",
        "Connection reset",
        "connection aborted",
        "UnexpectedEof",
    ]
    .iter()
    .any(|fragment| error.contains(fragment))
}

fn query_daemon_status(socket_path: &PathBuf) -> Result<DaemonStatus, String> {
    let mut stream = daemon_ipc::connect(socket_path).map_err(|error| error.to_string())?;
    stream
        .set_read_timeout(Some(DAEMON_STATUS_PROBE_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(DAEMON_STATUS_PROBE_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .write_all(STATUS_COMMAND)
        .map_err(|error| error.to_string())?;

    let mut response = String::new();
    stream
        .read_to_string(&mut response)
        .map_err(|error| error.to_string())?;
    serde_json::from_str::<DaemonStatus>(&response).map_err(|error| error.to_string())
}

fn embedded_fallback_status(socket_path: PathBuf, error: String) -> DaemonStatus {
    DaemonStatus {
        socket_path: socket_path.to_string_lossy().to_string(),
        reachable: false,
        mode: DaemonMode::EmbeddedFallback,
        protocol_version: PROTOCOL_VERSION,
        pid: None,
        build_id: current_build_id(),
        capabilities: current_capabilities(),
        // The embedded fallback runs inside the app process, so its cgroup would
        // be the app's — not a daemon parenting fact worth reporting.
        cgroup: None,
        message: format!(
            "External terminal daemon is not available ({error}); using embedded Tauri PTY owner."
        ),
    }
}

fn blocked_daemon_status(socket_path: PathBuf, error: String) -> DaemonStatus {
    DaemonStatus {
        socket_path: socket_path.to_string_lossy().to_string(),
        reachable: false,
        mode: DaemonMode::EmbeddedFallback,
        protocol_version: PROTOCOL_VERSION,
        pid: None,
        build_id: current_build_id(),
        capabilities: current_capabilities(),
        cgroup: None,
        message: format!(
            "Terminal daemon ownership is blocked ({error}); no second PTY owner will be started."
        ),
    }
}

pub fn daemon_socket_path() -> PathBuf {
    platform_paths::daemon_socket_path()
}

fn prepare_socket_dir(socket_path: &PathBuf) -> Result<(), String> {
    let socket_dir = socket_path
        .parent()
        .ok_or_else(|| "Daemon socket path has no parent directory".to_string())?;
    fs::create_dir_all(socket_dir).map_err(|error| error.to_string())?;

    // Before we trust this directory to hold the control socket, reject anything
    // we don't exclusively own. This closes the `/tmp` squat / cross-user case
    // (e.g. when XDG_RUNTIME_DIR is unset and the path falls back to a shared
    // world-writable temp dir): a pre-existing dir owned by another uid, or a
    // symlink redirecting us elsewhere, must not be silently reused.
    let meta = fs::symlink_metadata(socket_dir).map_err(|error| error.to_string())?;
    if meta.file_type().is_symlink() {
        return Err(format!(
            "Daemon socket dir {} is a symlink; refusing to use it",
            socket_dir.to_string_lossy()
        ));
    }
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::MetadataExt;
        // SAFETY: geteuid takes no arguments and always succeeds.
        let self_uid = unsafe { libc::geteuid() };
        if meta.uid() != self_uid {
            return Err(format!(
                "Daemon socket dir {} is owned by uid {}, not {}; refusing to use it",
                socket_dir.to_string_lossy(),
                meta.uid(),
                self_uid
            ));
        }
    }

    fs::set_permissions(socket_dir, fs::Permissions::from_mode(0o700))
        .map_err(|error| error.to_string())
}

fn remove_stale_socket(socket_path: &PathBuf) -> Result<(), String> {
    if !socket_path.exists() {
        return Ok(());
    }

    // A live daemon can be too overloaded to answer the status protocol.  Do
    // not use a protocol timeout as evidence that the socket is stale: unlinking
    // a live Unix socket lets a second daemon bind the same pathname while the
    // first daemon still owns existing PTYs, creating split-brain reconnects.
    match daemon_ipc::connect(socket_path) {
        Ok(_) => {
            return Err(format!(
                "terminal-workspace-daemon socket is already owned at {}",
                socket_path.to_string_lossy()
            ));
        }
        Err(error) if error.kind() == std::io::ErrorKind::ConnectionRefused => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            return Err(format!(
                "cannot verify terminal-workspace-daemon socket at {}: {error}; refusing to remove it",
                socket_path.to_string_lossy()
            ));
        }
    }

    fs::remove_file(socket_path).map_err(|error| error.to_string())
}

fn handle_daemon_client(
    stream: &mut LocalStream,
    socket_path: &PathBuf,
    pty_manager: &PtyManager,
) -> Result<(), String> {
    stream
        .set_read_timeout(Some(DAEMON_SERVER_READ_SLICE))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(DAEMON_SERVER_WRITE_TIMEOUT))
        .map_err(|error| error.to_string())?;

    // Read until the request's terminating newline instead of trusting one
    // read() to deliver it whole. The old single 8192-byte read rejected every
    // request larger than the buffer — verified against a live daemon: an 8.1KB
    // `writeSession` failed with "EOF while parsing a string at line 1 column
    // 8192" — so pasting more than ~8KB through the control socket silently
    // failed. A short read could truncate a small request the same way.
    let (buffer, count) = match read_request_frame(stream)? {
        Some(frame) => frame,
        None => {
            return write_daemon_response(
                stream,
                &DaemonResponse::Error {
                    message: format!("request exceeds {MAX_REQUEST_BYTES} bytes"),
                },
            )
        }
    };
    if &buffer[..count] != STATUS_COMMAND {
        if let Some(header_end) = buffer[..count].iter().position(|byte| *byte == b'\n') {
            if let Ok(DaemonRequest::InputStream { id }) =
                serde_json::from_slice::<DaemonRequest>(&buffer[..header_end])
            {
                // Anything already buffered past the header is stream payload.
                let leftover = buffer[(header_end + 1)..].to_vec();
                return handle_daemon_input_stream(stream, pty_manager, &id, &leftover);
            }
        }

        let request = match serde_json::from_slice::<DaemonRequest>(&buffer[..count]) {
            Ok(request) => request,
            Err(error) => {
                return write_daemon_response(
                    stream,
                    &DaemonResponse::Error {
                        message: format!("unsupported command: {error}"),
                    },
                );
            }
        };
        // Every failed request is answered with the reason before the connection closes. Arms that fail with a plain error used to be
        // only logged here, so the caller read an empty reply and could not tell a refusal from an unknown outcome.
        let outcome = handle_daemon_request(stream, socket_path, pty_manager, request);
        if let Err(message) = &outcome {
            let _ = write_daemon_response(stream, &DaemonResponse::Error { message: message.clone() });
        }
        return outcome;
    }

    write_daemon_response(
        stream,
        &DaemonResponse::Status(external_daemon_status(socket_path)),
    )
}

/// Read one newline-terminated request, however many reads that takes.
///
/// Returns the whole buffer plus the length of the framed request (bytes past
/// the newline belong to a following input stream). `None` means the client
/// exceeded `MAX_REQUEST_BYTES` without terminating its request.
///
/// A single fixed-size read was the bug this replaces: any request larger than
/// the buffer was handed to the JSON parser truncated and rejected, so a paste
/// over ~8KB through the control socket could never succeed.
fn read_request_frame(reader: &mut impl Read) -> Result<Option<(Vec<u8>, usize)>, String> {
    read_request_frame_until(reader, Instant::now() + DAEMON_REQUEST_ARRIVAL_BUDGET)
}

/// A read that times out (EAGAIN / os error 11) or is interrupted is retried
/// until `deadline`; only then is the request given up on.
fn read_request_frame_until(
    reader: &mut impl Read,
    deadline: Instant,
) -> Result<Option<(Vec<u8>, usize)>, String> {
    let mut buffer: Vec<u8> = Vec::with_capacity(8192);
    let mut chunk = [0_u8; 8192];
    loop {
        if let Some(index) = buffer.iter().position(|byte| *byte == b'\n') {
            return Ok(Some((buffer, index + 1)));
        }
        if buffer.len() > MAX_REQUEST_BYTES {
            return Ok(None);
        }
        let read = match reader.read(&mut chunk) {
            Ok(read) => read,
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock
                        | std::io::ErrorKind::TimedOut
                        | std::io::ErrorKind::Interrupted
                ) && Instant::now() < deadline =>
            {
                continue;
            }
            Err(error) => return Err(error.to_string()),
        };
        if read == 0 {
            let len = buffer.len();
            return Ok(Some((buffer, len)));
        }
        buffer.extend_from_slice(&chunk[..read]);
    }
}

fn admission_response(result: Result<crate::pty::SessionAdmissionReceipt, String>) -> DaemonResponse {
    match result {
        Ok(receipt) => DaemonResponse::SessionAdmission { receipt },
        Err(message) => DaemonResponse::Error { message },
    }
}

fn owner_admission_response(result: Result<crate::pty::OwnerAdmissionReceipt, String>) -> DaemonResponse {
    match result {
        Ok(receipt) => DaemonResponse::OwnerAdmission { receipt },
        Err(message) => DaemonResponse::Error { message },
    }
}

fn handle_daemon_request(
    stream: &mut LocalStream,
    socket_path: &PathBuf,
    pty_manager: &PtyManager,
    request: DaemonRequest,
) -> Result<(), String> {
    let response = match request {
        DaemonRequest::ExclusiveOwnerSnapshot(request)=>match pty_manager.exclusive_owner_snapshot(request){Ok(snapshot)=>DaemonResponse::ExclusiveOwnerSnapshot{snapshot},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::ExclusiveOwnerLaunch(request)=>match pty_manager.exclusive_owner_launch(request){Ok(receipt)=>DaemonResponse::ExclusiveOwnerLaunch{receipt},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::OwnerAdmissionSnapshot(request) => owner_admission_response(
            pty_manager.owner_admission_snapshot(request)),
        DaemonRequest::ReserveOwnerWork(request) => owner_admission_response(
            pty_manager.reserve_owner_work(request)),
        DaemonRequest::PrepareHelperCreation(request) => match pty_manager.prepare_helper_creation(request) {
            Ok(receipt) => DaemonResponse::HelperCreation {receipt}, Err(message) => DaemonResponse::Error {message},
        },
        DaemonRequest::SpawnPreparedHelper(request) => match pty_manager.spawn_prepared_helper(request) {
            Ok(receipt) => DaemonResponse::HelperCreation {receipt}, Err(message) => DaemonResponse::Error {message},
        },
        DaemonRequest::ReadHelperCreation(request) => match pty_manager.read_helper_creation(request) {
            Ok(receipt) => DaemonResponse::HelperCreation {receipt}, Err(message) => DaemonResponse::Error {message},
        },
        // No token or caller-provided evidence can clear a captured obligation.
        DaemonRequest::SettleOwnerWork { .. } => DaemonResponse::Error {
            message: "admission_evidence_unsupported".into(),
        },
        DaemonRequest::SessionAdmissionSnapshot { version, id } => admission_response(
            pty_manager.session_admission_snapshot(version, &id)),
        DaemonRequest::ReserveSessionWork { version, id, authority_id, runtime_run_id, work_id } => admission_response(
            pty_manager.reserve_session_work(version, &id, &authority_id, &runtime_run_id, &work_id)),
        DaemonRequest::SettleSessionWork { version, id, authority_id, runtime_run_id, work_id, reservation_id } => admission_response(
            pty_manager.settle_session_work(version, &id, &authority_id, &runtime_run_id, &work_id, &reservation_id)),
        DaemonRequest::CloseSessionIfUnchanged { version, id, authority_id, runtime_run_id, revision, completion_token } => admission_response(
            pty_manager.conditional_close_session(version, &id, &authority_id, &runtime_run_id, &revision, &completion_token)),
        DaemonRequest::HandoffLifecycleQuarantine{proposal}=>match crate::handoff_native_wire::commit(&proposal,pty_manager){
            Ok(receipt)=>DaemonResponse::HandoffLifecycle{receipt},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::HandoffUnsentRecover{proposal}=>match crate::handoff_native_wire::recover(&proposal){
            Ok(recovery)=>DaemonResponse::HandoffUnsent{recovery},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::HandoffFramedInput{proposal}=>match crate::handoff_native_wire::input(&proposal,pty_manager){
            Ok(receipt)=>DaemonResponse::HandoffInput{receipt},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::HandoffProviderRegister{proposal}=>match crate::handoff_native_wire::register_provider(&proposal){
            Ok(receipt)=>DaemonResponse::HandoffProvider{receipt},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::HandoffProviderActivate{proposal}=>match crate::handoff_native_wire::activate_provider(&proposal){
            Ok(receipt)=>DaemonResponse::HandoffProvider{receipt},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::ForgetCheckpoint{id}=>match pty_manager.forget_owned_checkpoint(&id){
            Ok(())=>DaemonResponse::RecoveryUpdated{ok:true},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::UpdateRecovery{id,update}=>match pty_manager.update_owned_recovery(&id,update){
            Ok(())=>DaemonResponse::RecoveryUpdated{ok:true},Err(message)=>DaemonResponse::Error{message}},
        DaemonRequest::Status => DaemonResponse::Status(external_daemon_status(socket_path)),
        DaemonRequest::EnsureSession {
            id,
            cwd,
            command,
            cols,
            rows,
        } => {
            trace_pty(
                "daemon.ensure.receive",
                format!("id={id:?} cols={cols:?} rows={rows:?}"),
            );
            let (id, reused) = pty_manager.ensure_detached(id, cwd, command, cols, rows)?;
            let (live_cols, live_rows) = match pty_manager.session_size(&id) {
                Some((c, r)) => (Some(c), Some(r)),
                None => (None, None),
            };
            trace_pty(
                "daemon.ensure.done",
                format!("id={id} reused={reused} cols={live_cols:?} rows={live_rows:?}"),
            );
            DaemonResponse::EnsureSession {
                id,
                reused,
                cols: live_cols,
                rows: live_rows,
            }
        }
        DaemonRequest::EnsureManagedAgentSession { id,cwd,launch,cols,rows } => {
            let (id,reused)=pty_manager.ensure_managed_agent(id,cwd,launch,cols,rows)?;
            let size=pty_manager.session_size(&id);
            DaemonResponse::EnsureSession{id,reused,cols:size.map(|s|s.0),rows:size.map(|s|s.1)}
        }
        DaemonRequest::EnsureShellAfterAgentExit { id,runtime_run_id,cols,rows } => {
            let (id,reused)=pty_manager.shell_after_managed_exit(id,runtime_run_id,cols,rows)?;
            let size=pty_manager.session_size(&id);
            DaemonResponse::EnsureSession{id,reused,cols:size.map(|s|s.0),rows:size.map(|s|s.1)}
        }
        DaemonRequest::WriteAgentSession(input) => {
            pty_manager.write_agent_session(input)?;
            DaemonResponse::WriteSession{ok:true}
        }
        DaemonRequest::WriteStartupMenuInput(input) => {
            pty_manager.write_startup_menu_input(input)?;
            DaemonResponse::WriteSession{ok:true}
        }
        DaemonRequest::WriteSession { id, data } => {
            trace_pty(
                "daemon.write.receive",
                format!("id={id} bytes={}", data.len()),
            );
            pty_manager.write(&id, &data)?;
            trace_pty("daemon.write.done", format!("id={id} bytes={}", data.len()));
            DaemonResponse::WriteSession { ok: true }
        }
        DaemonRequest::InputStream { id } => {
            return handle_daemon_input_stream(stream, pty_manager, &id, &[]);
        }
        DaemonRequest::ResizeSession { id, cols, rows } => {
            trace_pty(
                "daemon.resize.receive",
                format!("id={id} cols={cols} rows={rows}"),
            );
            pty_manager.resize(&id, cols, rows)?;
            DaemonResponse::ResizeSession { ok: true }
        }
        DaemonRequest::SnapshotSession { id } => DaemonResponse::SnapshotSession {
            data: pty_manager.snapshot(&id)?,
        },
        DaemonRequest::ReadSession { id, offset } => {
            DaemonResponse::ReadSession(pty_manager.read_since(&id, offset)?)
        }
        DaemonRequest::SubscribeSession { id, subscriber_id } => {
            return stream_daemon_session(stream, pty_manager, &id, subscriber_id);
        }
        DaemonRequest::UnsubscribeSession { id, subscriber_id } => {
            pty_manager.unsubscribe(&id, &subscriber_id)?;
            DaemonResponse::UnsubscribeSession { ok: true }
        }
        DaemonRequest::GetSessionCwd { id } => DaemonResponse::GetSessionCwd {
            cwd: pty_manager.get_cwd(&id)?,
        },
        DaemonRequest::KillSession { id, user_requested } => {
            pty_manager.kill_with_disposition(&id, user_requested)?;
            DaemonResponse::KillSession { ok: true }
        }
        DaemonRequest::RestoreSession { id, reviewed } => {
            pty_manager.restore_persisted_session_with_review(&id, reviewed)?;
            DaemonResponse::RestoreSession { ok: true }
        }
        DaemonRequest::ListSessions => DaemonResponse::ListSessions {
            sessions: pty_manager.list_sessions(),
        },
        DaemonRequest::ListSessionEvents => DaemonResponse::ListSessionEvents {
            events: pty_manager.session_events(),
        },
    };

    write_daemon_response(stream, &response)
}

// The input socket is a byte stream: a read can stop inside a UTF-8 scalar.
// Forward complete text through the existing protected write boundary and carry
// only the incomplete suffix. Invalid/truncated input is an error, never a
// replacement character; completed writes are not replayed on any later error.
fn forward_daemon_input_chunk(
    pending: &mut Vec<u8>,
    bytes: &[u8],
    write: &mut impl FnMut(&str) -> Result<(), String>,
) -> Result<(), String> {
    pending.extend_from_slice(bytes);
    let valid_bytes = match std::str::from_utf8(pending) {
        Ok(_) => pending.len(),
        Err(error) if error.error_len().is_none() => error.valid_up_to(),
        Err(_) => return Err("daemon input stream contains invalid UTF-8".to_string()),
    };
    if valid_bytes > 0 {
        let text = std::str::from_utf8(&pending[..valid_bytes])
            .map_err(|error| error.to_string())?;
        write(text)?;
        pending.drain(..valid_bytes);
    }
    debug_assert!(pending.len() <= 3);
    Ok(())
}

fn forward_daemon_input_stream(
    reader: &mut impl Read,
    initial_data: &[u8],
    mut write: impl FnMut(&str) -> Result<(), String>,
) -> Result<(), String> {
    let mut pending = Vec::with_capacity(8195);
    forward_daemon_input_chunk(&mut pending, initial_data, &mut write)?;
    let mut buffer = [0_u8; 8192];
    loop {
        let count = reader.read(&mut buffer).map_err(|error| error.to_string())?;
        if count == 0 {
            return if pending.is_empty() {
                Ok(())
            } else {
                Err("daemon input stream ended with incomplete UTF-8".to_string())
            };
        }
        forward_daemon_input_chunk(&mut pending, &buffer[..count], &mut write)?;
    }
}

fn handle_daemon_input_stream(
    stream: &mut LocalStream,
    pty_manager: &PtyManager,
    id: &str,
    initial_data: &[u8],
) -> Result<(), String> {
    stream
        .set_read_timeout(None)
        .map_err(|error| error.to_string())?;
    trace_pty("daemon.input_stream.open", format!("id={id}"));

    forward_daemon_input_stream(stream, initial_data, |data| {
        trace_pty(
            "daemon.input_stream.receive",
            format!("id={id} bytes={}", data.len()),
        );
        pty_manager.write(id, data)
    })?;
    trace_pty("daemon.input_stream.close", format!("id={id}"));
    Ok(())
}

fn stream_daemon_session(
    stream: &mut LocalStream,
    pty_manager: &PtyManager,
    id: &str,
    subscriber_id: String,
) -> Result<(), String> {
    let subscriber_id_for_cleanup = subscriber_id.clone();
    let (receiver, registration_id) = pty_manager.subscribe_registered(id, subscriber_id)?;
    let result = (|| {
        write_daemon_response(
            stream,
            &DaemonResponse::SnapshotSession {
                data: pty_manager.snapshot(id)?,
            },
        )?;

        for data in receiver {
            trace_pty(
                "daemon.subscribe.emit",
                format!("id={id} bytes={}", data.len()),
            );
            write_daemon_response(stream, &DaemonResponse::SessionData { data })?;
        }

        Ok(())
    })();
    let _ = pty_manager.unsubscribe_registration(id, &subscriber_id_for_cleanup, registration_id);
    result
}

fn external_daemon_status(socket_path: &PathBuf) -> DaemonStatus {
    DaemonStatus {
        socket_path: socket_path.to_string_lossy().to_string(),
        reachable: true,
        mode: DaemonMode::ExternalDaemon,
        protocol_version: PROTOCOL_VERSION,
        pid: Some(std::process::id()),
        // Report the build pinned at this daemon's startup, not a fresh read —
        // a same-path rebuild must not let stale code masquerade as current.
        build_id: DAEMON_BUILD_ID
            .get()
            .cloned()
            .unwrap_or_else(current_build_id),
        capabilities: current_capabilities(),
        // Read here (inside the daemon process) so the reported cgroup is the
        // daemon's own, not the app's. This is what the doctor check inspects.
        cgroup: platform_process::current_cgroup(),
        message: "External terminal daemon is reachable.".to_string(),
    }
}

fn write_daemon_response(
    stream: &mut LocalStream,
    response: &DaemonResponse,
) -> Result<(), String> {
    let response = serde_json::to_string(response).map_err(|error| error.to_string())?;
    stream
        .write_all(format!("{response}\n").as_bytes())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    #[test]
    fn managed_transport_old_keeper_refuses_without_retry_or_legacy_launch() {
        use std::io::{Read,Write};
        let dir=std::env::temp_dir().join(format!("tf-managed-ipc-{}",uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();let path=dir.join("keeper.sock");
        let listener=crate::daemon_ipc::bind(&path).unwrap();
        let server=std::thread::spawn(move||{
            let (mut stream,_)=listener.accept().unwrap();let mut frame=String::new();stream.read_to_string(&mut frame).unwrap();
            let frame:serde_json::Value=serde_json::from_str(&frame).unwrap();
            assert_eq!(frame["type"],"ensureManagedAgentSession");assert!(frame.get("command").is_none());
            stream.write_all(br#"{"type":"error","message":"unknown variant ensureManagedAgentSession"}"#).unwrap();
            drop(stream);listener.set_nonblocking(true).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(20));
            assert!(listener.accept().is_err(),"old keeper refusal must never trigger legacy fallback or replay");
        });
        let launch=serde_json::from_value(serde_json::json!({"version":1,"provider":"codex","task":"private inert fixture"})).unwrap();
        let request=super::DaemonRequest::EnsureManagedAgentSession{id:"private".into(),cwd:None,launch,cols:None,rows:None};
        let response=super::send_existing_managed_at(&path,request).unwrap();
        assert!(matches!(response,super::DaemonResponse::Error{..}));server.join().unwrap();
        assert!(super::send_existing_managed_at(&dir.join("missing.sock"),super::DaemonRequest::ListSessions).is_err());
        assert!(!dir.join("missing.sock").exists(),"transport must not create a keeper");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn helper_creation_wire_and_private_socket_refuse_forged_or_unavailable_spawn() {
        use std::io::{BufRead, Write};
        let manager = crate::pty::PtyManager::new();
        let request = serde_json::json!({"type":"spawnPreparedHelper","version":1,"authorityId":"stale",
            "creationRequestId":"request-1","reservationId":"claimed"});
        let parsed: super::DaemonRequest = serde_json::from_value(request.clone()).unwrap();
        assert_eq!(serde_json::to_value(parsed).unwrap(),request);
        let mut forged = request.clone(); forged["command"] = serde_json::json!("claimed shell");
        assert!(serde_json::from_value::<super::DaemonRequest>(forged).is_err());
        let (mut client,mut server) = crate::daemon_ipc::LocalStream::pair().unwrap();
        client.write_all(format!("{request}\n").as_bytes()).unwrap();
        super::handle_daemon_client(&mut server,&std::path::PathBuf::from("/unused-fixture.sock"),&manager).unwrap();
        let mut result = String::new(); std::io::BufReader::new(client).read_line(&mut result).unwrap();
        assert_eq!(serde_json::from_str::<super::DaemonResponse>(&result).unwrap(),
            super::DaemonResponse::Error {message:"admission_authority".into()});
        assert!(manager.list_sessions().is_empty());
    }

    #[test]
    fn admission_v1_wire_is_additive_exact_and_requires_versioned_identity() {
        let requests = [
            r#"{"type":"ownerAdmissionSnapshot","version":1,"callerReceiptRef":"reference"}"#,
            r#"{"type":"reserveOwnerWork","version":1,"callerReceiptRef":"reference","authorityId":"authority","workId":"work","intent":{"kind":"ownerWork","sourceId":"source","sha256":"digest"}}"#,
            r#"{"type":"sessionAdmissionSnapshot","version":1,"id":"terminal-fixture"}"#,
            r#"{"type":"reserveSessionWork","version":1,"id":"terminal-fixture","authorityId":"authority","runtimeRunId":"run","workId":"work"}"#,
            r#"{"type":"settleSessionWork","version":1,"id":"terminal-fixture","authorityId":"authority","runtimeRunId":"run","workId":"work","reservationId":"token"}"#,
            r#"{"type":"closeSessionIfUnchanged","version":1,"id":"terminal-fixture","authorityId":"authority","runtimeRunId":"run","revision":"18446744073709551615","completionToken":"opaque"}"#,
        ];
        for wire in requests {
            let request: super::DaemonRequest = serde_json::from_str(wire).unwrap();
            assert_eq!(serde_json::to_value(request).unwrap(), serde_json::from_str::<serde_json::Value>(wire).unwrap());
        }
        for bad in [
            r#"{"type":"ownerAdmissionSnapshot","version":1,"callerReceiptRef":"reference","ownerId":"claimed"}"#,
            r#"{"type":"ownerAdmissionSnapshot","version":1,"callerReceiptRef":"reference","token":"raw"}"#,
            r#"{"type":"reserveSessionWork","id":"terminal-fixture"}"#,
            r#"{"type":"closeSessionIfUnchanged","version":1,"id":"terminal-fixture","authorityId":"authority","runtimeRunId":"run","revision":0,"completionToken":"opaque"}"#,
        ] { assert!(serde_json::from_str::<super::DaemonRequest>(bad).is_err()); }
    }

    #[test]
    fn admission_socket_handler_returns_explicit_errors_without_live_daemon_or_process() {
        use std::io::{BufRead, Write};
        let manager = crate::pty::PtyManager::new();
        for (wire, expected) in [
            (r#"{"type":"ownerAdmissionSnapshot","version":1,"callerReceiptRef":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}"#, "admission_source_unconfigured"),
            (r#"{"type":"settleOwnerWork","version":1}"#, "admission_evidence_unsupported"),
            (r#"{"type":"sessionAdmissionSnapshot","version":2,"id":"terminal-fixture"}"#, "admission_version"),
            (r#"{"type":"sessionAdmissionSnapshot","version":1,"id":"terminal-fixture"}"#, "admission_run"),
            (r#"{"type":"closeSessionIfUnchanged","version":1,"id":"terminal-fixture","authorityId":"old-authority","runtimeRunId":"run","revision":"0","completionToken":"opaque","automaticCloseEnabled":true}"#, "admission_authority"),
        ] {
            let (mut client, mut server) = crate::daemon_ipc::LocalStream::pair().unwrap();
            client.write_all(format!("{wire}\n").as_bytes()).unwrap();
            super::handle_daemon_client(&mut server, &std::path::PathBuf::from("/unused-fixture.sock"), &manager).unwrap();
            let mut result = String::new();
            std::io::BufReader::new(client).read_line(&mut result).unwrap();
            assert_eq!(serde_json::from_str::<super::DaemonResponse>(&result).unwrap(), super::DaemonResponse::Error { message: expected.into() });
        }
    }

    use serde::Deserialize;
    use std::path::PathBuf;
    use super::{
        current_build_id, current_capabilities, daemon_socket_path, daemon_status,
        daemon_stdio_bridge_argv, embedded_fallback_status, external_daemon_status,
        prepare_socket_dir, read_request_frame, read_request_frame_until, remove_stale_socket,
        should_reuse_running_daemon_with_fresh_request, DaemonMode, DaemonRequest, DaemonResponse,
        DaemonStatus, CAPABILITY_MANAGED_AGENT_EFFORT, DAEMON_STDIO_ARG, PROTOCOL_VERSION,
    };

    /// A socket whose read timeout fires (EAGAIN) a few times before the
    /// request finally arrives, as happens under heavy swap.
    struct SlowArrivalReader {
        timeouts_left: usize,
        data: Vec<u8>,
        position: usize,
    }

    impl std::io::Read for SlowArrivalReader {
        fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
            if self.timeouts_left > 0 {
                self.timeouts_left -= 1;
                return Err(std::io::Error::from_raw_os_error(11));
            }
            let take = (self.data.len() - self.position).min(out.len());
            out[..take].copy_from_slice(&self.data[self.position..self.position + take]);
            self.position += take;
            Ok(take)
        }
    }

    #[test]
    fn request_that_arrives_after_read_timeouts_is_still_served() {
        let request = b"{\"type\":\"listSessions\"}\n".to_vec();
        let mut reader = SlowArrivalReader {
            timeouts_left: 3,
            data: request.clone(),
            position: 0,
        };
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let (buffer, count) = read_request_frame_until(&mut reader, deadline)
            .expect("EAGAIN before the deadline must be retried")
            .expect("request is framed");
        assert_eq!(&buffer[..count], &request[..]);
    }

    #[test]
    fn request_that_never_arrives_gives_up_at_the_deadline() {
        let mut reader = SlowArrivalReader {
            timeouts_left: usize::MAX,
            data: Vec::new(),
            position: 0,
        };
        let deadline = std::time::Instant::now();
        let error = read_request_frame_until(&mut reader, deadline)
            .expect_err("past the deadline the timeout is reported");
        assert!(error.contains("os error 11"), "{error}");
    }

    /// Delivers its payload in small pieces, the way a socket actually does.
    struct ChunkedReader {
        data: Vec<u8>,
        position: usize,
        chunk: usize,
    }

    impl std::io::Read for ChunkedReader {
        fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
            let remaining = self.data.len() - self.position;
            let take = remaining.min(self.chunk).min(out.len());
            out[..take].copy_from_slice(&self.data[self.position..self.position + take]);
            self.position += take;
            Ok(take)
        }
    }

    /// A request bigger than one read buffer must still arrive intact.
    ///
    /// Regression: the handler used a single 8192-byte read, so every larger
    /// request reached the parser truncated. Verified live against the running
    /// daemon on 2026-08-11 — an 8.1KB `writeSession` failed with "EOF while
    /// parsing a string at line 1 column 8192", i.e. pasting more than ~8KB
    /// through the control socket could not work.
    #[test]
    fn a_request_larger_than_one_read_buffer_is_framed_whole() {
        let big = "p".repeat(200_000);
        let request = serde_json::to_vec(&DaemonRequest::WriteSession {
            id: "pane".to_string(),
            data: big.clone(),
        })
        .unwrap();
        assert!(request.len() > 8192, "test payload must exceed the old cap");

        let mut wire = request.clone();
        wire.push(b'\n');
        let mut reader = ChunkedReader {
            data: wire,
            position: 0,
            chunk: 1024,
        };

        let (buffer, count) = read_request_frame(&mut reader)
            .expect("framing must not error")
            .expect("payload is under the ceiling");
        assert_eq!(count, request.len() + 1);

        match serde_json::from_slice::<DaemonRequest>(&buffer[..count]).expect("parses") {
            DaemonRequest::WriteSession { id, data } => {
                assert_eq!(id, "pane");
                assert_eq!(data, big, "payload must survive framing intact");
            }
            other => panic!("wrong request decoded: {other:?}"),
        }
    }

    /// Bytes after the newline belong to the input stream that follows. Framing
    /// may stop as soon as it sees the newline, so those bytes are split between
    /// what was already buffered and what is still unread — but none may be
    /// dropped or duplicated, or the first keystrokes of a pane vanish.
    #[test]
    fn no_typed_bytes_are_lost_at_the_request_boundary() {
        let header = serde_json::to_vec(&DaemonRequest::InputStream {
            id: "pane".to_string(),
        })
        .unwrap();
        let typed = b"already typed";

        // Every chunk size lands the newline in a different place, including
        // exactly on a boundary.
        for chunk in [1_usize, 3, 7, 64, 8192] {
            let mut wire = header.clone();
            wire.push(b'\n');
            wire.extend_from_slice(typed);

            let mut reader = ChunkedReader {
                data: wire,
                position: 0,
                chunk,
            };
            let (buffer, count) = read_request_frame(&mut reader).unwrap().unwrap();
            assert_eq!(count, header.len() + 1, "chunk={chunk}");
            assert!(
                serde_json::from_slice::<DaemonRequest>(&buffer[..count]).is_ok(),
                "header must decode at chunk={chunk}"
            );

            let mut recovered = buffer[count..].to_vec();
            let mut rest = Vec::new();
            std::io::Read::read_to_end(&mut reader, &mut rest).unwrap();
            recovered.extend_from_slice(&rest);
            assert_eq!(
                recovered, typed,
                "typed bytes must be recoverable exactly once at chunk={chunk}"
            );
        }
    }

    #[test]
    fn a_client_that_never_terminates_its_request_is_rejected_not_buffered_forever() {
        let mut reader = ChunkedReader {
            data: vec![b'x'; super::MAX_REQUEST_BYTES + 4096],
            position: 0,
            chunk: 65536,
        };
        assert!(
            read_request_frame(&mut reader).unwrap().is_none(),
            "an unterminated oversized request must be refused"
        );
    }

    /// The daemon must not run on the inherited 1024-fd soft limit.
    ///
    /// It holds one descriptor per PTY plus one per connected client, and the
    /// cockpit opens a fresh control connection per poll. On 2026-08-11 it sat
    /// at exactly 1024 open descriptors, so `accept()` failed for every caller
    /// and even a status probe timed out — which the app reports as "socket is
    /// owned but status is temporarily unavailable", hiding the real cause.
    #[cfg(unix)]
    #[test]
    fn the_daemon_raises_its_open_file_limit_to_the_hard_ceiling() {
        fn current() -> (u64, u64) {
            // SAFETY: getrlimit writes into a fully-initialized struct we own.
            unsafe {
                let mut limit = libc::rlimit {
                    rlim_cur: 0,
                    rlim_max: 0,
                };
                assert_eq!(libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit), 0);
                (limit.rlim_cur, limit.rlim_max)
            }
        }

        let (before_soft, hard) = current();
        if before_soft >= hard {
            // Already at the ceiling; lower it so the call has work to do.
            // SAFETY: same contract, and we restore below.
            unsafe {
                let mut limit = libc::rlimit {
                    rlim_cur: 1024.min(hard),
                    rlim_max: hard,
                };
                assert_eq!(libc::setrlimit(libc::RLIMIT_NOFILE, &mut limit), 0);
            }
        }

        super::raise_open_file_limit();

        let (after_soft, after_hard) = current();
        assert_eq!(
            after_soft, after_hard,
            "the soft limit must be raised to the hard ceiling"
        );
        assert!(
            after_soft > 1024,
            "1024 descriptors is not enough for one PTY per pane plus clients"
        );
    }

    #[test]
    fn prepare_socket_dir_creates_owner_only_dir() {
        use std::os::unix::fs::PermissionsExt;
        let base = std::env::temp_dir().join(format!("tf-sockdir-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let socket_path = base.join("daemon.sock");

        prepare_socket_dir(&socket_path).expect("prepare should succeed for an owned dir");
        let mode = std::fs::metadata(&base).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700, "socket dir must be owner-only");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn prepare_socket_dir_rejects_symlinked_dir() {
        use std::os::unix::fs::symlink;
        let base = std::env::temp_dir().join(format!("tf-socklink-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        let real = base.join("real");
        let link = base.join("link");
        std::fs::create_dir_all(&real).unwrap();
        symlink(&real, &link).unwrap();
        let socket_path = link.join("daemon.sock");

        let result = prepare_socket_dir(&socket_path);
        assert!(result.is_err(), "a symlinked socket dir must be refused");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn live_socket_is_never_unlinked_when_status_is_unavailable() {
        let base = std::env::temp_dir().join(format!("tf-live-socket-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        let socket_path = base.join("daemon.sock");
        let _listener = crate::daemon_ipc::bind(&socket_path).unwrap();

        let result = remove_stale_socket(&socket_path);
        assert!(result.is_err(), "a live socket must block a second daemon");
        assert!(socket_path.exists(), "the live socket must remain in place");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn socket_path_uses_terminal_workspace_dir() {
        let socket_path = daemon_socket_path();
        assert_eq!(
            socket_path.file_name().and_then(|name| name.to_str()),
            Some("daemon.sock")
        );
        assert!(
            socket_path
                .parent()
                .and_then(|parent| parent.file_name())
                .and_then(|name| name.to_str())
                == Some("terminal-workspace")
        );
    }

    #[test]
    fn status_reports_embedded_fallback_when_socket_is_absent() {
        let status = daemon_status();
        assert!(!status.socket_path.is_empty());
        if !status.reachable {
            assert_eq!(status.mode, DaemonMode::EmbeddedFallback);
        }
    }

    #[test]
    fn fallback_status_uses_protocol_version_and_pid_none() {
        let status = embedded_fallback_status(daemon_socket_path(), "missing".to_string());
        assert_eq!(status.mode, DaemonMode::EmbeddedFallback);
        assert_eq!(status.protocol_version, PROTOCOL_VERSION);
        assert_eq!(status.pid, None);
        assert_eq!(status.build_id, current_build_id());
    }

    #[test]
    fn build_id_is_stable_and_carries_protocol_version() {
        let id = current_build_id();
        assert_eq!(id, current_build_id());
        assert!(id.starts_with(&format!("{PROTOCOL_VERSION}:")));
    }

    #[test]
    fn reachable_same_protocol_daemon_is_reused_across_build_id_changes() {
        let status = DaemonStatus {
            socket_path: "/tmp/terminal-workspace/daemon.sock".to_string(),
            reachable: true,
            mode: DaemonMode::ExternalDaemon,
            protocol_version: PROTOCOL_VERSION,
            pid: Some(42),
            build_id: format!("{PROTOCOL_VERSION}:older-dev-build"),
            capabilities: Vec::new(),
            cgroup: None,
            message: "reachable".to_string(),
        };

        assert!(
            should_reuse_running_daemon_with_fresh_request(&status, false),
            "dev rebuilds change build_id, but compatible live daemons must keep owning PTYs"
        );
    }

    #[test]
    fn fresh_daemon_request_reuses_compatible_daemon_instead_of_replacing_pty_owner() {
        let status = DaemonStatus {
            socket_path: "/tmp/terminal-workspace/daemon.sock".to_string(),
            reachable: true,
            mode: DaemonMode::ExternalDaemon,
            protocol_version: PROTOCOL_VERSION,
            pid: Some(42),
            build_id: current_build_id(),
            capabilities: current_capabilities(),
            cgroup: None,
            message: "reachable".to_string(),
        };

        assert!(
            should_reuse_running_daemon_with_fresh_request(&status, true),
            "fresh-daemon requests must not create a second PTY owner"
        );
    }

    #[test]
    fn incompatible_protocol_daemon_is_not_reused() {
        let status = DaemonStatus {
            socket_path: "/tmp/terminal-workspace/daemon.sock".to_string(),
            reachable: true,
            mode: DaemonMode::ExternalDaemon,
            protocol_version: PROTOCOL_VERSION + 1,
            pid: Some(42),
            build_id: format!("{}:future-build", PROTOCOL_VERSION + 1),
            capabilities: Vec::new(),
            cgroup: None,
            message: "reachable".to_string(),
        };

        assert!(!should_reuse_running_daemon_with_fresh_request(
            &status, false
        ));
    }

    #[test]
    fn legacy_daemon_status_without_capabilities_deserializes_and_negotiates_wire_fields() {
        let legacy_json = serde_json::json!({
            "socketPath": "/tmp/terminal-workspace/daemon.sock",
            "reachable": true,
            "mode": "externalDaemon",
            "protocolVersion": PROTOCOL_VERSION,
            "pid": 36201,
            "buildId": "1:1795988201710",
            "message": "External terminal daemon is reachable."
        });
        let legacy: DaemonStatus = serde_json::from_value(legacy_json).expect("legacy status must decode");
        assert!(legacy.capabilities.is_empty());
        assert!(!legacy.supports_capability(CAPABILITY_MANAGED_AGENT_EFFORT));

        let current = external_daemon_status(&PathBuf::from("/tmp/terminal-workspace/daemon.sock"));
        assert!(current.supports_capability(CAPABILITY_MANAGED_AGENT_EFFORT));

        // Simulate a v1 daemon whose ManagedAgentLaunch rejects unknown `effort`.
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct LegacyManagedAgentLaunchV1 {
            #[allow(dead_code)]
            version: u16,
            #[allow(dead_code)]
            provider: String,
            #[allow(dead_code)]
            task: String,
            #[allow(dead_code)]
            model: Option<String>,
            #[allow(dead_code)]
            #[serde(default)]
            resume: Option<String>,
        }

        let launch = crate::pty::ManagedAgentLaunch::with_options(
            "codex",
            "Check income-zen flow",
            Some("gpt-6.2-sol".into()),
            Some("high".into()),
        );
        // Without capability negotiation, v1 strict schema rejects `effort`.
        let raw_value = serde_json::to_value(&launch).expect("serialize launch");
        assert!(serde_json::from_value::<LegacyManagedAgentLaunchV1>(raw_value).is_err());

        // With capability negotiation against a legacy daemon, `effort` is omitted cleanly on the wire.
        let negotiated_legacy = launch.clone().for_daemon_capabilities(&legacy.capabilities);
        assert_eq!(negotiated_legacy.effort, None);
        let legacy_wire = serde_json::to_value(&negotiated_legacy).expect("serialize legacy launch");
        assert!(legacy_wire.get("effort").is_none());
        assert!(
            serde_json::from_value::<LegacyManagedAgentLaunchV1>(legacy_wire).is_ok(),
            "negotiated launch must decode cleanly on an older deny_unknown_fields daemon"
        );

        // With capability negotiation against a current daemon, `effort` is preserved.
        let negotiated_current = launch.for_daemon_capabilities(&current.capabilities);
        assert_eq!(negotiated_current.effort.as_deref(), Some("high"));
    }

    #[test]
    fn daemon_protocol_supports_session_ensure_and_list_requests() {
        let ensure = DaemonRequest::EnsureSession {
            id: Some("session-a".to_string()),
            cwd: Some("/tmp".to_string()),
            command: Some("bash".to_string()),
            cols: Some(80),
            rows: Some(24),
        };
        let serialized = serde_json::to_string(&ensure).expect("serialize ensure request");
        let parsed =
            serde_json::from_str::<DaemonRequest>(&serialized).expect("parse ensure request");
        assert_eq!(parsed, ensure);

        let response = DaemonResponse::EnsureSession {
            id: "session-a".to_string(),
            reused: false,
            cols: Some(120),
            rows: Some(40),
        };
        let serialized_response =
            serde_json::to_string(&response).expect("serialize ensure response");
        let parsed_response =
            serde_json::from_str::<DaemonResponse>(&serialized_response).expect("parse response");
        assert_eq!(parsed_response, response);
    }

    #[test]
    fn daemon_protocol_checked_agent_input_is_exact_and_fail_closed() {
        let value=serde_json::json!({"type":"writeAgentSession","version":1,"id":"pane","runtimeRunId":"run",
            "provider":"codex","sessionId":"00000000-0000-4000-8000-000000000001","pid":42,
            "rootStartTime":"123","providerPid":43,"providerStartTime":"124","data":"inert"});
        let parsed=serde_json::from_value::<DaemonRequest>(value.clone()).unwrap();
        assert_eq!(serde_json::to_value(parsed).unwrap(),value);
        for key in ["rootStartTime","providerStartTime","runtimeRunId"] {
            let mut missing=value.clone();missing.as_object_mut().unwrap().remove(key);
            assert!(serde_json::from_value::<DaemonRequest>(missing).is_err());
        }
        let mut unexpected=value;unexpected["fallback"]=serde_json::json!(true);
        assert!(serde_json::from_value::<DaemonRequest>(unexpected).is_err());
        let bad_launch=serde_json::json!({"version":1,"provider":"codex","task":"inert","command":"bash"});
        assert!(serde_json::from_value::<crate::pty::ManagedAgentLaunch>(bad_launch).is_err());
    }

    #[test]
    fn daemon_protocol_supports_session_control_requests() {
        let requests = [
            DaemonRequest::WriteSession {
                id: "session-a".to_string(),
                data: "hello\n".to_string(),
            },
            DaemonRequest::InputStream {
                id: "session-a".to_string(),
            },
            DaemonRequest::ResizeSession {
                id: "session-a".to_string(),
                cols: 120,
                rows: 40,
            },
            DaemonRequest::SnapshotSession {
                id: "session-a".to_string(),
            },
            DaemonRequest::ReadSession {
                id: "session-a".to_string(),
                offset: 0,
            },
            DaemonRequest::SubscribeSession {
                id: "session-a".to_string(),
                subscriber_id: "subscriber-a".to_string(),
            },
            DaemonRequest::UnsubscribeSession {
                id: "session-a".to_string(),
                subscriber_id: "subscriber-a".to_string(),
            },
            DaemonRequest::GetSessionCwd {
                id: "session-a".to_string(),
            },
            DaemonRequest::KillSession {
                id: "session-a".to_string(),
                user_requested: true,
            },
        ];

        for request in requests {
            let serialized = serde_json::to_string(&request).expect("serialize control request");
            let parsed =
                serde_json::from_str::<DaemonRequest>(&serialized).expect("parse control request");
            assert_eq!(parsed, request);
        }

        let response = DaemonResponse::SnapshotSession {
            data: "hello\n".to_string(),
        };
        let serialized_response = serde_json::to_string(&response).expect("serialize response");
        let parsed_response =
            serde_json::from_str::<DaemonResponse>(&serialized_response).expect("parse response");
        assert_eq!(parsed_response, response);

        let read_response = DaemonResponse::ReadSession(crate::pty::PtyOutputChunk {
            data: "hello\n".to_string(),
            base_offset: 0,
            next_offset: 6,
        });
        let serialized_read_response =
            serde_json::to_string(&read_response).expect("serialize read response");
        let parsed_read_response =
            serde_json::from_str::<DaemonResponse>(&serialized_read_response)
                .expect("parse read response");
        assert_eq!(parsed_read_response, read_response);

        let legacy = r#"{"type":"killSession","id":"legacy-session"}"#;
        let parsed_legacy = serde_json::from_str::<DaemonRequest>(legacy)
            .expect("legacy kill request remains decodable");
        assert_eq!(
            parsed_legacy,
            DaemonRequest::KillSession {
                id: "legacy-session".to_string(),
                user_requested: false,
            }
        );
    }

    #[test]
    fn daemon_stdio_bridge_argv_targets_stable_session_id() {
        let argv =
            daemon_stdio_bridge_argv("terminal-tab-pane", Some("/tmp"), Some("echo bridge-ready"))
                .expect("bridge argv");

        assert!(argv.iter().any(|arg| arg == DAEMON_STDIO_ARG));
        assert!(argv
            .windows(2)
            .any(|pair| pair == ["--id", "terminal-tab-pane"]));
        assert!(argv.windows(2).any(|pair| pair == ["--cwd", "/tmp"]));
        assert!(argv
            .windows(2)
            .any(|pair| pair == ["--command", "echo bridge-ready"]));
    }
}

//! Daemon session, handoff, and lifecycle Tauri commands.

use crate::commands::{
    AgentRecoveryManifestPayload, PtyEnsureResult, PtyStreamEvent,
};
use crate::daemon::{
    daemon_ensure_running as current_daemon_ensure_running, daemon_socket_path,
    daemon_status as current_daemon_status, send_daemon_request, DaemonRequest, DaemonResponse,
    DaemonStatus,
};
use crate::daemon_ipc;
use crate::pty::{
    AgentRecoveryManifestUpdate, PtyOutputChunk, PtySessionEvent, PtySessionSummary,
};
use std::io::{BufRead, BufReader, Write};
use std::net::Shutdown;
use tauri::ipc::Channel;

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

#[allow(dead_code)]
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
        let launch = launch.for_daemon_capabilities(&current_daemon_status().capabilities);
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

#[tauri::command]
pub fn daemon_kill_session(id: String, user_requested: Option<bool>) -> Result<(), String> {
    match send_daemon_request(DaemonRequest::KillSession {
        id,
        user_requested: user_requested.unwrap_or(false),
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


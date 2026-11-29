//! Direct in-process PTY fallback Tauri commands.

use crate::commands::PtyEnsureResult;
use crate::daemon::{send_daemon_request, DaemonRequest, DaemonResponse};
use crate::pty::PtyManager;
use tauri::State;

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


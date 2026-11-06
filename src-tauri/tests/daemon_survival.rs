use std::fs;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use terminal_workspace_lib::daemon::{
    daemon_ensure_running, daemon_socket_path, send_daemon_request, DaemonRequest, DaemonResponse,
    DAEMON_ARG,
};

/// These tests set process-wide XDG variables to point at their private daemon, so they must not overlap.
static ENV_LOCK: Mutex<()> = Mutex::new(());

fn unique_temp_dir(name: &str) -> std::path::PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("clock before unix epoch")
        .as_millis();
    let base = std::env::var_os("TERMFLEET_TEST_TMPDIR")
        .map(std::path::PathBuf::from)
        .or_else(|| {
            if cfg!(unix) {
                Some(std::path::PathBuf::from("/tmp"))
            } else {
                std::env::temp_dir().into()
            }
        })
        .expect("test temp root");
    base.join(format!("{name}-{}-{nonce}", std::process::id()))
}

fn start_private_daemon(run_dir: &std::path::Path, data_dir: &std::path::Path) -> Child {
    let app_bin = env!("CARGO_BIN_EXE_terminal-workspace");
    Command::new(app_bin)
        .arg(DAEMON_ARG)
        .env("XDG_RUNTIME_DIR", run_dir)
        .env("XDG_DATA_HOME", data_dir)
        .spawn()
        .expect("spawn private daemon")
}

fn wait_for_daemon() -> terminal_workspace_lib::daemon::DaemonStatus {
    for _ in 0..80 {
        let status = daemon_ensure_running();
        if status.reachable {
            return status;
        }
        thread::sleep(Duration::from_millis(50));
    }
    panic!("private daemon did not become reachable");
}

fn list_session_pid(id: &str) -> u32 {
    match send_daemon_request(DaemonRequest::ListSessions).expect("list sessions") {
        DaemonResponse::ListSessions { sessions } => sessions
            .into_iter()
            .find(|session| session.id == id)
            .and_then(|session| session.pid)
            .expect("session pid"),
        response => panic!("unexpected list response: {response:?}"),
    }
}

#[test]
fn ensure_running_preserves_live_daemon_processes_across_build_id_mismatch() {
    let _env = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let temp = unique_temp_dir("tw-daemon-survival");
    let run_dir = temp.join("run");
    let data_dir = temp.join("data");
    fs::create_dir_all(&run_dir).expect("create run dir");
    fs::create_dir_all(&data_dir).expect("create data dir");

    std::env::set_var("XDG_RUNTIME_DIR", &run_dir);
    std::env::set_var("XDG_DATA_HOME", &data_dir);
    std::env::remove_var("TERMINAL_WORKSPACE_FRESH_DAEMON");

    let mut daemon = start_private_daemon(&run_dir, &data_dir);
    let session_id = "survival-build-mismatch";

    let result = std::panic::catch_unwind(|| {
        let initial_status = wait_for_daemon();
        let daemon_pid = initial_status.pid.expect("daemon pid");

        match send_daemon_request(DaemonRequest::EnsureSession {
            id: Some(session_id.to_string()),
            cwd: Some("/tmp".to_string()),
            command: Some("sh -lc 'echo SURVIVAL_READY; while true; do sleep 1; done'".to_string()),
            cols: Some(80),
            rows: Some(24),
        })
        .expect("ensure long-running session")
        {
            DaemonResponse::EnsureSession { .. } => {}
            response => panic!("unexpected ensure response: {response:?}"),
        }

        let child_pid = list_session_pid(session_id);

        // This call runs from the integration-test binary, whose current_build_id
        // differs from the app binary that launched the daemon. That mismatch used
        // to trigger daemon replacement and kill the daemon-owned child process.
        let ensured_status = daemon_ensure_running();
        assert_eq!(ensured_status.pid, Some(daemon_pid));
        assert_eq!(list_session_pid(session_id), child_pid);

        let socket_path = daemon_socket_path();
        assert!(socket_path.starts_with(&run_dir));
    });

    let _ = daemon.kill();
    let _ = daemon.wait();
    let _ = fs::remove_dir_all(&temp);

    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}

/// 6 Nov: a refused managed launch (the standing Claude owner-approval rule) used to drop the connection without any reply,
/// so the caller could only say "managed reply unverified; reconcile without retry" and the real reason was lost. Every
/// failed request must come back as a readable error from the service.
#[test]
fn a_refused_managed_launch_comes_back_as_a_readable_error_not_a_dropped_connection() {
    let _env = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let temp = unique_temp_dir("tw-managed-refusal");
    let run_dir = temp.join("run");
    let data_dir = temp.join("data");
    fs::create_dir_all(&run_dir).expect("create run dir");
    fs::create_dir_all(&data_dir).expect("create data dir");

    std::env::set_var("XDG_RUNTIME_DIR", &run_dir);
    std::env::set_var("XDG_DATA_HOME", &data_dir);
    std::env::remove_var("TERMINAL_WORKSPACE_FRESH_DAEMON");

    let mut daemon = start_private_daemon(&run_dir, &data_dir);
    let result = std::panic::catch_unwind(|| {
        wait_for_daemon();
        let request: DaemonRequest = serde_json::from_value(serde_json::json!({
            "type": "ensureManagedAgentSession",
            "id": "refused-claude-launch",
            "launch": { "version": 1, "provider": "claude", "task": "private refusal fixture" }
        }))
        .expect("build managed launch request");
        match send_daemon_request(request) {
            Ok(DaemonResponse::Error { message }) => {
                assert!(message.contains("Claude launch denied"), "the real reason must reach the caller: {message}");
            }
            other => panic!("a refused launch must come back as a readable error response, got {other:?}"),
        }
    });

    let _ = daemon.kill();
    let _ = daemon.wait();
    let _ = fs::remove_dir_all(&temp);

    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}

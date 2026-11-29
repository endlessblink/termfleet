//! S2.123 — Native bridge to the project board's helper lifecycle contract
//! (`~/.local/share/master-plan/board/door.mjs helper start|finish`, D23).
//!
//! Guarantees:
//!   1. Every helper started by TermFleet claims on the project board bound to
//!      ITS OWN session id, never the starter's inherited session id.
//!   2. Child helper processes never inherit `CLAUDE_CODE_SESSION_ID` or
//!      `CODEX_THREAD_ID` from their starter; they receive `MASTER_PLAN_SESSION`
//!      set to the helper's own session id.
//!   3. Releasing a helper claim requires a verified `HelperFinishReceipt` with
//!      `run_ended == true`, a non-empty `result_ref`, and a 64-char sha256 hex
//!      `result_digest` (matching `tools/master-plan-board/helper-lifecycle.mjs`).
//!   4. Fail-open when `MASTER_PLAN_GATE=off` or the board CLI is absent.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HelperStartClaim {
    pub request: String,
    pub owner: String,
    pub task: Option<String>,
    pub session: String,
    pub cwd: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HelperFinishReceipt {
    pub request: String,
    pub session: String,
    pub result_ref: String,
    pub result_digest: String,
    pub run_ended: bool,
    pub cwd: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BoardLifecycleOutcome {
    Applied(String),
    SkippedOff,
    SkippedNoDoor,
    FailedOpen(String),
}

pub fn default_board_door_path() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".local/share/master-plan/board/door.mjs"))
}

fn valid_id(value: &str) -> bool {
    if value.is_empty() || value.len() > 200 {
        return false;
    }
    let mut chars = value.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    first.is_ascii_alphanumeric()
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-'))
}

fn valid_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn validate_start_claim(
    claim: &HelperStartClaim,
    starter_session: Option<&str>,
) -> Result<(), String> {
    if !valid_id(&claim.request) {
        return Err("helper_board_invalid_request_id".into());
    }
    if claim.owner.trim().is_empty() || claim.owner.len() > 120 {
        return Err("helper_board_invalid_owner".into());
    }
    if !valid_id(&claim.session) {
        return Err("helper_board_invalid_helper_session".into());
    }
    if let Some(starter) = starter_session.filter(|s| !s.trim().is_empty()) {
        if starter == claim.session {
            return Err("helper_board_session_matches_starter; helper must bind its own session".into());
        }
    }
    Ok(())
}

pub fn validate_finish_receipt(receipt: &HelperFinishReceipt) -> Result<(), String> {
    if !valid_id(&receipt.request) || !valid_id(&receipt.session) {
        return Err("helper_board_invalid_finish_identity".into());
    }
    if !receipt.run_ended {
        return Err("helper_board_run_not_ended; D23 refuses release before run ends".into());
    }
    if receipt.result_ref.trim().is_empty() || receipt.result_ref.len() > 2048 {
        return Err("helper_board_missing_result_ref; D23 requires durable result reference".into());
    }
    if !valid_sha256_hex(&receipt.result_digest) {
        return Err("helper_board_invalid_result_digest; D23 requires 64-hex sha256 digest".into());
    }
    Ok(())
}

/// Environment sanitisation for a helper child process so it never inherits its
/// starter's Claude/Codex/board session markers.
pub fn helper_child_env_overrides(helper_session: &str) -> (&'static [&'static str], (&'static str, String)) {
    (
        &["CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "MASTER_PLAN_SESSION"],
        ("MASTER_PLAN_SESSION", helper_session.to_owned()),
    )
}

fn gate_is_off() -> bool {
    if std::env::var("MASTER_PLAN_GATE").ok().as_deref() == Some("off") {
        return true;
    }
    dirs::home_dir()
        .map(|h| h.join(".config/master-plan/gate.off").exists())
        .unwrap_or(false)
}

pub fn invoke_board_helper_start(
    door_path: &Path,
    claim: &HelperStartClaim,
    starter_session: Option<&str>,
) -> Result<BoardLifecycleOutcome, String> {
    validate_start_claim(claim, starter_session)?;
    if gate_is_off() {
        return Ok(BoardLifecycleOutcome::SkippedOff);
    }
    if !door_path.is_file() {
        return Ok(BoardLifecycleOutcome::SkippedNoDoor);
    }
    let (strip_vars, (set_key, set_val)) = helper_child_env_overrides(&claim.session);
    let mut cmd = Command::new("node");
    cmd.arg(door_path)
        .arg("helper")
        .arg("start")
        .arg("--request")
        .arg(&claim.request)
        .arg("--owner")
        .arg(&claim.owner)
        .current_dir(&claim.cwd);
    if let Some(task) = claim.task.as_deref().filter(|t| !t.trim().is_empty()) {
        cmd.arg("--task").arg(task);
    }
    for var in strip_vars {
        cmd.env_remove(var);
    }
    cmd.env(set_key, set_val);

    match cmd.output() {
        Ok(out) if out.status.success() => Ok(BoardLifecycleOutcome::Applied(
            String::from_utf8_lossy(&out.stdout).trim().to_owned(),
        )),
        Ok(out) => {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_owned();
            if out.status.code() == Some(3) {
                Err(if err.is_empty() {
                    "helper_board_claim_refused".into()
                } else {
                    err
                })
            } else {
                Ok(BoardLifecycleOutcome::FailedOpen(err))
            }
        }
        Err(error) => Ok(BoardLifecycleOutcome::FailedOpen(error.to_string())),
    }
}

pub fn invoke_board_helper_finish(
    door_path: &Path,
    receipt: &HelperFinishReceipt,
) -> Result<BoardLifecycleOutcome, String> {
    validate_finish_receipt(receipt)?;
    if gate_is_off() {
        return Ok(BoardLifecycleOutcome::SkippedOff);
    }
    if !door_path.is_file() {
        return Ok(BoardLifecycleOutcome::SkippedNoDoor);
    }
    let (strip_vars, (set_key, set_val)) = helper_child_env_overrides(&receipt.session);
    let payload = serde_json::json!({
        "session": receipt.session,
        "resultRef": receipt.result_ref,
        "resultDigest": receipt.result_digest,
        "runEnded": receipt.run_ended,
    })
    .to_string();
    let mut cmd = Command::new("node");
    cmd.arg(door_path)
        .arg("helper")
        .arg("finish")
        .arg("--request")
        .arg(&receipt.request)
        .current_dir(&receipt.cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for var in strip_vars {
        cmd.env_remove(var);
    }
    cmd.env(set_key, set_val);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(error) => return Ok(BoardLifecycleOutcome::FailedOpen(error.to_string())),
    };
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(payload.as_bytes());
    }
    match child.wait_with_output() {
        Ok(out) if out.status.success() => Ok(BoardLifecycleOutcome::Applied(
            String::from_utf8_lossy(&out.stdout).trim().to_owned(),
        )),
        Ok(out) => {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_owned();
            if out.status.code() == Some(3) {
                Err(if err.is_empty() {
                    "helper_board_finish_refused".into()
                } else {
                    err
                })
            } else {
                Ok(BoardLifecycleOutcome::FailedOpen(err))
            }
        }
        Err(error) => Ok(BoardLifecycleOutcome::FailedOpen(error.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_claim_refuses_inheriting_starter_session() {
        let claim = HelperStartClaim {
            request: "req-1".into(),
            owner: "codex helper".into(),
            task: Some("S2.123".into()),
            session: "starter-sess-1".into(),
            cwd: PathBuf::from("/tmp"),
        };
        let err = validate_start_claim(&claim, Some("starter-sess-1")).unwrap_err();
        assert!(err.contains("helper_board_session_matches_starter"));

        let ok_claim = HelperStartClaim {
            session: "helper-sess-2".into(),
            ..claim
        };
        assert!(validate_start_claim(&ok_claim, Some("starter-sess-1")).is_ok());
    }

    #[test]
    fn finish_receipt_enforces_d23_run_ended_and_sha256_digest() {
        let valid_digest = "a".repeat(64);
        let base = HelperFinishReceipt {
            request: "req-1".into(),
            session: "helper-sess-2".into(),
            result_ref: "chat:92e6640f5c55:row-42".into(),
            result_digest: valid_digest.clone(),
            run_ended: true,
            cwd: PathBuf::from("/tmp"),
        };
        assert!(validate_finish_receipt(&base).is_ok());

        let not_ended = HelperFinishReceipt {
            run_ended: false,
            ..base.clone()
        };
        assert!(validate_finish_receipt(&not_ended)
            .unwrap_err()
            .contains("helper_board_run_not_ended"));

        let bad_digest = HelperFinishReceipt {
            result_digest: "not-a-sha256".into(),
            ..base.clone()
        };
        assert!(validate_finish_receipt(&bad_digest)
            .unwrap_err()
            .contains("helper_board_invalid_result_digest"));

        let missing_ref = HelperFinishReceipt {
            result_ref: "   ".into(),
            ..base
        };
        assert!(validate_finish_receipt(&missing_ref)
            .unwrap_err()
            .contains("helper_board_missing_result_ref"));
    }

    #[test]
    fn child_env_strips_starter_markers_and_binds_helper_session() {
        let (stripped, (k, v)) = helper_child_env_overrides("helper-own-99");
        assert!(stripped.contains(&"CLAUDE_CODE_SESSION_ID"));
        assert!(stripped.contains(&"CODEX_THREAD_ID"));
        assert!(stripped.contains(&"MASTER_PLAN_SESSION"));
        assert_eq!(k, "MASTER_PLAN_SESSION");
        assert_eq!(v, "helper-own-99");
    }

    #[test]
    fn invokes_installed_board_helper_start_and_finish_in_throwaway_repo() {
        let Some(door) = default_board_door_path().filter(|p| p.is_file()) else {
            return;
        };
        if gate_is_off() {
            return;
        }
        let tmp = std::env::temp_dir().join(format!("tf-board-helper-e2e-{}", uuid::Uuid::new_v4()));
        let repo = tmp.join("repo");
        std::fs::create_dir_all(&repo).unwrap();
        let git_ok = Command::new("git")
            .args(["init", "-q"])
            .current_dir(&repo)
            .status()
            .is_ok_and(|s| s.success());
        if !git_ok {
            let _ = std::fs::remove_dir_all(&tmp);
            return;
        }
        let claim = HelperStartClaim {
            request: "req-e2e-1".into(),
            owner: "termfleet-codex helper".into(),
            task: Some("S2.123".into()),
            session: "helper-e2e-sess-1".into(),
            cwd: repo.clone(),
        };
        let started = invoke_board_helper_start(&door, &claim, Some("starter-sess-0"))
            .expect("helper start must succeed with own session");
        assert!(matches!(started, BoardLifecycleOutcome::Applied(_)), "got {started:?}");

        let receipt = HelperFinishReceipt {
            request: "req-e2e-1".into(),
            session: "helper-e2e-sess-1".into(),
            result_ref: "chat:test:row-1".into(),
            result_digest: "b".repeat(64),
            run_ended: true,
            cwd: repo.clone(),
        };
        let finished = invoke_board_helper_finish(&door, &receipt)
            .expect("helper finish must succeed with valid D23 receipt");
        assert!(matches!(finished, BoardLifecycleOutcome::Applied(_)), "got {finished:?}");
        let _ = std::fs::remove_dir_all(&tmp);
    }
}

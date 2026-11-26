//! Cooperative launch protection. Arbitrary shell programs and same-user
//! credential access require OS isolation; recognizing argv is not that boundary.
use std::path::Path;
use std::io::Write;

fn is_claude_command(command: &str) -> bool {
    for token in command.split_whitespace() {
        let token = token.trim_matches(|ch| ch == '\'' || ch == '"');
        if matches!(token, "exec" | "env" | "command" | "--") || token.contains('=') {
            continue;
        }
        return Path::new(token).file_name().is_some_and(|name| name == "claude");
    }
    false
}

/// Noam's standing rule (R-25659, 9 Nov, answered "Allow resume only" on a button): the service may resume a Claude
/// conversation that was live when it stopped. It never allows a new Claude start. The rule is a file the owner's
/// grant creates: provider-policy/owner-rules.json with {"claudeResumeLiveAgents": true}.
fn owner_allows_resume(root: &Path) -> bool {
    std::fs::read_to_string(root.join("provider-policy/owner-rules.json")).ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|rules| rules.get("claudeResumeLiveAgents").and_then(|v| v.as_bool()))
        .unwrap_or(false)
}

/// Noam's rule of 12 Nov 2026 (button answer "Yes, below the limit", R-27345): agents and services may start a new
/// Claude helper while his usage is below the limit. Before it, the start command's gate allowed a helper and this
/// service then refused it (11 of 11 on 11 Nov, 4 of 4 on 12 Nov), so every agent-started task fell to Codex.
/// The rule is a file his answer creates: provider-policy/owner-rules.json with {"claudeNewHelpersBelowLimit": true}.
/// Proposed with the send door (26 Nov; needs Noam's own answer before it exists): the service may resume a Claude helper's
/// conversation after that helper finished, in its own card, to continue the same work. It never allows a new Claude start.
/// The rule is a file his answer creates: provider-policy/owner-rules.json with {"claudeResumeFinishedHelpers": true}.
fn owner_allows_finished_resume(root: &Path) -> bool {
    std::fs::read_to_string(root.join("provider-policy/owner-rules.json")).ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|rules| rules.get("claudeResumeFinishedHelpers").and_then(|v| v.as_bool()))
        .unwrap_or(false)
}

fn owner_allows_new_helpers(root: &Path) -> bool {
    std::fs::read_to_string(root.join("provider-policy/owner-rules.json")).ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|rules| rules.get("claudeNewHelpersBelowLimit").and_then(|v| v.as_bool()))
        .unwrap_or(false)
}

/// How long a start the start command allowed stays usable here. The app takes a helper request within seconds.
const PERMIT_WINDOW_MS: u64 = 120_000;
static PERMITS: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn tail(path: &Path, bytes: u64) -> String {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut file) = std::fs::File::open(path) else { return String::new() };
    let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    if file.seek(SeekFrom::Start(len.saturating_sub(bytes))).is_err() { return String::new(); }
    let mut buffer = Vec::new();
    if file.read_to_end(&mut buffer).is_err() { return String::new(); }
    String::from_utf8_lossy(&buffer).into_owned()
}

/// Usage is judged in one place: the start command's gate (scripts/lib/provider-launch-policy.mjs), which writes each
/// helper start it allows into the same audit file. This service does not judge usage a second time. It lets one new
/// start through for one such record made in the last two minutes, and never for the same record twice.
fn take_helper_permit(root: &Path, now_ms: u64) -> Option<String> {
    use std::os::unix::fs::OpenOptionsExt;
    let _guard = PERMITS.lock().ok()?;
    let dir = root.join("provider-policy");
    let used = tail(&dir.join("used-permits.jsonl"), 256 * 1024);
    let audit = tail(&dir.join("audit.jsonl"), 64 * 1024);
    let id = audit.lines().rev()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .find_map(|entry| {
            let text = |key: &str| entry.get(key).and_then(|value| value.as_str()).map(str::to_owned);
            let at = entry.get("at").and_then(|value| value.as_u64())?;
            let id = text("id")?;
            (text("provider").as_deref() == Some("claude") && text("outcome").as_deref() == Some("allowed")
                && text("surface").as_deref() == Some("child-spawn")
                && at <= now_ms.saturating_add(5_000) && now_ms.saturating_sub(at) <= PERMIT_WINDOW_MS
                && uuid::Uuid::parse_str(&id).is_ok() && !used.contains(&id)).then_some(id)
        })?;
    let mut file = std::fs::OpenOptions::new().create(true).append(true).mode(0o600)
        .open(dir.join("used-permits.jsonl")).ok()?;
    file.write_all(format!("{}\n", serde_json::json!({"id": id, "at": now_ms})).as_bytes()).ok()?;
    file.sync_all().ok()?;
    Some(id)
}

fn record_allowed_helper(root: &Path, now_ms: u64, permit: &str) -> std::io::Result<()> {
    use std::os::unix::fs::OpenOptionsExt;
    let mut file = std::fs::OpenOptions::new().create(true).append(true).mode(0o600)
        .open(root.join("provider-policy/audit.jsonl"))?;
    let entry = serde_json::json!({"version":1,"at":now_ms,"provider":"claude","outcome":"allowed",
        "reason":"owner-rule-new-helper","surface":"daemon-spawn","pid":std::process::id(),"permit":permit});
    file.write_all(format!("{entry}\n").as_bytes())?;
    file.sync_all()
}

pub fn check_command(command: Option<&str>, root: &Path, reviving_live_agent: bool) -> Result<(), String> {
    if !command.is_some_and(is_claude_command) { return Ok(()); }
    let resume = command.is_some_and(|c| c.split_whitespace().any(|t| t == "--resume"));
    if reviving_live_agent && resume && owner_allows_resume(root) { return Ok(()); }
    if !reviving_live_agent && resume && owner_allows_finished_resume(root) { return Ok(()); }
    if !reviving_live_agent && !resume && owner_allows_new_helpers(root) {
        let now_ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_millis() as u64).unwrap_or(0);
        // An allowed start that cannot be written down is not allowed.
        if let Some(permit) = take_helper_permit(root, now_ms) {
            if record_allowed_helper(root, now_ms, &permit).is_ok() { return Ok(()); }
        }
    }
    let audit = || -> std::io::Result<()> {
        use std::os::unix::fs::OpenOptionsExt;
        let dir = root.join("provider-policy");
        std::fs::create_dir_all(&dir)?;
        let mut file = std::fs::OpenOptions::new().create(true).append(true).mode(0o600)
            .open(dir.join("audit.jsonl"))?;
        let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map_err(std::io::Error::other)?.as_millis();
        let entry = serde_json::json!({"version":1,"at":at as u64,"provider":"claude",
            "outcome":"denied","reason":"owner-approval-required","surface":"daemon-spawn",
            "pid":std::process::id(),"standingRule":"owner-approval-required"});
        file.write_all(format!("{entry}\n").as_bytes())?;
        file.sync_all()?;
        std::fs::File::open(&dir)?.sync_all()?;
        std::fs::File::open(root)?.sync_all()
    };
    let reason = if audit().is_ok() { "owner-approval-required" } else { "audit-unavailable" };
    Err(format!("Claude launch denied: {reason}. Existing sessions are preserved; agent flags are not owner approval."))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn known_claude_launch_and_resume_forms_are_recognized() {
        for command in ["claude", "claude --resume abc", "exec claude --resume abc",
            "/opt/claude --model sonnet", "'/opt/claude' --resume abc", "env X=1 claude"] {
            assert!(is_claude_command(command), "{command}");
        }
        for command in ["codex exec 'use claude'", "bash", "echo claude", "opencode"] {
            assert!(!is_claude_command(command), "{command}");
        }
    }
    #[test]
    fn a_finished_claude_helper_resume_is_denied_until_his_own_rule_allows_it() {
        // Send door (26 Nov): his rule R-25659 is unchanged; continuing a finished Claude helper is a separate permission, off.
        let root = std::env::temp_dir().join(format!("tf-provider-policy-{}", uuid::Uuid::new_v4()));
        assert!(check_command(Some("claude --resume"), &root, false).is_err(), "no rule file: denied");
        std::fs::create_dir_all(root.join("provider-policy")).unwrap();
        std::fs::write(root.join("provider-policy/owner-rules.json"), r#"{"claudeResumeLiveAgents":true}"#).unwrap();
        assert!(check_command(Some("claude --resume"), &root, false).is_err(), "his revive rule does not cover a finished helper");
        assert!(check_command(Some("claude --resume"), &root, true).is_ok(), "his revive rule still revives a live agent after a restart");
        std::fs::write(root.join("provider-policy/owner-rules.json"), r#"{"claudeResumeFinishedHelpers":true}"#).unwrap();
        assert!(check_command(Some("claude --resume"), &root, false).is_ok());
        assert!(check_command(Some("claude"), &root, false).is_err(), "never a new Claude start");
        let _ = std::fs::remove_dir_all(root);
    }
    #[test]
    fn denial_is_audited_and_non_claude_needs_no_storage() {
        let root = std::env::temp_dir().join(format!("tf-provider-policy-{}", uuid::Uuid::new_v4()));
        check_command(Some("codex"), &root, false).unwrap();
        assert!(!root.exists());
        assert!(check_command(Some("claude --resume abc"), &root, false).unwrap_err().contains("Claude launch denied"));
        let audit = std::fs::read_to_string(root.join("provider-policy/audit.jsonl")).unwrap();
        assert!(audit.contains("daemon-spawn"));
        assert!(!audit.contains("abc"));
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn owner_rule_lets_only_a_revival_resume_through() {
        let root = std::env::temp_dir().join(format!("tf-provider-policy-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("provider-policy")).unwrap();
        // No rule: even a revival resume is denied.
        assert!(check_command(Some("claude --resume abc"), &root, true).is_err());
        std::fs::write(root.join("provider-policy/owner-rules.json"), r#"{"claudeResumeLiveAgents":true}"#).unwrap();
        assert!(check_command(Some("claude --resume abc"), &root, true).is_ok());
        // A new start, or a resume outside revival, stays denied.
        assert!(check_command(Some("claude 'do a thing'"), &root, true).is_err());
        assert!(check_command(Some("claude --resume abc"), &root, false).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
    fn now_ms() -> u64 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64
    }
    fn policy_root(rule: bool) -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!("tf-provider-policy-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("provider-policy")).unwrap();
        if rule { std::fs::write(root.join("provider-policy/owner-rules.json"), r#"{"claudeNewHelpersBelowLimit":true}"#).unwrap(); }
        root
    }
    fn allow(root: &Path, at: u64, surface: &str, outcome: &str) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        let entry = serde_json::json!({"version":1,"id":id,"at":at,"provider":"claude","outcome":outcome,"surface":surface});
        let mut file = std::fs::OpenOptions::new().create(true).append(true).open(root.join("provider-policy/audit.jsonl")).unwrap();
        file.write_all(format!("{entry}\n").as_bytes()).unwrap();
        id
    }
    #[test]
    fn a_new_helper_the_start_command_allowed_starts_once_under_his_rule() {
        let root = policy_root(true);
        let permit = allow(&root, now_ms(), "child-spawn", "allowed");
        assert!(check_command(Some("claude"), &root, false).is_ok());
        let audit = std::fs::read_to_string(root.join("provider-policy/audit.jsonl")).unwrap();
        assert!(audit.contains("owner-rule-new-helper") && audit.contains(&permit));
        // The same record never starts a second helper.
        assert!(check_command(Some("claude"), &root, false).unwrap_err().contains("owner-approval-required"));
        // Two allowed starts are two helpers.
        allow(&root, now_ms(), "child-spawn", "allowed");
        allow(&root, now_ms(), "child-spawn", "allowed");
        assert!(check_command(Some("claude --model sonnet 'task'"), &root, false).is_ok());
        assert!(check_command(Some("claude"), &root, false).is_ok());
        assert!(check_command(Some("claude"), &root, false).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn without_his_rule_or_a_fresh_allowed_start_a_new_claude_stays_refused() {
        // An allowed start, but he has not given the rule.
        let root = policy_root(false);
        allow(&root, now_ms(), "child-spawn", "allowed");
        assert!(check_command(Some("claude"), &root, false).is_err());
        std::fs::remove_dir_all(root).unwrap();
        // The rule, but nothing allowed by the start command.
        let root = policy_root(true);
        assert!(check_command(Some("claude"), &root, false).is_err());
        // Too old, refused by the start command, or allowed for something that is not a helper start.
        allow(&root, now_ms() - PERMIT_WINDOW_MS - 1_000, "child-spawn", "allowed");
        allow(&root, now_ms(), "child-spawn", "denied");
        allow(&root, now_ms(), "bot-brain", "allowed");
        allow(&root, now_ms() + 60_000, "child-spawn", "allowed");
        assert!(check_command(Some("claude"), &root, false).is_err());
        // A resume is not a new helper: a fresh allowed start does not open it.
        allow(&root, now_ms(), "child-spawn", "allowed");
        assert!(check_command(Some("claude --resume abc"), &root, false).is_err());
        assert!(check_command(Some("claude"), &root, true).is_err());
        assert!(check_command(Some("claude"), &root, false).is_ok());
        std::fs::remove_dir_all(root).unwrap();
    }
}

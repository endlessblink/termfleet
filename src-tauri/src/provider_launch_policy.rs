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

pub fn check_command(command: Option<&str>, root: &Path, reviving_live_agent: bool) -> Result<(), String> {
    if !command.is_some_and(is_claude_command) { return Ok(()); }
    if reviving_live_agent && command.is_some_and(|c| c.split_whitespace().any(|t| t == "--resume")) && owner_allows_resume(root) { return Ok(()); }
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
}

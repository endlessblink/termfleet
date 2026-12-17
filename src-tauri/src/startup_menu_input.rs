//! S2.106 — Narrow, fail-closed native input boundary for pre-conversation
//! agent startup menus ("Hooks need review", "trust this folder").
//!
//! Ordinary terminal input (`WriteSession`) is never a fallback for managed
//! agents, and `WriteAgentSession` requires an established conversation UUID.
//! This boundary bridges ONLY the pre-conversation startup window:
//!   1. The terminal was started by TermFleet as a managed agent (launch provenance).
//!   2. The provider process has NOT opened a conversation file yet.
//!   3. The live VT snapshot currently shows a recognised startup menu matching `menu_kind`.
//!   4. The payload is a single narrow menu navigation/choice key (never arbitrary text).

use serde::{Deserialize, Serialize};
#[cfg(target_os = "linux")]
use std::fs;
#[cfg(target_os = "linux")]
use std::fs::File;
#[cfg(target_os = "linux")]
use std::io::Read;
#[cfg(target_os = "linux")]
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StartupMenuInput {
    pub version: u16,
    pub id: String,
    pub runtime_run_id: String,
    pub provider: String,
    pub menu_kind: String,
    pub pid: u32,
    pub root_start_time: String,
    pub provider_pid: u32,
    pub provider_start_time: String,
    pub data: String,
}

pub fn is_allowed_startup_menu_key(data: &str) -> bool {
    matches!(
        data,
        "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
            | "\r"
            | "\n"
            | "\x1b[A"
            | "\x1b[B"
            | "y"
            | "Y"
            | "n"
            | "N"
    )
}

pub fn strip_ansi_sequences(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            match chars.peek() {
                Some('[') => {
                    chars.next();
                    while let Some(c) = chars.next() {
                        if ('@'..='~').contains(&c) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    chars.next();
                    while let Some(c) = chars.next() {
                        if c == '\x07' {
                            break;
                        }
                        if c == '\x1b' && chars.peek() == Some(&'\\') {
                            chars.next();
                            break;
                        }
                    }
                }
                _ => {}
            }
            continue;
        }
        out.push(ch);
    }
    out
}

pub fn screen_matches_startup_menu(screen_text: &str, menu_kind: &str) -> bool {
    // Claude Code draws the gaps between words as cursor moves ("Yes,\x1b[9GI\x1b[11Gtrust"), so once the codes are
    // stripped its words run together. Compare with every gap removed (Q.51, 17 Dec 2026: "startup_menu_not_open"
    // on a trust screen that was plainly open).
    let clean: String = strip_ansi_sequences(screen_text).to_lowercase().chars().filter(|c| !c.is_whitespace()).collect();
    let has = |needle: &str| clean.contains(&needle.replace(' ', ""));
    match menu_kind {
        "hooks-review" => has("hooks need review"),
        "folder-trust" => {
            has("trust this folder")
                || has("do you trust the files in this folder")
                || has("yes, i trust this folder")
                || has("quick safety check")
        }
        _ => false,
    }
}

pub fn validate_startup_menu_request(input: &StartupMenuInput) -> Result<(), String> {
    if input.version != 1 {
        return Err("startup_menu_unsupported_version; nothing was sent".into());
    }
    if !matches!(input.provider.as_str(), "codex" | "claude") {
        return Err("startup_menu_unsupported_provider; nothing was sent".into());
    }
    if !matches!(input.menu_kind.as_str(), "hooks-review" | "folder-trust") {
        return Err("startup_menu_unsupported_kind; nothing was sent".into());
    }
    if !is_allowed_startup_menu_key(&input.data) {
        return Err("startup_menu_key_rejected; only narrow menu keys are allowed".into());
    }
    if input.id.trim().is_empty() || input.runtime_run_id.trim().is_empty() {
        return Err("startup_menu_identity_missing; nothing was sent".into());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn verify_pre_conversation_provider_process(input: &StartupMenuInput) -> Result<(), String> {
    fn stat(pid: u32) -> Result<(u32, String), String> {
        let value =
            fs::read_to_string(format!("/proc/{pid}/stat")).map_err(|_| "startup_menu_process_unknown")?;
        let fields: Vec<_> = value
            .rsplit_once(") ")
            .ok_or("startup_menu_process_unknown")?
            .1
            .split_whitespace()
            .collect();
        if fields.len() < 20 || matches!(fields[0], "Z" | "X" | "x") {
            return Err("startup_menu_process_unknown".into());
        }
        Ok((
            fields[1].parse().map_err(|_| "startup_menu_process_unknown")?,
            fields[19].to_owned(),
        ))
    }

    fn argv_word(file: &mut File) -> Result<String, String> {
        let mut bytes = Vec::new();
        for _ in 0..4096 {
            let mut byte = [0];
            if file.read(&mut byte).map_err(|_| "startup_menu_argv_unknown")? != 1 {
                return Err("startup_menu_argv_unknown".into());
            }
            if byte[0] == 0 {
                return String::from_utf8(bytes).map_err(|_| "startup_menu_argv_unknown".into());
            }
            bytes.push(byte[0]);
        }
        Err("startup_menu_argv_unknown".into())
    }

    fn provider_name(pid: u32) -> Result<Option<&'static str>, String> {
        let mut command =
            File::open(format!("/proc/{pid}/cmdline")).map_err(|_| "startup_menu_argv_unknown")?;
        let first = argv_word(&mut command)?;
        let basename = Path::new(&first)
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or("startup_menu_argv_unknown")?;
        let name = if matches!(basename, "node" | "nodejs") {
            argv_word(&mut command)?
        } else {
            first
        };
        Ok(crate::pane_process::provider_for_process_name(&name))
    }

    let root = stat(input.pid)?;
    let provider = stat(input.provider_pid)?;
    if root.1 != input.root_start_time || provider.1 != input.provider_start_time {
        return Err("startup_menu_process_changed; nothing was sent".into());
    }

    let mut cursor = input.provider_pid;
    let mut owned = false;
    for _ in 0..64 {
        let sample = stat(cursor)?;
        if cursor == input.pid {
            owned = true;
            break;
        }
        if sample.0 < 2 || sample.0 == cursor {
            break;
        }
        cursor = sample.0;
    }
    if !owned {
        return Err("startup_menu_provider_not_owned; nothing was sent".into());
    }

    if provider_name(input.provider_pid)? != Some(input.provider.as_str()) {
        return Err("startup_menu_provider_mismatch; nothing was sent".into());
    }

    // Fail-closed: if the provider already holds an open conversation file,
    // pre-conversation startup input is refused; callers must use WriteAgentSession.
    let fds = fs::read_dir(format!("/proc/{}/fd", input.provider_pid))
        .map_err(|_| "startup_menu_fds_unreadable; nothing was sent")?;
    for entry in fds.flatten() {
        if let Ok(target) = fs::read_link(entry.path()) {
            let s = target.to_string_lossy();
            let has_codex_conv =
                input.provider == "codex" && s.contains("/.codex/sessions/") && s.ends_with(".jsonl");
            let has_claude_conv = input.provider == "claude"
                && s.contains("/.claude/projects/")
                && s.ends_with(".jsonl");
            if has_codex_conv || has_claude_conv {
                return Err(
                    "startup_menu_conversation_already_started; use WriteAgentSession".into(),
                );
            }
        }
    }
    Ok(())
}

#[cfg(not(target_os = "linux"))]
pub fn verify_pre_conversation_provider_process(_input: &StartupMenuInput) -> Result<(), String> {
    Err("startup_menu_platform_unsupported".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_trust_screen_drawn_with_cursor_moves_is_recognised() {
        // The exact bytes of a live Claude trust screen (17 Dec 2026): spaces are cursor-column moves.
        let raw = include_str!("testdata/claude-trust-cursor-spaces.raw");
        assert!(screen_matches_startup_menu(raw, "folder-trust"));
        assert!(!screen_matches_startup_menu(raw, "hooks-review"));
        assert!(!screen_matches_startup_menu("$ ls\r\nREADME.md\r\n", "folder-trust"));
    }

    fn sample_input(data: &str, menu_kind: &str) -> StartupMenuInput {
        StartupMenuInput {
            version: 1,
            id: "terminal-h".into(),
            runtime_run_id: "run-1".into(),
            provider: "codex".into(),
            menu_kind: menu_kind.into(),
            pid: 100,
            root_start_time: "1000".into(),
            provider_pid: 101,
            provider_start_time: "1001".into(),
            data: data.into(),
        }
    }

    #[test]
    fn allows_only_narrow_startup_menu_keys() {
        for key in ["1", "2", "9", "\r", "\n", "\x1b[A", "\x1b[B", "y", "n"] {
            assert!(is_allowed_startup_menu_key(key), "key {key:?} should be allowed");
            assert!(validate_startup_menu_request(&sample_input(key, "hooks-review")).is_ok());
        }
        for bad in ["", "rm -rf /", "2\r", "yes", "echo hi", "0", "\x03"] {
            assert!(!is_allowed_startup_menu_key(bad), "payload {bad:?} must be rejected");
            let err = validate_startup_menu_request(&sample_input(bad, "hooks-review")).unwrap_err();
            assert!(err.contains("startup_menu_key_rejected"));
        }
    }

    #[test]
    fn matches_recognised_menus_and_rejects_stale_or_wrong_screens() {
        let hooks_screen = "\x1b[1m  Hooks need review\x1b[0m\n  1. Review hooks\n  2. Trust all and continue\n";
        assert!(screen_matches_startup_menu(hooks_screen, "hooks-review"));
        assert!(!screen_matches_startup_menu(hooks_screen, "folder-trust"));

        let trust_screen = "Quick safety check: Do you trust the files in this folder?\n1. Yes, I trust this folder";
        assert!(screen_matches_startup_menu(trust_screen, "folder-trust"));
        assert!(!screen_matches_startup_menu(trust_screen, "hooks-review"));

        assert!(!screen_matches_startup_menu("Codex is starting...", "hooks-review"));
        assert!(!screen_matches_startup_menu("user@host:~/proj$ ", "folder-trust"));
    }

    #[test]
    fn rejects_unsupported_provider_version_and_menu_kind() {
        let mut bad_provider = sample_input("2", "hooks-review");
        bad_provider.provider = "shell".into();
        assert!(validate_startup_menu_request(&bad_provider).is_err());

        let mut bad_ver = sample_input("2", "hooks-review");
        bad_ver.version = 2;
        assert!(validate_startup_menu_request(&bad_ver).is_err());

        let bad_kind = sample_input("2", "arbitrary-prompt");
        assert!(validate_startup_menu_request(&bad_kind).is_err());
    }
}

//! The Watchpost plugin's only way to reach Watchpost (Noam, 9 Dec 2026).
//! The address is never hard-coded: the plugin's own setting when Noam typed one, else
//! `WATCHPOST_URL` from the process environment, else `WATCHPOST_URL` in
//! `~/.config/watchpost/agent.env`. No address = the plugin says "not set up" and calls nothing.
//! Calls go through the system curl (no new crate) so the webview's CSP stays closed to http.
//! The write key lives only in `~/.config/termfleet/watchpost-key` (Noam, 9 Dec 2026), never in the
//! shared agent.env that every local agent reads. It is used only when that file is private to its owner
//! (no group/other permission bits, i.e. chmod 600), and it reaches curl through stdin, never argv.

use std::io::Write;
use std::process::{Command, Stdio};

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct WatchpostReply {
    /// HTTP status, or 0 when Watchpost did not answer at all.
    pub status: u16,
    pub body: String,
    /// The address used, so the settings screen can show where the data came from.
    pub base: String,
    /// "plugin" | "env" | "agent.env" | "" (not set up).
    pub source: String,
    /// "ok" | "missing" | "unsafe" (the key file is readable by others, so it is not used).
    pub key: String,
}

pub const KEY_FILE: &str = ".config/termfleet/watchpost-key";

/// The key from the file's text, if it is a plausible bearer token.
pub fn key_from_text(text: &str) -> Option<String> {
    let k = text.trim();
    let ok = !k.is_empty() && k.len() <= 512 && k.chars().all(|c| c.is_ascii_graphic() && c != '"' && c != '\\');
    ok.then(|| k.to_string())
}

/// True when only the owner may read the file (mode & 0o077 == 0).
pub fn private_mode(mode: u32) -> bool {
    mode & 0o077 == 0
}

fn read_key(home: &std::path::Path) -> (Option<String>, &'static str) {
    let path = home.join(KEY_FILE);
    let Ok(meta) = std::fs::metadata(&path) else { return (None, "missing") };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if !private_mode(meta.permissions().mode()) {
            return (None, "unsafe");
        }
    }
    #[cfg(not(unix))]
    let _ = meta;
    match std::fs::read_to_string(&path).ok().as_deref().and_then(key_from_text) {
        Some(k) => (Some(k), "ok"),
        None => (None, "missing"),
    }
}

fn clean(value: &str) -> Option<String> {
    let v = value.trim().trim_matches(|c| c == '"' || c == '\'').trim_end_matches('/');
    let ok = (v.starts_with("http://") || v.starts_with("https://"))
        && v.len() <= 200
        && !v.chars().any(|c| c.is_whitespace() || c.is_control());
    ok.then(|| v.to_string())
}

fn env_file_value(text: &str, key: &str) -> Option<String> {
    let prefix = format!("{key}=");
    text.lines()
        .map(|l| l.trim().trim_start_matches("export ").trim())
        .filter_map(|l| l.strip_prefix(prefix.as_str()))
        .last()
        .map(|v| v.trim().trim_matches(|c| c == '"' || c == '\'').to_string())
}

/// Which Watchpost to call, and from where that address came.
pub fn resolve_base(plugin_url: Option<&str>, env_url: Option<&str>, agent_env: &str) -> Option<(String, &'static str)> {
    if let Some(v) = plugin_url.and_then(clean) {
        return Some((v, "plugin"));
    }
    if let Some(v) = env_url.and_then(clean) {
        return Some((v, "env"));
    }
    env_file_value(agent_env, "WATCHPOST_URL").as_deref().and_then(clean).map(|v| (v, "agent.env"))
}

/// Only Watchpost API paths, only the methods the plugin uses.
pub fn allowed(method: &str, path: &str) -> bool {
    matches!(method, "GET" | "POST")
        && path.starts_with("/api/")
        && path.len() <= 300
        && !path.contains("..")
        && !path.chars().any(|c| c.is_whitespace() || c.is_control())
}

fn call(base: &str, method: &str, path: &str, body: Option<&str>, key: Option<&str>) -> (u16, String) {
    let url = format!("{base}{path}");
    let mut args: Vec<String> = vec!["-s".into(), "-m".into(), "8".into(), "-X".into(), method.into(),
        "-H".into(), "Accept: application/json".into(), "-w".into(), "\n%{http_code}".into()];
    // The key goes in through stdin as curl config, so it never shows in the process list.
    if key.is_some() {
        args.extend(["-K".into(), "-".into()]);
    }
    if let Some(b) = body {
        args.extend(["-H".into(), "Content-Type: application/json".into(), "--data-binary".into(), b.into()]);
    }
    args.push("--".into());
    args.push(url);
    let child = Command::new("curl")
        .args(&args)
        .stdin(if key.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn();
    let Ok(mut child) = child else { return (0, String::new()) };
    if let (Some(k), Some(mut stdin)) = (key, child.stdin.take()) {
        let _ = stdin.write_all(format!("header = \"Authorization: Bearer {k}\"\n").as_bytes());
    }
    let Ok(out) = child.wait_with_output() else { return (0, String::new()) };
    let text = String::from_utf8_lossy(&out.stdout).to_string();
    match text.rsplit_once('\n') {
        Some((body, code)) => (code.trim().parse().unwrap_or(0), body.to_string()),
        None => (text.trim().parse().unwrap_or(0), String::new()),
    }
}

/// The nightly request check (Noam, 12 Dec 2026) is TermFleet's own file on this computer, not Watchpost's:
/// GET /api/request-check answers from it here. 404 when there is none; 204 when it is empty or not an object.
pub const REQUEST_CHECK_FILE: &str = ".local/share/termfleet/request-check.json";
pub const REQUEST_CHECK_PATH: &str = "/api/request-check";

pub fn request_check(home: &std::path::Path) -> (u16, String) {
    let Ok(text) = std::fs::read_to_string(home.join(REQUEST_CHECK_FILE)) else { return (404, String::new()) };
    if text.len() > 64 * 1024 {
        return (204, String::new());
    }
    match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(v) if v.as_object().is_some_and(|o| !o.is_empty()) => (200, text),
        _ => (204, String::new()),
    }
}

#[tauri::command]
pub async fn watchpost_request(method: String, path: String, body: Option<String>, plugin_url: Option<String>) -> Result<WatchpostReply, String> {
    let method = method.to_ascii_uppercase();
    if !allowed(&method, &path) {
        return Err("This path is not allowed.".into());
    }
    if body.as_ref().is_some_and(|b| b.len() > 16 * 1024) {
        return Err("Too long.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let home = dirs::home_dir();
        let agent_env = home.as_ref()
            .and_then(|h| std::fs::read_to_string(h.join(".config/watchpost/agent.env")).ok())
            .unwrap_or_default();
        let env_url = std::env::var("WATCHPOST_URL").ok();
        let Some((base, source)) = resolve_base(plugin_url.as_deref(), env_url.as_deref(), &agent_env) else {
            return WatchpostReply { status: 0, body: String::new(), base: String::new(), source: String::new(), key: String::new() };
        };
        let (key, key_state) = home.as_deref().map(read_key).unwrap_or((None, "missing"));
        if method == "GET" && path == REQUEST_CHECK_PATH {
            let (status, body) = home.as_deref().map(request_check).unwrap_or((404, String::new()));
            return WatchpostReply { status, body, base, source: source.into(), key: key_state.into() };
        }
        let (status, body) = call(&base, &method, &path, body.as_deref(), key.as_deref());
        WatchpostReply { status, body, base, source: source.into(), key: key_state.into() }
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    #[test]
    fn request_check_reads_its_own_file() {
        let dir = std::env::temp_dir().join(format!("wp-rc-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(super::request_check(&dir).0, 404);
        let file = dir.join(super::REQUEST_CHECK_FILE);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "{}").unwrap();
        assert_eq!(super::request_check(&dir).0, 204);
        std::fs::write(&file, "not json").unwrap();
        assert_eq!(super::request_check(&dir).0, 204);
        std::fs::write(&file, r#"{"date":"2026-12-12","requests":13,"tracked":13}"#).unwrap();
        let (status, body) = super::request_check(&dir);
        assert_eq!(status, 200);
        assert!(body.contains("\"requests\":13"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    use super::*;

    #[test]
    fn plugin_setting_wins() {
        let got = resolve_base(Some("https://hub.example.ts.net/"), Some("http://a:1"), "WATCHPOST_URL=http://b:2");
        assert_eq!(got, Some(("https://hub.example.ts.net".into(), "plugin")));
    }

    #[test]
    fn env_then_agent_env() {
        assert_eq!(resolve_base(None, Some("http://a:1"), "WATCHPOST_URL=http://b:2"), Some(("http://a:1".into(), "env")));
        assert_eq!(resolve_base(Some(""), None, "export WATCHPOST_URL=\"http://b:2/\""), Some(("http://b:2".into(), "agent.env")));
    }

    #[test]
    fn no_address_means_not_set_up() {
        assert_eq!(resolve_base(None, None, "# nothing\nWATCHPOST_FLOOR_URL=http://floor:1"), None);
        assert_eq!(resolve_base(Some("ftp://x"), None, ""), None);
    }

    #[test]
    fn key_file_must_be_private() {
        assert!(private_mode(0o100600));
        assert!(private_mode(0o100400));
        assert!(!private_mode(0o100640));
        assert!(!private_mode(0o100644));
        assert!(!private_mode(0o100604));
    }

    #[test]
    fn key_text_is_trimmed_and_checked() {
        assert_eq!(key_from_text("  wpk_abc123\n"), Some("wpk_abc123".into()));
        assert_eq!(key_from_text(""), None);
        assert_eq!(key_from_text("a b"), None);
        assert_eq!(key_from_text("a\"b"), None);
    }

    #[test]
    fn key_never_comes_from_agent_env() {
        let dir = std::env::temp_dir().join(format!("wp-key-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".config/termfleet")).unwrap();
        assert_eq!(read_key(&dir).1, "missing");
        let file = dir.join(KEY_FILE);
        std::fs::write(&file, "wpk_secret\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644)).unwrap();
            assert_eq!(read_key(&dir), (None, "unsafe"));
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        assert_eq!(read_key(&dir), (Some("wpk_secret".into()), "ok"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_api_paths() {
        assert!(allowed("GET", "/api/today?since=2026-12-09"));
        assert!(allowed("POST", "/api/decisions/fq%3A12/answer"));
        assert!(!allowed("DELETE", "/api/projects/x"));
        assert!(!allowed("GET", "/factory/floor"));
        assert!(!allowed("GET", "/api/../etc"));
        assert!(!allowed("GET", "/api/x y"));
    }
}

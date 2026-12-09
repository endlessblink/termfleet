//! The Watchpost plugin's only way to reach Watchpost (Noam, 9 Dec 2026).
//! The address is never hard-coded: the plugin's own setting when Noam typed one, else
//! `WATCHPOST_URL` from the process environment, else `WATCHPOST_URL` in
//! `~/.config/watchpost/agent.env`. No address = the plugin says "not set up" and calls nothing.
//! Calls go through the system curl (no new crate) so the webview's CSP stays closed to http.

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
    if let Some(k) = key.filter(|k| !k.is_empty() && !k.chars().any(|c| c.is_control())) {
        args.push("-H".into());
        args.push(format!("Authorization: Bearer {k}"));
    }
    if body.is_some() {
        args.extend(["-H".into(), "Content-Type: application/json".into(), "--data-binary".into(), "@-".into()]);
    }
    args.push("--".into());
    args.push(url);
    let child = Command::new("curl")
        .args(&args)
        .stdin(if body.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn();
    let Ok(mut child) = child else { return (0, String::new()) };
    if let (Some(b), Some(mut stdin)) = (body, child.stdin.take()) {
        let _ = stdin.write_all(b.as_bytes());
    }
    let Ok(out) = child.wait_with_output() else { return (0, String::new()) };
    let text = String::from_utf8_lossy(&out.stdout).to_string();
    match text.rsplit_once('\n') {
        Some((body, code)) => (code.trim().parse().unwrap_or(0), body.to_string()),
        None => (text.trim().parse().unwrap_or(0), String::new()),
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
        let agent_env = dirs::home_dir()
            .and_then(|h| std::fs::read_to_string(h.join(".config/watchpost/agent.env")).ok())
            .unwrap_or_default();
        let env_url = std::env::var("WATCHPOST_URL").ok();
        let Some((base, source)) = resolve_base(plugin_url.as_deref(), env_url.as_deref(), &agent_env) else {
            return WatchpostReply { status: 0, body: String::new(), base: String::new(), source: String::new() };
        };
        let key = std::env::var("WATCHPOST_KEY").ok().or_else(|| env_file_value(&agent_env, "WATCHPOST_KEY"));
        let (status, body) = call(&base, &method, &path, body.as_deref(), key.as_deref());
        WatchpostReply { status, body, base, source: source.into() }
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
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
    fn only_api_paths() {
        assert!(allowed("GET", "/api/today?since=2026-12-09"));
        assert!(allowed("POST", "/api/decisions/fq%3A12/answer"));
        assert!(!allowed("DELETE", "/api/projects/x"));
        assert!(!allowed("GET", "/factory/floor"));
        assert!(!allowed("GET", "/api/../etc"));
        assert!(!allowed("GET", "/api/x y"));
    }
}

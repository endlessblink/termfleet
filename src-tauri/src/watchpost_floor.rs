//! Where the Factory floor lives (Noam, 8 Dec 2026, E-29): the live floor moved to the Watchpost hub.
//! The address is never hard-coded: `WATCHPOST_FLOOR_URL` from `~/.config/watchpost/agent.env`,
//! else `WATCHPOST_URL` from the same file, else the PC Watchpost. The view itself decides what
//! to show when that address does not answer.

use std::path::Path;

const PC_WATCHPOST: &str = "http://127.0.0.1:6010";

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct FactoryFloorSource {
    /// The Watchpost that serves `/factory/floor` (hub or PC), without a trailing slash.
    pub base: String,
    /// True when the address came from WATCHPOST_FLOOR_URL or WATCHPOST_URL, false for the built-in PC default.
    pub configured: bool,
    /// True when `<base>/api/factory/floor` answered within 4 s (checked with the system curl: no new crate).
    pub reachable: bool,
}

fn clean(value: &str) -> Option<String> {
    let v = value.trim().trim_matches(|c| c == '"' || c == '\'').trim_end_matches('/');
    let ok = (v.starts_with("http://") || v.starts_with("https://"))
        && v.len() <= 200
        && !v.chars().any(|c| c.is_whitespace() || c.is_control());
    ok.then(|| v.to_string())
}

pub fn floor_source_from(text: &str) -> FactoryFloorSource {
    let mut floor = None;
    let mut watchpost = None;
    for line in text.lines() {
        let line = line.trim().trim_start_matches("export ").trim();
        if let Some(v) = line.strip_prefix("WATCHPOST_FLOOR_URL=") {
            floor = clean(v);
        } else if let Some(v) = line.strip_prefix("WATCHPOST_URL=") {
            watchpost = clean(v);
        }
    }
    match floor.or(watchpost) {
        Some(base) => FactoryFloorSource { base, configured: true, reachable: false },
        None => FactoryFloorSource { base: PC_WATCHPOST.to_string(), configured: false, reachable: false },
    }
}

fn floor_source_at(path: &Path) -> FactoryFloorSource {
    floor_source_from(&std::fs::read_to_string(path).unwrap_or_default())
}

fn answers(url: &str) -> bool {
    std::process::Command::new("curl")
        .args(["-sf", "-m", "4", "-o", "/dev/null", "--", url])
        .stdin(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[tauri::command]
pub async fn factory_floor_source() -> FactoryFloorSource {
    tauri::async_runtime::spawn_blocking(|| {
        let mut source = match dirs::home_dir() {
            Some(home) => floor_source_at(&home.join(".config/watchpost/agent.env")),
            None => floor_source_from(""),
        };
        source.reachable = answers(&format!("{}/api/factory/floor", source.base));
        source
    })
    .await
    .unwrap_or_else(|_| floor_source_from(""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floor_url_wins_over_watchpost_url() {
        let s = floor_source_from("WATCHPOST_URL=http://localhost:6010\nWATCHPOST_FLOOR_URL=https://hub.example.ts.net/\n");
        assert_eq!(s, FactoryFloorSource { base: "https://hub.example.ts.net".into(), configured: true, reachable: false });
    }

    #[test]
    fn watchpost_url_is_used_without_floor_url() {
        let s = floor_source_from("# note\nexport WATCHPOST_URL=\"http://localhost:6010\"\n");
        assert_eq!(s.base, "http://localhost:6010");
        assert!(s.configured);
    }

    #[test]
    fn missing_or_bad_values_fall_back_to_the_pc() {
        assert_eq!(floor_source_from("").base, PC_WATCHPOST);
        assert!(!floor_source_from("WATCHPOST_FLOOR_URL=javascript:alert(1)").configured);
        assert!(!floor_source_from("WATCHPOST_FLOOR_URL=http://a b").configured);
    }

    #[test]
    fn a_missing_file_is_the_pc_default() {
        assert_eq!(floor_source_at(Path::new("/nonexistent/agent.env")).base, PC_WATCHPOST);
    }
}

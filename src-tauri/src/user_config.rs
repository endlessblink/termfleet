//! User-owned configuration for machine-specific paths.
//!
//! Nothing here has a built-in default that points at one person's machine: an
//! unconfigured install simply reports the feature as unavailable. Resolution
//! order is environment variable, then the config file, then nothing.

use serde::Deserialize;
use std::path::PathBuf;

const CONFIG_RELATIVE_PATH: &str = "termfleet/config.json";
const MAX_OWNER_CONFIG_BYTES: usize = 256 * 1024;

/// Only a trusted selected host config may construct this capability source.
/// This configures attribution reads, never automatic closure or settlement.
#[derive(Debug)]
pub(crate) struct HelperOwnerSource {
    caller_receipts_dir: PathBuf,
    bot_records_dir: PathBuf,
    scoped_spawn: Option<ScopedHelperSource>,
    owner_report_launch: Option<OwnerReportLaunchSource>,
}

#[derive(Debug, Clone)]
pub(crate) struct OwnerReportLaunchSource {
    pub(crate) requirements_ledger_path: PathBuf,
    pub(crate) workspace_path: PathBuf,
    pub(crate) provider_state_path: PathBuf,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OwnerReportLaunchConfig {
    version:u32,kind:String,requirements_ledger_path:String,workspace_path:String,provider_state_path:String,
}

/// Selected host paths only. Their presence does not prove launcher isolation.
#[derive(Debug, Clone)]
pub(crate) struct ScopedHelperSource {
    pub(crate) executable: PathBuf,
    pub(crate) workspace_roots: Vec<PathBuf>,
    pub(crate) scope_authorization_root: Option<PathBuf>,
    pub(crate) requirements_ledger_path: Option<PathBuf>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ScopedSpawnConfig {
    version: u32, kind: String, executable: String, workspace_roots: Vec<String>,
    #[serde(default)] scope_authorization_root: Option<String>,
    #[serde(default)] requirements_ledger_path: Option<String>,
}

impl HelperOwnerSource {
    pub(crate) fn owner_report_launch(&self) -> Option<&OwnerReportLaunchSource> { self.owner_report_launch.as_ref() }
    pub(crate) fn scoped_spawn(&self) -> Option<&ScopedHelperSource> { self.scoped_spawn.as_ref() }
    pub(crate) fn caller_receipts_dir(&self) -> &std::path::Path {
        &self.caller_receipts_dir
    }

    pub(crate) fn bot_records_dir(&self) -> &std::path::Path {
        &self.bot_records_dir
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OwnerSourceConfig {
    version: u32,
    kind: String,
    caller_receipts_dir: String,
    bot_records_dir: String,
    #[serde(default)]
    scoped_spawn: Option<serde_json::Value>,
    #[serde(default)]
    owner_report_launch: Option<serde_json::Value>,
}

fn literal_absolute_path(raw: &str) -> Option<PathBuf> {
    if raw.len() > 4096
        || !raw.starts_with('/')
        || raw.chars().any(char::is_control)
        || raw.split('/').any(|part| matches!(part, "." | ".."))
    {
        return None;
    }
    Some(PathBuf::from(raw))
}

#[cfg(unix)]
fn read_owner_source(path: &std::path::Path) -> Option<HelperOwnerSource> {
    use std::io::Read;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file()
        || metadata.uid() != unsafe { libc::geteuid() }
        || metadata.nlink() != 1
        || metadata.mode() & 0o022 != 0
        || metadata.len() > MAX_OWNER_CONFIG_BYTES as u64
    {
        return None;
    }
    let mut raw = Vec::new();
    file.take((MAX_OWNER_CONFIG_BYTES + 1) as u64)
        .read_to_end(&mut raw)
        .ok()?;
    if raw.len() > MAX_OWNER_CONFIG_BYTES {
        return None;
    }
    let value: serde_json::Value = serde_json::from_slice(&raw).ok()?;
    let source: OwnerSourceConfig =
        serde_json::from_value(value.get("helperOwnerSource")?.clone()).ok()?;
    if source.version != 1 || source.kind != "termcontrol" {
        return None;
    }
    let scoped_spawn = source.scoped_spawn.and_then(|raw| {
        let profile: ScopedSpawnConfig = serde_json::from_value(raw).ok()?;
        if profile.version != 1 || profile.kind != "scoped-local-coding-v1"
            || profile.workspace_roots.is_empty() || profile.workspace_roots.len() > 32 { return None; }
        Some(ScopedHelperSource { executable: literal_absolute_path(&profile.executable)?,
            workspace_roots: profile.workspace_roots.iter().map(|root| literal_absolute_path(root)).collect::<Option<Vec<_>>>()?,
            scope_authorization_root: match profile.scope_authorization_root {Some(raw) => Some(literal_absolute_path(&raw)?),None => None},
            requirements_ledger_path: match profile.requirements_ledger_path {Some(raw) => Some(literal_absolute_path(&raw)?),None => None},
        })
    });
    // A malformed prospective launch profile disables that lane only. It never
    // changes the existing version-2 scoped attribution source or its guards.
    let owner_report_launch=source.owner_report_launch.and_then(|raw|{
        let profile:OwnerReportLaunchConfig=serde_json::from_value(raw).ok()?;
        if profile.version!=1||profile.kind!="owner-report-exclusive-launch-v1" {return None;}
        Some(OwnerReportLaunchSource{
            requirements_ledger_path:literal_absolute_path(&profile.requirements_ledger_path)?,
            workspace_path:literal_absolute_path(&profile.workspace_path)?,
            provider_state_path:literal_absolute_path(&profile.provider_state_path)?,
        })
    });
    Some(HelperOwnerSource {
        caller_receipts_dir: literal_absolute_path(&source.caller_receipts_dir)?,
        bot_records_dir: literal_absolute_path(&source.bot_records_dir)?,
        scoped_spawn,
        owner_report_launch,
    })
}

#[cfg(not(unix))]
fn read_owner_source(_path: &std::path::Path) -> Option<HelperOwnerSource> {
    None
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UserConfig {
    /// Directories scanned for project boards. Empty means "not configured".
    pub project_roots: Vec<String>,
    /// Root of an agent-ops style shared queue checkout, if the operator has one.
    pub agent_ops_root: Option<String>,
    // Direct deserialization, missing/untrusted config and malformed optional
    // source all remain unavailable without resetting unrelated config fields.
    #[serde(skip)]
    helper_owner_source: Option<HelperOwnerSource>,
}

pub fn config_path() -> Option<PathBuf> {
    if let Some(explicit) = std::env::var_os("TERMFLEET_CONFIG_FILE") {
        let explicit = PathBuf::from(explicit);
        if !explicit.as_os_str().is_empty() {
            return Some(explicit);
        }
    }
    if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME") {
        let xdg = PathBuf::from(xdg);
        if !xdg.as_os_str().is_empty() {
            return Some(xdg.join(CONFIG_RELATIVE_PATH));
        }
    }
    let home = std::env::var_os("HOME")?;
    Some(
        PathBuf::from(home)
            .join(".config")
            .join(CONFIG_RELATIVE_PATH),
    )
}

/// Read the config file. A missing or unreadable file is not an error: it means
/// the operator has not configured anything yet.
pub fn load() -> UserConfig {
    let Some(path) = config_path() else {
        return UserConfig::default();
    };
    load_from_path(&path)
}

fn load_from_path(path: &std::path::Path) -> UserConfig {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return UserConfig::default();
    };
    let mut config: UserConfig = serde_json::from_str(&raw).unwrap_or_default();
    config.helper_owner_source = read_owner_source(path);
    config
}

/// Synthetic fixture entry for sibling-module tests; never a runtime setter.
#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn load_test_config(path: &std::path::Path) -> UserConfig {
    load_from_path(path)
}

/// Daemon startup must not call the legacy general configuration reader:
/// only the bounded nonblocking attribution read is needed here.
pub(crate) fn load_daemon_owner_config() -> UserConfig {
    config_path()
        .map(|path| daemon_owner_config_from_path(&path))
        .unwrap_or_default()
}

fn daemon_owner_config_from_path(path: &std::path::Path) -> UserConfig {
    UserConfig {
        helper_owner_source: read_owner_source(path),
        ..UserConfig::default()
    }
}

#[cfg(test)]
pub(crate) fn load_test_daemon_owner_config(path: &std::path::Path) -> UserConfig {
    daemon_owner_config_from_path(path)
}

/// No inferred roots or environment override for the source itself.
pub(crate) fn helper_owner_source(config: &UserConfig) -> Option<&HelperOwnerSource> {
    config.helper_owner_source.as_ref()
}

fn split_path_list(value: &str) -> Vec<String> {
    value
        .split(':')
        .map(|entry| entry.trim())
        .filter(|entry| !entry.is_empty())
        .map(|entry| entry.to_string())
        .collect()
}

fn env_value(name: &str) -> Option<String> {
    let value = std::env::var(name).ok()?;
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.to_string())
}

/// Directories to scan for project boards, environment first.
pub fn project_roots(config: &UserConfig) -> Vec<String> {
    if let Some(value) = env_value("TERMFLEET_PROJECT_ROOTS") {
        return split_path_list(&value);
    }
    config
        .project_roots
        .iter()
        .map(|root| root.trim().to_string())
        .filter(|root| !root.is_empty())
        .collect()
}

/// Root of the shared agent queue, or `None` when the operator has not set one.
pub fn agent_ops_root(config: &UserConfig) -> Option<String> {
    env_value("TERMFLEET_AGENT_OPS_ROOT").or_else(|| {
        config
            .agent_ops_root
            .as_ref()
            .map(|root| root.trim().to_string())
            .filter(|root| !root.is_empty())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn scoped_spawn_profile_comes_only_from_selected_host_config() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("tf-scoped-config-{}",uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap(); let path = dir.join("config.json");
        let mut value = serde_json::json!({"helperOwnerSource":{"version":1,"kind":"termcontrol",
            "callerReceiptsDir":"/srv/callers","botRecordsDir":"/srv/bots",
            "scopedSpawn":{"version":1,"kind":"scoped-local-coding-v1","executable":"/usr/bin/codex","workspaceRoots":["/srv/project"]}}});
        std::fs::write(&path,value.to_string()).unwrap();
        std::fs::set_permissions(&path,std::fs::Permissions::from_mode(0o600)).unwrap();
        let config = load_test_daemon_owner_config(&path);
        let profile = helper_owner_source(&config).unwrap().scoped_spawn().unwrap();
        assert_eq!(profile.executable,PathBuf::from("/usr/bin/codex"));
        assert_eq!(profile.workspace_roots,vec![PathBuf::from("/srv/project")]);
        let direct: UserConfig = serde_json::from_value(value.clone()).unwrap();
        assert!(helper_owner_source(&direct).is_none());
        for invalid in [serde_json::json!({"version":1,"kind":"other"}),
            serde_json::json!({"version":1,"kind":"scoped-local-coding-v1","executable":"relative","workspaceRoots":["/srv/project"]}),
            serde_json::json!({"version":1,"kind":"scoped-local-coding-v1","executable":"/usr/bin/codex","workspaceRoots":["/srv/../project"]})] {
            value["helperOwnerSource"]["scopedSpawn"] = invalid;
            std::fs::write(&path,value.to_string()).unwrap();
            let config = load_test_daemon_owner_config(&path);
            let source = helper_owner_source(&config).unwrap();
            assert!(source.scoped_spawn().is_none());
            assert_eq!(source.bot_records_dir(),std::path::Path::new("/srv/bots"));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn daemon_owner_config_never_reads_fifo_or_unbounded_ordinary_config() {
        use std::os::unix::ffi::OsStrExt;
        use std::os::unix::fs::PermissionsExt;
        let dir =
            std::env::temp_dir().join(format!("termfleet-daemon-config-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let fifo = dir.join("fifo");
        let cpath = std::ffi::CString::new(fifo.as_os_str().as_bytes()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(cpath.as_ptr(), 0o600) }, 0);
        assert!(helper_owner_source(&daemon_owner_config_from_path(&fifo)).is_none());
        let path = dir.join("config.json");
        let source = r#""helperOwnerSource":{"version":1,"kind":"termcontrol","callerReceiptsDir":"/srv/callers","botRecordsDir":"/srv/bots"}"#;
        let valid = format!(r#"{{"projectRoots":["/unrelated"],{source}}}"#);
        std::fs::write(&path, &valid).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        let config = daemon_owner_config_from_path(&path);
        assert!(helper_owner_source(&config).is_some());
        assert!(
            config.project_roots.is_empty(),
            "daemon loader reads no ordinary fields"
        );
        let large = format!(
            r#"{{"padding":"{}",{source}}}"#,
            "x".repeat(MAX_OWNER_CONFIG_BYTES)
        );
        std::fs::write(&path, large).unwrap();
        assert!(helper_owner_source(&daemon_owner_config_from_path(&path)).is_none());
        std::fs::write(&path, valid).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o666)).unwrap();
        assert!(helper_owner_source(&daemon_owner_config_from_path(&path)).is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn owner_source_requires_trusted_selected_file_and_preserves_other_config() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let dir = std::env::temp_dir().join(format!("termfleet-config-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("config.json");
        let raw = r#"{"projectRoots":["/srv/work"],"agentOpsRoot":"/srv/queue","helperOwnerSource":{"version":1,"kind":"termcontrol","callerReceiptsDir":"/srv/callers","botRecordsDir":"/srv/bots"}}"#;
        std::fs::write(&path, raw).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        let config = load_from_path(&path);
        let source = helper_owner_source(&config).unwrap();
        assert_eq!(
            source.caller_receipts_dir(),
            std::path::Path::new("/srv/callers")
        );
        assert_eq!(source.bot_records_dir(), std::path::Path::new("/srv/bots"));
        let direct: UserConfig = serde_json::from_str(raw).unwrap();
        assert!(
            helper_owner_source(&direct).is_none(),
            "serde alone cannot certify host source"
        );
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o666)).unwrap();
        assert!(helper_owner_source(&load_from_path(&path)).is_none());
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        let link = dir.join("link.json");
        symlink(&path, &link).unwrap();
        assert!(helper_owner_source(&load_from_path(&link)).is_none());
        let hardlink = dir.join("hard.json");
        std::fs::hard_link(&path, &hardlink).unwrap();
        assert!(helper_owner_source(&load_from_path(&path)).is_none());
        std::fs::remove_file(&hardlink).unwrap();
        for invalid in [
            r#"{"version":2,"kind":"termcontrol","callerReceiptsDir":"/a","botRecordsDir":"/b"}"#,
            r#"{"version":1,"kind":"other","callerReceiptsDir":"/a","botRecordsDir":"/b"}"#,
            r#"{"version":1,"kind":"termcontrol","callerReceiptsDir":"relative","botRecordsDir":"/b"}"#,
            r#"{"version":1,"kind":"termcontrol","callerReceiptsDir":"/a/../b","botRecordsDir":"/b"}"#,
            r#"{"version":1,"kind":"termcontrol","callerReceiptsDir":"/a/./b","botRecordsDir":"/b"}"#,
            r#"{"version":1,"kind":"termcontrol","callerReceiptsDir":"/a","botRecordsDir":"/b","ownerId":"untrusted"}"#,
            r#""wrong shape""#,
            "null",
        ] {
            let raw = format!(
                r#"{{"projectRoots":["/srv/work"],"agentOpsRoot":"/srv/queue","helperOwnerSource":{invalid}}}"#
            );
            std::fs::write(&path, raw).unwrap();
            let config = load_from_path(&path);
            assert!(helper_owner_source(&config).is_none(), "{invalid}");
            assert_eq!(config.project_roots, vec!["/srv/work"]);
            assert_eq!(config.agent_ops_root.as_deref(), Some("/srv/queue"));
        }
        std::fs::write(&path, " ".repeat(MAX_OWNER_CONFIG_BYTES + 1)).unwrap();
        assert!(helper_owner_source(&load_from_path(&path)).is_none());
        assert!(helper_owner_source(&load_from_path(&dir.join("missing"))).is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unconfigured_install_has_no_project_roots() {
        let config = UserConfig::default();
        assert!(project_roots(&config).is_empty());
        assert_eq!(agent_ops_root(&config), None);
    }

    #[test]
    fn config_file_supplies_roots_when_no_environment_override() {
        let config: UserConfig = serde_json::from_str(
            r#"{ "projectRoots": ["/srv/work", " "], "agentOpsRoot": "/srv/agent-ops" }"#,
        )
        .expect("config parses");
        assert_eq!(project_roots(&config), vec!["/srv/work".to_string()]);
        assert_eq!(agent_ops_root(&config), Some("/srv/agent-ops".to_string()));
    }

    #[test]
    fn blank_values_are_treated_as_unset() {
        let config: UserConfig =
            serde_json::from_str(r#"{ "projectRoots": [], "agentOpsRoot": "   " }"#)
                .expect("config parses");
        assert_eq!(agent_ops_root(&config), None);
    }
}

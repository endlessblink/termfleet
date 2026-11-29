//! Cockpit snapshot, heartbeat, and workspace layout persistence Tauri commands.

use std::fs;
use std::path::PathBuf;

#[tauri::command]
pub async fn cockpit_snapshot_write(contents: String) -> Result<(), String> {
    let Some(permit) = crate::cockpit_health::SNAPSHOT_WRITER.try_acquire() else {
        return Ok(()); // Keep at most one blocking writer, even after a deadline.
    };
    let write = tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit; // Worker owns the guard; timeout does not release it.
        let started = std::time::Instant::now();
        let result = write_cockpit_snapshot(contents);
        if started.elapsed() > std::time::Duration::from_secs(2) {
            eprintln!("cockpit snapshot write slow: {} ms", started.elapsed().as_millis());
        }
        result
    });
    tokio::time::timeout(std::time::Duration::from_secs(3), write)
        .await.map_err(|_| "Cockpit snapshot write deadline exceeded".to_string())?
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn cockpit_heartbeat_write() -> Result<(), String> {
    let Some(permit) = crate::cockpit_health::HEARTBEAT_WRITER.try_acquire() else {
        return Ok(());
    };
    let runtime = std::env::var_os("XDG_RUNTIME_DIR")
        .map(std::path::PathBuf::from)
        .ok_or_else(|| "Runtime directory unavailable".to_string())?;
    let write = tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        crate::cockpit_health::write_heartbeat(&runtime, std::process::id())
            .map(|_| ()).map_err(|error| error.to_string())
    });
    tokio::time::timeout(std::time::Duration::from_secs(3), write)
        .await.map_err(|_| "Cockpit heartbeat deadline exceeded".to_string())?
        .map_err(|error| error.to_string())?
}

fn write_cockpit_snapshot(contents: String) -> Result<(), String> {
    use std::io::Write;
    const MAX_TRACE_BYTES: u64 = 25 * 1024 * 1024;

    // Older dock windows can outlive a release restart and still call this command.
    // Drop only their retired synthetic panes; one stale pane must not suppress the
    // current dock's rendered evidence for every other pane.
    let contents = match serde_json::from_str::<serde_json::Value>(&contents) {
        Ok(mut payload) => {
            if let Some(terminals) = payload
                .get_mut("terminals")
                .and_then(serde_json::Value::as_array_mut)
            {
                terminals.retain(|entry| {
                    let text = entry.to_string();
                    !text.contains("Working toward:")
                        && !text.contains("Ready to work in the ")
                        && !text.contains("Supporting work in the ")
                        && !text.contains("Ready to receive work in ")
                });
                for entry in terminals.iter_mut() {
                    let Some(record) = entry.as_object_mut() else {
                        continue;
                    };
                    let task = record
                        .get("task")
                        .and_then(serde_json::Value::as_str)
                        .map(str::trim)
                        .unwrap_or_default()
                        .to_string();
                    let context = record
                        .get("context")
                        .and_then(serde_json::Value::as_str)
                        .map(str::trim)
                        .unwrap_or_default()
                        .to_string();
                    if !task.is_empty() && task.eq_ignore_ascii_case(&context) {
                        record.insert(
                            "context".to_string(),
                            serde_json::Value::String(String::new()),
                        );
                        record.insert(
                            "contextSource".to_string(),
                            serde_json::Value::String("missing".to_string()),
                        );
                        record.remove("mainUserAsk");
                    }
                    let context = record
                        .get("context")
                        .and_then(serde_json::Value::as_str)
                        .map(str::trim)
                        .unwrap_or_default()
                        .to_string();
                    let normalized_task = task.split_whitespace().collect::<Vec<_>>().join(" ");
                    let task_is_neutral = normalized_task.is_empty()
                        || normalized_task.len() < 8
                        || matches!(
                            normalized_task.to_ascii_lowercase().as_str(),
                            "task not captured"
                                | "activity not captured"
                                | "goal not captured"
                                | "context not captured"
                                | "status unavailable"
                                | "waiting for a clear task"
                                | "no task declared"
                                | "no active work"
                                | "ready"
                                | "idle"
                                | "working"
                                | "unknown"
                        );
                    if task_is_neutral && context.starts_with("Keep this pane focused on ") {
                        record.insert(
                            "context".to_string(),
                            serde_json::Value::String(String::new()),
                        );
                        record.insert(
                            "contextSource".to_string(),
                            serde_json::Value::String("missing".to_string()),
                        );
                        record.remove("mainUserAsk");
                        continue;
                    }
                    if context.is_empty() {
                        record.insert(
                            "contextSource".to_string(),
                            serde_json::Value::String("missing".to_string()),
                        );
                    }
                }
            }
            serde_json::to_string(&payload).map_err(|error| error.to_string())?
        }
        Err(_) => contents,
    };

    let root = std::env::var_os("TERMFLEET_COCKPIT_SNAPSHOT_PATH")
        .map(std::path::PathBuf::from)
        .and_then(|path| path.parent().map(std::path::Path::to_path_buf))
        .or_else(|| crate::pty::data_root_dir().map(|dir| dir.join("agent-status")))
        .ok_or_else(|| "Could not resolve data directory".to_string())?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    let snapshot = std::env::var_os("TERMFLEET_COCKPIT_SNAPSHOT_PATH")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| root.join("cockpit-snapshot.json"));
    let temporary = snapshot.with_extension("json.tmp");
    fs::write(&temporary, contents.as_bytes()).map_err(|error| error.to_string())?;
    fs::rename(&temporary, &snapshot).map_err(|error| error.to_string())?;

    let trace = root.join("cockpit-header-trace.jsonl");
    let incoming_bytes = contents.len() as u64 + 1;
    if fs::metadata(&trace)
        .map(|metadata| metadata.len().saturating_add(incoming_bytes) > MAX_TRACE_BYTES)
        .unwrap_or(false)
    {
        let previous = root.join("cockpit-header-trace.jsonl.1");
        let _ = fs::remove_file(&previous);
        fs::rename(&trace, &previous).map_err(|error| error.to_string())?;
    }
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(trace)
        .map_err(|error| error.to_string())?;
    writeln!(file, "{contents}").map_err(|error| error.to_string())?;

    Ok(())
}

/// Path of the durable workspace-layout mirror. Lives next to the per-session
/// scrollback so the tab→session mapping survives a localStorage wipe (verifier
/// `RESET_STATE`, dev↔release origin change, browser data clear).
pub(crate) fn workspace_layout_file() -> Result<PathBuf, String> {
    let root = crate::pty::data_root_dir()
        .ok_or_else(|| "Could not resolve data directory".to_string())?;
    use std::os::unix::fs::DirBuilderExt;
    if !root.exists() {
        fs::DirBuilder::new().recursive(true).mode(0o700).create(&root).map_err(|error| error.to_string())?;
    }
    Ok(root.join("workspace.json"))
}

#[tauri::command]
pub fn workspace_layout_save(contents: String) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let path = workspace_layout_file()?;
    let source_lock = crate::mutation_lock::MutationLock::acquire(&path)?;
    let parent = path.parent().ok_or("Workspace parent is unavailable")?;
    let metadata = fs::symlink_metadata(parent).map_err(|error| error.to_string())?;
    if !metadata.is_dir() || metadata.uid() != unsafe { libc::geteuid() }
        || fs::canonicalize(parent).ok().as_deref() != Some(parent) {
        return Err("Workspace parent is not a canonical owned secure directory".into());
    }
    let validate_destination = || -> Result<(), String> {
        match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_file() && meta.uid() == unsafe { libc::geteuid() }
                && meta.nlink() == 1 && meta.mode() & 0o022 == 0 => Ok(()),
            Ok(_) => Err("Workspace destination is not an owned secure regular file".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    };
    validate_destination()?;
    // A unique create_new temporary cannot follow the historical json.tmp link.
    let tmp = parent.join(format!(".workspace-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_CLOEXEC).open(&tmp).map_err(|error| error.to_string())?;
        file.write_all(contents.as_bytes()).and_then(|_| file.sync_all()).map_err(|error| error.to_string())?;
        source_lock.validate()?;
        validate_destination()?;
        fs::rename(&tmp, &path).map_err(|error| error.to_string())?;
        fs::File::open(parent).and_then(|directory| directory.sync_all()).map_err(|error| error.to_string())
    })();
    if result.is_err() { let _ = fs::remove_file(&tmp); }
    result
}

#[tauri::command]
pub fn workspace_layout_load() -> Result<Option<String>, String> {
    let path = workspace_layout_file()?;
    match fs::read_to_string(&path) {
        Ok(contents) => Ok(Some(contents)),
        Err(ref error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn workspace_persisted_sessions() -> Vec<crate::pty::PersistedSessionSummary> {
    crate::pty::list_persisted_sessions()
}


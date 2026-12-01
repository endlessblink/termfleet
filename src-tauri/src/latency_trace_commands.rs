//! Terminal latency trace and geometry diagnostics Tauri commands.

use crate::daemon::{daemon_socket_path, DaemonRequest};
use crate::daemon_ipc::{self, LocalStream};
use crate::platform_paths;
use serde::Deserialize;
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::sync::mpsc::{self, Sender};
use std::sync::OnceLock;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DaemonInputEvent {
    id: String,
    data: String,
    seq_ids: Option<Vec<u64>>,
}

pub const DAEMON_INPUT_EVENT: &str = "terminal-workspace-daemon-input";
pub const TERMINAL_LATENCY_TRACE_EVENT: &str = "terminal-workspace-latency-trace";
static DAEMON_INPUT_SENDER: OnceLock<Sender<DaemonInputEvent>> = OnceLock::new();
static LATENCY_TRACE_RETENTION_CLEANUP: OnceLock<()> = OnceLock::new();

pub fn start_daemon_input_worker() {
    let _ = DAEMON_INPUT_SENDER.get_or_init(|| {
        let (sender, receiver) = mpsc::channel::<DaemonInputEvent>();
        std::thread::spawn(move || {
            let mut streams = HashMap::<String, LocalStream>::new();
            for payload in receiver {
                trace_terminal_latency(
                    "tauri.daemon.input.worker.write.start",
                    &format!(
                        "id={} bytes={} seq_ids={:?}",
                        payload.id,
                        payload.data.len(),
                        payload.seq_ids
                    ),
                );
                if let Err(error) = write_daemon_input_stream(
                    &mut streams,
                    payload.id.clone(),
                    payload.data,
                    payload.seq_ids,
                ) {
                    streams.remove(&payload.id);
                    eprintln!("terminal workspace daemon input write failed: {error}");
                    trace_terminal_latency("tauri.daemon.input.worker.write.failed", &error);
                } else {
                    trace_terminal_latency("tauri.daemon.input.worker.write.end", "{}");
                }
            }
        });
        sender
    });
}

fn write_daemon_input_stream(
    streams: &mut HashMap<String, LocalStream>,
    id: String,
    data: String,
    seq_ids: Option<Vec<u64>>,
) -> Result<(), String> {
    let bytes = data.into_bytes();
    let input_observation=crate::session_native::capture_input(&id,&bytes);
    for attempt in 0..2 {
        if !streams.contains_key(&id) {
            streams.insert(id.clone(), open_daemon_input_stream(&id)?);
        }

        let stream = streams
            .get_mut(&id)
            .ok_or_else(|| format!("input stream for {id} was not opened"))?;

        match stream.write_all(&bytes) {
            Ok(()) => {crate::session_native::commit_input(&id,input_observation);return Ok(());}
            Err(error) if attempt == 0 => {
                streams.remove(&id);
                trace_terminal_latency(
                    "tauri.daemon.input.stream.reopen",
                    &format!("id={id} seq_ids={seq_ids:?} error={error}"),
                );
            }
            Err(error) => {
                streams.remove(&id);
                return Err(error.to_string());
            }
        }
    }

    Err(format!("input stream write failed for {id}"))
}

fn open_daemon_input_stream(id: &str) -> Result<LocalStream, String> {
    let socket_path = daemon_socket_path();
    let mut stream = daemon_ipc::connect(&socket_path).map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(std::time::Duration::from_millis(700)))
        .map_err(|error| error.to_string())?;
    let request = serde_json::to_vec(&DaemonRequest::InputStream { id: id.to_string() })
        .map_err(|error| error.to_string())?;
    stream
        .write_all(&request)
        .and_then(|()| stream.write_all(b"\n"))
        .map_err(|error| error.to_string())?;
    trace_terminal_latency("tauri.daemon.input.stream.open", &format!("id={id}"));
    Ok(stream)
}

pub fn handle_daemon_input_event(payload: &str) {
    let payload = match serde_json::from_str::<DaemonInputEvent>(payload) {
        Ok(payload) => payload,
        Err(error) => {
            eprintln!("terminal workspace daemon input payload parse failed: {error}");
            return;
        }
    };

    trace_terminal_latency(
        "tauri.daemon.input.event.receive",
        &daemon_input_trace_details(&payload),
    );

    if let Some(sender) = DAEMON_INPUT_SENDER.get() {
        trace_terminal_latency(
            "tauri.daemon.input.event.parsed",
            &format!(
                "id={} bytes={} seq_ids={:?}",
                payload.id,
                payload.data.len(),
                payload.seq_ids
            ),
        );
        if sender.send(payload).is_ok() {
            trace_terminal_latency("tauri.daemon.input.event.queued", "{}");
            return;
        }
    }

    eprintln!("terminal workspace daemon input worker is unavailable");
}

pub(crate) fn daemon_input_trace_details(payload: &DaemonInputEvent) -> String {
    format!(
        "id={} bytes={} seq_ids={:?}",
        payload.id,
        payload.data.len(),
        payload.seq_ids
    )
}

pub fn handle_terminal_latency_trace_event(payload: &str) {
    if !terminal_latency_trace_enabled() {
        return;
    }

    let mut value = match serde_json::from_str::<serde_json::Value>(payload) {
        Ok(value) => value,
        Err(error) => {
            eprintln!("terminal workspace latency trace payload parse failed: {error}");
            return;
        }
    };

    sanitize_latency_trace_value(&mut value);
    if let Some(object) = value.as_object_mut() {
        object.insert("rustEpochMs".to_string(), serde_json::json!(epoch_ms()));
    }

    if let Ok(line) = serde_json::to_string(&value) {
        append_latency_trace_line(&line);
    }
}

pub(crate) fn sanitize_latency_trace_value(value: &mut serde_json::Value) {
    if let Some(object) = value.as_object_mut() {
        let names = object.keys().cloned().collect::<Vec<_>>();
        for name in names {
            let field = name.to_ascii_lowercase();
            if matches!(field.as_str(), "data" | "datapreview" | "text" | "output" | "command" | "paste" | "payload" | "key")
                || field.ends_with("preview")
                || field.ends_with("payload")
            {
                if field == "data" {
                    if let Some(data) = object.get(&name).and_then(serde_json::Value::as_str) {
                        object.insert("dataLength".into(), serde_json::json!(data.len()));
                    }
                } else if field == "key" {
                    if let Some(key) = object.get(&name).and_then(serde_json::Value::as_str) {
                        object.insert("keyCategory".into(), serde_json::json!(
                            if key.chars().count() == 1 { "printable" } else { "named" }
                        ));
                    }
                }
                object.remove(&name);
            } else if let Some(nested) = object.get_mut(&name) {
                sanitize_latency_trace_value(nested);
            }
        }
    } else if let Some(items) = value.as_array_mut() {
        for item in items {
            sanitize_latency_trace_value(item);
        }
    }
}

pub fn trace_terminal_latency(label: &str, details: &str) {
    if !terminal_latency_trace_enabled() {
        return;
    }

    let line = serde_json::json!({
        "label": label,
        "rustEpochMs": epoch_ms(),
        "details": truncate_trace_detail(details),
    });
    append_latency_trace_line(&line.to_string());
}

fn truncate_trace_detail(details: &str) -> String {
    const MAX_TRACE_DETAIL: usize = 160;
    if details.len() <= MAX_TRACE_DETAIL {
        return details.to_string();
    }
    let boundary = details
        .char_indices()
        .map(|(index, _)| index)
        .take_while(|index| *index <= MAX_TRACE_DETAIL)
        .last()
        .unwrap_or(0);
    format!("{}...", &details[..boundary])
}

fn append_latency_trace_line(line: &str) {
    const MAX_TRACE_FILE_BYTES: u64 = 1024 * 1024;
    const TRACE_TAIL_BYTES: usize = 512 * 1024;
    cleanup_stale_latency_trace_files();
    let path = platform_paths::latency_trace_path(
        std::process::id(),
        &current_thread_trace_id(),
    );
    if let Ok(metadata) = fs::metadata(&path) {
        if metadata.len() >= MAX_TRACE_FILE_BYTES {
            let _ = trim_latency_trace_file(&path, TRACE_TAIL_BYTES);
        }
    }
    let _ = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .and_then(|mut file| writeln!(file, "{line}"));
}

pub(crate) fn trim_latency_trace_file(path: &std::path::Path, keep_bytes: usize) -> std::io::Result<()> {
    let contents = fs::read(path)?;
    let start = contents.len().saturating_sub(keep_bytes);
    let start = contents[start..]
        .iter()
        .position(|byte| *byte == b'\n')
        .map(|offset| start + offset + 1)
        .unwrap_or(contents.len());
    fs::write(path, &contents[start..])
}

fn cleanup_stale_latency_trace_files() {
    LATENCY_TRACE_RETENTION_CLEANUP.get_or_init(|| {
        const RETENTION: std::time::Duration = std::time::Duration::from_secs(2 * 24 * 60 * 60);
        let directory = std::env::temp_dir();
        let Ok(entries) = fs::read_dir(directory) else {
            return;
        };
        let now = std::time::SystemTime::now();
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if !name.starts_with("terminal-workspace-latency-trace-")
                || !name.ends_with(".jsonl")
            {
                continue;
            }
            let Ok(metadata) = entry.metadata() else {
                continue;
            };
            if metadata
                .modified()
                .ok()
                .and_then(|modified| now.duration_since(modified).ok())
                .is_some_and(|age| age > RETENTION)
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    });
}

fn current_thread_trace_id() -> String {
    format!("{:?}", std::thread::current().id())
        .chars()
        .filter(|char| char.is_ascii_alphanumeric())
        .collect::<String>()
}

fn epoch_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

#[tauri::command]
pub fn terminal_latency_trace_enabled() -> bool {
    std::env::var_os("TERMINAL_WORKSPACE_TRACE_LATENCY").is_some()
}

/// Cap for the always-on geometry log. It is a diagnostic ring, not an archive.
const GEOMETRY_LOG_MAX_BYTES: u64 = 8 * 1024 * 1024;
/// How much of the newest evidence to keep when the log overflows. Deleting the whole
/// file dropped the live key-routing records mid-session, and the newest lines are the
/// ones being diagnosed.
const GEOMETRY_LOG_KEEP_BYTES: usize = 1024 * 1024;
pub(crate) const GEOMETRY_LOG_RETENTION: std::time::Duration = std::time::Duration::from_secs(2 * 24 * 60 * 60);
static GEOMETRY_LOG_RETENTION_CLEANUP: OnceLock<()> = OnceLock::new();

pub(crate) fn log_is_expired(modified: std::time::SystemTime, now: std::time::SystemTime) -> bool {
    now.duration_since(modified)
        .map(|age| age >= GEOMETRY_LOG_RETENTION)
        .unwrap_or(false)
}

fn cleanup_expired_geometry_log(path: &std::path::Path) {
    GEOMETRY_LOG_RETENTION_CLEANUP.get_or_init(|| {
        if let Ok(metadata) = fs::metadata(path) {
            if metadata
                .modified()
                .map(|modified| log_is_expired(modified, std::time::SystemTime::now()))
                .unwrap_or(false)
            {
                let _ = fs::remove_file(path);
            }
        }
    });
}

/// The tail of `data` starting on a whole line, keeping at most `keep` bytes.
pub(crate) fn keep_log_tail(data: &[u8], keep: usize) -> &[u8] {
    if data.len() <= keep {
        return data;
    }
    let start = data.len() - keep;
    match data[start..].iter().position(|byte| *byte == b'\n') {
        Some(offset) => &data[start + offset + 1..],
        None => data,
    }
}

/// Append one JSON line of live terminal geometry / key-routing to the geometry log.
///
/// Always on (unlike the env-gated latency trace) because the recurring failures in
/// this area were invisible from outside: a card wider than its grid, a canvas whose
/// backing store disagreed with its CSS box, a scroll key claimed where the grid held
/// no scrollback. Reading that state live beats asking the operator to reproduce it.
/// Best-effort by design: diagnostics must never affect terminal I/O.
#[tauri::command]
pub fn terminal_geometry_log(line: String) {
    use std::io::Write;
    let path = crate::platform_paths::terminal_geometry_log_path();
    cleanup_expired_geometry_log(&path);
    if let Ok(meta) = std::fs::metadata(&path) {
        if meta.len() > GEOMETRY_LOG_MAX_BYTES {
            if let Ok(data) = std::fs::read(&path) {
                let tail = keep_log_tail(&data, GEOMETRY_LOG_KEEP_BYTES);
                let _ = std::fs::write(&path, tail);
            }
        }
    }
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = writeln!(file, "{line}");
    }
}


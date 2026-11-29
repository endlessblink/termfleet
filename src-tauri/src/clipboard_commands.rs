//! Clipboard read/write and paste diagnostics Tauri commands.

const CLIPBOARD_READ_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(1500);
const CLIPBOARD_WRITE_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(2000);

/// Read the OS clipboard's text from the backend, NOT the webview.
///
/// `navigator.clipboard.readText()` is unreliable/blocked inside a WebKitGTK
/// webview (copy via writeText works, read does not), which is why Ctrl+Shift+V
/// text paste kept breaking. We read the real X11/Wayland clipboard here instead.
///
/// This is an `async` command on purpose: a *synchronous* clipboard read can
/// deadlock the GTK main thread on WebKitGTK (tauri-apps/plugins-workspace#2267).
/// Running `tokio::process` keeps it off the blocking path. Returns "" (not an
/// error) when the clipboard has no text — e.g. it holds an image — so the caller
/// can fall back to forwarding Ctrl-V (`\x16`) and let the agent read the image.
#[tauri::command]
pub async fn clipboard_read_text(corr_id: Option<String>) -> Result<String, String> {
    let cid = corr_id.unwrap_or_default();
    // Wayland first, then X11. Each returns text only; on an image-only clipboard
    // they exit non-zero / empty, so we surface "" and let the image path run.
    let attempts: [(&str, &[&str]); 3] = [
        ("wl-paste", &["--no-newline", "--type", "text/plain"]),
        ("xclip", &["-selection", "clipboard", "-o"]),
        ("xsel", &["--clipboard", "--output"]),
    ];
    for (bin, args) in attempts {
        // Only a SUCCESSFUL read is authoritative. A non-zero exit means either the
        // wrong display server (e.g. wl-paste on X11) or no text on the clipboard —
        // both indistinguishable here — so fall through to the next tool, and only
        // report "" (→ image/agent path) once every tool has been tried.
        let start = std::time::Instant::now();
        // Bounded: xclip/xsel block forever when the selection owner is gone or
        // slow, which used to wedge every later paste (paste-debug.log 2026-10-01).
        // kill_on_drop reaps the child when the timeout drops the future.
        let read = tokio::time::timeout(
            CLIPBOARD_READ_TIMEOUT,
            tokio::process::Command::new(bin)
                .args(args)
                .stdin(std::process::Stdio::null())
                .kill_on_drop(true)
                .output(),
        )
        .await;
        let read = match read {
            Ok(read) => read,
            Err(_) => {
                plog(
                    &cid,
                    &format!(
                        "backend.read TIMEOUT tool={} ms={} -> empty (agent path)",
                        bin,
                        start.elapsed().as_millis()
                    ),
                );
                // A hung owner hangs the next tool too; answer "" now.
                return Ok(String::new());
            }
        };
        match read {
            Ok(output) if output.status.success() => {
                let text = String::from_utf8_lossy(&output.stdout).to_string();
                plog(
                    &cid,
                    &format!(
                        "backend.read OK tool={} len={} ms={} display={}",
                        bin,
                        text.len(),
                        start.elapsed().as_millis(),
                        display_backend()
                    ),
                );
                return Ok(text);
            }
            Ok(output) => plog(
                &cid,
                &format!(
                    "backend.read miss tool={} exit={:?} stderr={:?} ms={}",
                    bin,
                    output.status.code(),
                    String::from_utf8_lossy(&output.stderr).trim(),
                    start.elapsed().as_millis()
                ),
            ),
            Err(err) => plog(
                &cid,
                &format!(
                    "backend.read spawn-fail tool={} err={} ms={}",
                    bin,
                    err,
                    start.elapsed().as_millis()
                ),
            ),
        }
    }
    plog(
        &cid,
        &format!(
            "backend.read EMPTY (all tools exhausted) display={}",
            display_backend()
        ),
    );
    Ok(String::new())
}

/// Write text to the OS clipboard from the backend, NOT the webview.
///
/// `navigator.clipboard.writeText()` is unreliable in WebKitGTK (tauri#10835), so
/// copying inside the app would silently not land on the clipboard. We set the
/// real X11/Wayland selection here. The clipboard tools daemonize themselves to
/// keep serving the selection after we return, so a later `clipboard_read_text`
/// (or any app) can read it.
#[tauri::command]
pub async fn clipboard_write_text(text: String, corr_id: Option<String>) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    // One write at a time. Concurrent writes each start a clipboard tool that
    // grabs ownership, and whichever finishes last wins — a burst of ~20 left the
    // clipboard holding stale or empty text (2026-09-30).
    static CLIPBOARD_WRITE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _serialized = CLIPBOARD_WRITE_LOCK.lock().await;
    let cid = corr_id.unwrap_or_default();
    let attempts: [(&str, &[&str]); 3] = [
        ("wl-copy", &[]),
        ("xclip", &["-selection", "clipboard"]),
        ("xsel", &["--clipboard", "--input"]),
    ];
    for (bin, args) in attempts {
        let start = std::time::Instant::now();
        let spawned = tokio::process::Command::new(bin)
            .args(args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
        let mut child = match spawned {
            Ok(child) => child,
            Err(err) => {
                plog(
                    &cid,
                    &format!("backend.write spawn-fail tool={} err={}", bin, err),
                );
                continue; // tool not installed / wrong display server
            }
        };
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(text.as_bytes()).await;
            let _ = stdin.shutdown().await; // close stdin so the tool takes ownership
        }
        // The foreground process forks a daemon to serve the selection and exits;
        // waiting on it returns promptly while the daemon keeps the clipboard set.
        // Bounded so a stuck tool can't hold the write lock forever.
        if tokio::time::timeout(CLIPBOARD_WRITE_TIMEOUT, child.wait())
            .await
            .is_err()
        {
            let _ = child.kill().await;
            plog(&cid, &format!("backend.write TIMEOUT tool={}", bin));
        }
        plog(
            &cid,
            &format!(
                "backend.write OK tool={} len={} ms={} display={}",
                bin,
                text.len(),
                start.elapsed().as_millis(),
                display_backend()
            ),
        );
        return Ok(());
    }
    plog(
        &cid,
        &format!(
            "backend.write FAILED (no clipboard tool) display={}",
            display_backend()
        ),
    );
    Err("no clipboard tool available".into())
}

/// Path of the rolling paste-diagnostics log (so the user/agent can `tail` it).
pub fn paste_log_path() -> std::path::PathBuf {
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("terminal-workspace")
        .join("paste-debug.log")
}

/// Active display server, logged on every clipboard op so X11/Wayland mismatches
/// (e.g. wl-paste failing on X11) are obvious in the trace.
fn display_backend() -> &'static str {
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        "wayland"
    } else if std::env::var_os("DISPLAY").is_some() {
        "x11"
    } else {
        "none"
    }
}

/// Append a correlated diagnostic line: `<ts> corr=<id> <msg>`. The correlation id
/// (generated per copy/paste in the frontend) threads the webview keystroke, this
/// backend read/write, and the PTY injection into one ordered trace.
fn plog(corr_id: &str, msg: &str) {
    append_paste_log(&format!(
        "corr={} {}",
        if corr_id.is_empty() { "-" } else { corr_id },
        msg
    ));
}

pub(crate) fn sanitize_paste_log_line(line: &str) -> String {
    const MAX_LINE_BYTES: usize = 900;
    let mut out = String::with_capacity(line.len().min(MAX_LINE_BYTES));
    for ch in line.chars() {
        let mapped = if ch == '\n' || ch == '\r' || ch == '\t' {
            ' '
        } else if ch.is_ascii_graphic() || ch == ' ' {
            ch
        } else {
            '?'
        };
        if out.len() + mapped.len_utf8() > MAX_LINE_BYTES {
            out.push_str("...");
            break;
        }
        out.push(mapped);
    }
    out
}

fn rotate_paste_log_if_needed(path: &std::path::Path) {
    const MAX_LOG_BYTES: u64 = 256 * 1024;
    if std::fs::metadata(path)
        .map(|metadata| metadata.len() <= MAX_LOG_BYTES)
        .unwrap_or(true)
    {
        return;
    }
    let rotated = path.with_extension("log.1");
    let _ = std::fs::rename(path, rotated);
}

/// Append one timestamped ASCII diagnostic line. Best-effort, never fails a paste.
pub(crate) fn append_paste_log(line: &str) {
    use std::io::Write;
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = paste_log_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    rotate_paste_log_if_needed(&path);
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = writeln!(f, "{ms} {}", sanitize_paste_log_line(line));
    }
}

/// Frontend hook into the same paste-diagnostics log so a single ordered trace
/// captures both the React paste path and the backend clipboard read.
#[tauri::command]
pub fn paste_debug_log(line: String) {
    append_paste_log(&format!("ui.{line}"));
}


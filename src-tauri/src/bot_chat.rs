//! A bot's chat for the keeper: the old file, or the conversation record of a moved bot. Read only.
//! The record's rules are the ones of termcontrol/core/chat-lines.mjs (a test compares both readers on one record):
//! exact lines by their order, a later version or an erase in place of the first, and what still waits in the inbox.
//! Anything unreadable, refused or not private is an error, never an empty or older chat.
use super::helper_owner::{bounded_bytes_at, json_at, open_at};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};

type Fault = &'static str;
const INBOX_LIMIT: usize = 4096;

/// Which store this bot has. Only a missing choice means the old file.
fn on_record(bot: &File) -> Result<bool, Fault> {
    let name = c"chat-store.json";
    let mut stat: libc::stat = unsafe { std::mem::zeroed() };
    // SAFETY: the fd and the NUL-terminated name outlive the call; stat is written on success only.
    if unsafe { libc::fstatat(bot.as_raw_fd(), name.as_ptr(), &mut stat, libc::AT_SYMLINK_NOFOLLOW) } != 0 {
        return if std::io::Error::last_os_error().raw_os_error() == Some(libc::ENOENT) { Ok(false) } else { Err("admission_receipt") };
    }
    let choice = json_at(bot, "chat-store.json", 4096)?;
    if choice["version"] == 1 && choice["store"] == "record" { Ok(true) } else { Err("admission_receipt") }
}

/// The file whose lock every writer of this chat holds (chat-store.mjs, `lock`).
pub(super) fn lock_source(bot: &File, folder: &Path) -> Result<PathBuf, Fault> {
    Ok(folder.join(if on_record(bot)? { "chat-record" } else { "chat.jsonl" }))
}

/// The whole chat as the bytes of one file of lines.
pub(super) fn bytes(bot: &File, limit: u64) -> Result<Vec<u8>, Fault> {
    if !on_record(bot)? { return bounded_bytes_at(bot, "chat.jsonl", limit); }
    let text = record_lines(bot)?.concat();
    if text.is_empty() || text.len() as u64 > limit { return Err("scoped_source_invalid"); }
    Ok(text.into_bytes())
}

struct Entry { id: String, kind: &'static str, row: Option<String>, line: String, order: i64 }

fn entry(id: &str, kind: &'static str, payload: &serde_json::Value) -> Result<Option<Entry>, Fault> {
    let Some(line) = payload["line"].as_str() else { return Ok(None) };
    if line.contains('\n') { return Err("scoped_source_invalid"); }
    let order = payload["order"].as_i64().filter(|n| *n > 0).ok_or("scoped_source_invalid")?;
    Ok(Some(Entry { id: id.into(), kind, row: payload["rowId"].as_str().map(str::to_owned), line: line.into(), order }))
}

/// Envelopes not yet taken by the writer. Listed before the record is read, so nothing moving between them is missed.
fn waiting(record: &File) -> Result<Vec<serde_json::Value>, Fault> {
    let inbox = open_at(record, "inbox", true)?;
    let mut names = Vec::new();
    for item in std::fs::read_dir(format!("/proc/self/fd/{}", inbox.as_raw_fd())).map_err(|_| "scoped_source_invalid")? {
        let name = item.map_err(|_| "scoped_source_invalid")?.file_name().into_string().map_err(|_| "scoped_source_invalid")?;
        if name.starts_with('.') { continue; }
        // A save the writer could not take must be looked at before anything is decided on this chat.
        if !name.ends_with(".json") { return Err("scoped_source_invalid"); }
        names.push(name);
    }
    if names.len() > INBOX_LIMIT { return Err("scoped_source_invalid"); }
    names.sort();
    let mut out = Vec::new();
    for name in names {
        match json_at(&inbox, &name, 1024 * 1024 + 1) {
            Ok(value) => out.push(value),
            // Taken by the writer meanwhile: the record has it. Still there and unreadable: refuse.
            Err(_) if !Path::new(&format!("/proc/self/fd/{}/{name}", inbox.as_raw_fd())).exists() => {}
            Err(fault) => return Err(fault),
        }
    }
    Ok(out)
}

fn record_lines(bot: &File) -> Result<Vec<String>, Fault> {
    let record = open_at(bot, "record", true)?;
    let pending = waiting(&record)?;
    let file = open_at(&record, "record.sqlite", false)?; // private, owned, not a link
    drop(file);
    let db = rusqlite::Connection::open_with_flags(
        format!("/proc/self/fd/{}/record.sqlite", record.as_raw_fd()),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    ).map_err(|_| "scoped_source_invalid")?;
    db.busy_timeout(std::time::Duration::from_secs(2)).map_err(|_| "scoped_source_invalid")?;
    let refused: i64 = db.query_row("SELECT COUNT(*) FROM inbox WHERE status='rejected' AND json_extract(envelope,'$.payload.line') IS NOT NULL", [], |r| r.get(0)).map_err(|_| "scoped_source_invalid")?;
    if refused != 0 { return Err("scoped_source_invalid"); }
    let mut entries = Vec::new();
    {
        let mut query = db.prepare("SELECT id,kind,payload FROM entries WHERE kind IN ('legacy-unknown','owner-message','bot-answer','chat-row','chat-row-change','chat-row-erase') ORDER BY ordinal").map_err(|_| "scoped_source_invalid")?;
        let rows = query.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).map_err(|_| "scoped_source_invalid")?;
        for row in rows {
            let (id, kind, payload) = row.map_err(|_| "scoped_source_invalid")?;
            let kind = match kind.as_str() { "chat-row-change" => "row-change", "chat-row-erase" => "erase", _ => "row" };
            let payload: serde_json::Value = serde_json::from_str(&payload).map_err(|_| "scoped_source_invalid")?;
            entries.extend(entry(&id, kind, &payload)?);
        }
    }
    for envelope in &pending {
        let kind = match envelope["action"].as_str() { Some("row-change") => "row-change", Some("erase") => "erase", Some("message" | "row" | "legacy") => "row", _ => continue };
        entries.extend(entry(envelope["id"].as_str().ok_or("scoped_source_invalid")?, kind, &envelope["payload"])?);
    }
    let (mut seen, mut lines, mut changes) = (HashSet::new(), BTreeMap::new(), HashMap::<String, (i64, String)>::new());
    for e in entries {
        if !seen.insert(e.id) { continue; }
        if e.kind == "row" { lines.insert(e.order, e.line); continue; }
        let row = e.row.ok_or("scoped_source_invalid")?;
        if changes.get(&row).is_none_or(|(order, _)| *order < e.order) { changes.insert(row, (e.order, e.line)); }
    }
    let mut out = Vec::with_capacity(lines.len());
    for (_, mut line) in lines {
        if !changes.is_empty() {
            let value: serde_json::Value = serde_json::from_str(&line).map_err(|_| "scoped_source_invalid")?;
            if let Some((_, changed)) = value["id"].as_str().and_then(|id| changes.get(id)) { line = changed.clone(); }
        }
        line.push('\n');
        out.push(line);
    }
    Ok(out)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    pub(crate) fn try_node(action: &str, folder: &Path, value: &str) -> bool {
        std::process::Command::new("node").arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/lib/move-chat-fixture.mjs")).args([action.as_ref(), folder.as_os_str(), value.as_ref()])
            .stderr(std::process::Stdio::null()).stdout(std::process::Stdio::null()).status().unwrap().success()
    }
    pub(crate) fn node(action: &str, folder: &Path, value: &str) { assert!(try_node(action, folder, value), "{action} failed"); }
    fn node_text(folder: &Path) -> Vec<u8> {
        std::process::Command::new("node").arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/lib/move-chat-fixture.mjs")).arg("text").arg(folder).output().unwrap().stdout
    }
    pub(crate) fn copy(from: &Path, to: &Path) { assert!(std::process::Command::new("cp").arg("-a").arg(from).arg(to).status().unwrap().success()); }
    fn folder(lines: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-chat-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
        let file = dir.join("chat.jsonl");
        std::fs::write(&file, lines).unwrap();
        std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o600)).unwrap();
        dir
    }
    fn read(dir: &Path) -> Result<Vec<u8>, Fault> { bytes(&super::super::helper_owner::directory(dir).unwrap(), 64 * 1024 * 1024) }

    #[test]
    fn the_old_file_is_read_as_before_and_a_broken_choice_is_refused() {
        let lines = "{\"id\":\"a\",\"role\":\"operator\"}\n";
        let dir = folder(lines);
        assert_eq!(read(&dir).unwrap(), lines.as_bytes());
        for broken in ["{", "{\"version\":1,\"store\":\"elsewhere\"}", "{\"version\":2,\"store\":\"record\"}", "{\"version\":1,\"store\":\"record\"}"] {
            let choice = dir.join("chat-store.json");
            std::fs::write(&choice, broken).unwrap();
            std::fs::set_permissions(choice, std::fs::Permissions::from_mode(0o600)).unwrap();
            assert!(read(&dir).is_err(), "{broken} must never fall back to the old file");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    #[ignore = "needs node 22: cargo test -- --ignored moved_bot"]
    fn moved_bot_lines_are_the_ones_the_bridge_reads_waiting_stored_changed_erased_and_refused() {
        let dir = folder("{\"id\":\"a\",\"at\":1,\"role\":\"operator\",\"text\":\"first \u{5e9}\u{5dc}\u{5d5}\u{5dd}\",\"z\":1,\"b\":2}\n{\"id\":\"b\",\"at\":2,\"role\":\"bot\",\"text\":\"answer\"}\n");
        node("move", &dir, "");
        assert_eq!(read(&dir).unwrap(), node_text(&dir));
        for row in ["{\"id\":\"c\",\"at\":3,\"role\":\"operator\",\"text\":\"SECRETWORD\"}", "{\"id\":\"d\",\"at\":4,\"role\":\"activity\",\"text\":\"step\"}"] { node("say", &dir, row); }
        let waiting = read(&dir).unwrap();
        assert_eq!(waiting, node_text(&dir), "while the lines wait in the inbox");
        node("settle", &dir, "");
        assert_eq!(read(&dir).unwrap(), waiting, "and once the writer took them");
        node("erase", &dir, "c");
        let erased = read(&dir).unwrap();
        assert_eq!(erased, node_text(&dir));
        assert!(!String::from_utf8(erased.clone()).unwrap().contains("SECRETWORD"));
        node("settle", &dir, "");
        assert_eq!(read(&dir).unwrap(), erased);
        // A save the writer could not take, a record others can read, a missing record: refused.
        let failed = dir.join("record/inbox/x.json.failed");
        std::fs::write(&failed, "{}").unwrap(); assert!(read(&dir).is_err()); std::fs::remove_file(failed).unwrap();
        assert!(read(&dir).is_ok());
        std::fs::set_permissions(dir.join("record/record.sqlite"), std::fs::Permissions::from_mode(0o644)).unwrap(); assert!(read(&dir).is_err());
        std::fs::remove_dir_all(dir.join("record")).unwrap(); assert!(read(&dir).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}

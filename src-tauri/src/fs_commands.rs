//! Filesystem and project-folder discovery Tauri commands.

use crate::user_config;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    name: String,
    path: String,
    is_dir: bool,
    is_hidden: bool,
}

fn run_folder_picker(command: &str, args: &[String]) -> Result<Option<String>, String> {
    let output = Command::new(command)
        .args(args)
        .output()
        .map_err(|error| error.to_string())?;

    if output.status.success() {
        let selected = String::from_utf8_lossy(&output.stdout);
        return Ok(crate::commands::normalize_selected_folder(&selected));
    }

    if output.status.code() == Some(1) {
        return Ok(None);
    }

    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Err(if stderr.is_empty() {
        format!("{command} exited with status {}", output.status)
    } else {
        stderr
    })
}

#[tauri::command]
pub fn fs_pick_project_folder(current_path: Option<String>) -> Result<Option<String>, String> {
    let start_path = current_path
        .filter(|path| !path.trim().is_empty())
        .or_else(|| dirs::home_dir().map(|path| path.to_string_lossy().to_string()))
        .unwrap_or_else(|| "/".to_string());

    let pickers: [(&str, Vec<String>); 3] = [
        (
            "kdialog",
            vec![
                "--title".to_string(),
                "Choose project folder".to_string(),
                "--getexistingdirectory".to_string(),
                start_path.clone(),
            ],
        ),
        (
            "zenity",
            vec![
                "--file-selection".to_string(),
                "--directory".to_string(),
                "--title=Choose project folder".to_string(),
                format!("--filename={start_path}"),
            ],
        ),
        (
            "yad",
            vec![
                "--file-selection".to_string(),
                "--directory".to_string(),
                "--title=Choose project folder".to_string(),
                format!("--filename={start_path}"),
            ],
        ),
    ];

    let mut failures = Vec::new();
    for (command, args) in pickers {
        match run_folder_picker(command, &args) {
            Ok(selection) => return Ok(selection),
            Err(error) => failures.push(format!("{command}: {error}")),
        }
    }

    Err(format!(
        "Could not open a folder picker. Tried kdialog, zenity, and yad. {}",
        failures.join("; ")
    ))
}

fn validate_contained_path(raw: &str, allowed_roots: &[PathBuf]) -> Result<PathBuf, String> {
    if raw.trim().is_empty() || raw.contains('\0') {
        return Err("Invalid empty or null filesystem path".to_string());
    }
    let candidate = PathBuf::from(raw);
    if !candidate.is_absolute() {
        return Err("Filesystem path must be absolute".to_string());
    }
    if candidate.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("Parent directory traversal (..) is not allowed".to_string());
    }
    if candidate.parent().is_none() {
        return Err("Refusing filesystem root path".to_string());
    }
    let resolved = if candidate.exists() {
        fs::canonicalize(&candidate).map_err(|e| e.to_string())?
    } else if let Some(parent) = candidate.parent() {
        if parent.exists() {
            let cp = fs::canonicalize(parent).map_err(|e| e.to_string())?;
            match candidate.file_name() {
                Some(name) => cp.join(name),
                None => cp,
            }
        } else {
            candidate.clone()
        }
    } else {
        candidate.clone()
    };
    let canonical_roots: Vec<PathBuf> = allowed_roots
        .iter()
        .filter_map(|r| fs::canonicalize(r).ok().or_else(|| Some(r.clone())))
        .collect();
    if canonical_roots.iter().any(|root| resolved.starts_with(root)) {
        Ok(resolved)
    } else {
        Err(format!("Path is outside allowed workspace/user roots: {}", resolved.display()))
    }
}

fn default_allowed_fs_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(home) = dirs::home_dir() {
        roots.push(home);
    }
    let config = user_config::load();
    for configured in user_config::project_roots(&config) {
        roots.push(PathBuf::from(configured));
    }
    roots.push(std::env::temp_dir());
    roots.push(PathBuf::from("/media"));
    roots
}

#[tauri::command]
pub fn fs_list_dir(path: String) -> Result<Vec<FileEntry>, String> {
    let dir = validate_contained_path(&path, &default_allowed_fs_roots())?;
    let read_dir = fs::read_dir(&dir).map_err(|error| error.to_string())?;
    let mut entries = Vec::new();

    for entry in read_dir {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        entries.push(FileEntry {
            is_hidden: name.starts_with('.'),
            name,
            path: entry.path().to_string_lossy().to_string(),
            is_dir: file_type.is_dir(),
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(entries)
}

#[tauri::command]
pub fn fs_find_master_plan_roots() -> Result<Vec<String>, String> {
    fn walk(dir: &std::path::Path, depth: usize, roots: &mut Vec<String>) {
        if depth > 8 {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        let mut has_plan = false;
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if path.is_file() && name == "MASTER_PLAN.md" {
                has_plan = true;
            }
        }
        if has_plan {
            roots.push(dir.to_string_lossy().to_string());
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if path.is_dir()
                && !name.starts_with('.')
                && !matches!(
                    name.as_str(),
                    "node_modules" | "target" | "dist" | "build" | "waha-sessions"
                )
            {
                walk(&path, depth + 1, roots);
            }
        }
    }
    let config = user_config::load();
    let mut roots = Vec::new();
    for configured in user_config::project_roots(&config) {
        let root = PathBuf::from(configured);
        if root.is_dir() {
            walk(&root, 0, &mut roots);
        }
    }
    roots.sort();
    roots.dedup();
    Ok(roots)
}

/// Project folders (git repositories) for the New agent picker, so a project that
/// is not on the map yet can still be found by name. Walks the configured project
/// roots, or else the folder the map's projects share. A repository is one
/// project: its insides (libraries, worktrees) are not listed separately.
#[tauri::command]
pub fn fs_find_project_folders(hints: Vec<String>) -> Result<Vec<String>, String> {
    let config = user_config::load();
    let mut roots: Vec<PathBuf> = user_config::project_roots(&config)
        .into_iter()
        .map(PathBuf::from)
        .collect();
    if roots.is_empty() {
        roots.extend(shared_project_parent(&hints));
    }
    let mut found = Vec::new();
    for root in roots.iter().filter(|root| root.is_dir()) {
        walk_project_folders(root, 0, &mut found);
    }
    found.sort();
    found.dedup();
    Ok(found)
}

const PROJECT_SCAN_MAX_DEPTH: usize = 6;
const PROJECT_SCAN_MAX_RESULTS: usize = 2000;

pub(crate) fn shared_project_parent(hints: &[String]) -> Option<PathBuf> {
    let mut paths = hints.iter().map(PathBuf::from).filter(|path| path.is_absolute());
    let mut common: Vec<std::ffi::OsString> = paths.next()?.parent()?.iter().map(|part| part.to_os_string()).collect();
    for path in paths {
        let parent: Vec<_> = path.parent().map(|parent| parent.iter().map(|part| part.to_os_string()).collect()).unwrap_or_default();
        let shared = common.iter().zip(parent.iter()).take_while(|(a, b)| a == b).count();
        common.truncate(shared);
    }
    // Never scan the whole disk or a bare mount point.
    (common.len() >= 3).then(|| common.iter().collect())
}

fn skip_project_scan_dir(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    name.starts_with('.')
        || matches!(lower.as_str(), "node_modules" | "target" | "dist" | "build" | "vendor" | "waha-sessions")
        || lower.contains("archive")
        || lower.contains("backup")
}

pub(crate) fn walk_project_folders(dir: &std::path::Path, depth: usize, found: &mut Vec<String>) {
    if depth > PROJECT_SCAN_MAX_DEPTH || found.len() >= PROJECT_SCAN_MAX_RESULTS {
        return;
    }
    if depth > 0 && dir.join(".git").exists() {
        found.push(dir.to_string_lossy().to_string());
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) && !skip_project_scan_dir(&name) {
            walk_project_folders(&entry.path(), depth + 1, found);
        }
    }
}

#[tauri::command]
pub fn fs_create(path: String, is_dir: bool) -> Result<(), String> {
    let path = validate_contained_path(&path, &default_allowed_fs_roots())?;
    if is_dir {
        fs::create_dir_all(&path).map_err(|error| error.to_string())
    } else {
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub fn fs_rename(path: String, new_name: String) -> Result<String, String> {
    if new_name.contains('/') || new_name.contains('\\') || new_name.contains('\0') || new_name == "." || new_name == ".." || new_name.trim().is_empty() {
        return Err("New name must be a single non-empty path segment".to_string());
    }

    let source = validate_contained_path(&path, &default_allowed_fs_roots())?;
    let target = source
        .parent()
        .ok_or_else(|| "Cannot rename path without a parent".to_string())?
        .join(new_name);
    fs::rename(&source, &target).map_err(|error| error.to_string())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn fs_delete(path: String) -> Result<(), String> {
    let path = validate_contained_path(&path, &default_allowed_fs_roots())?;
    if path.parent().is_none() {
        return Err("Refusing to delete a filesystem root".to_string());
    }

    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.is_dir() {
        fs::remove_dir_all(&path).map_err(|error| error.to_string())
    } else {
        fs::remove_file(&path).map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub fn fs_read_file(path: String) -> Result<String, String> {
    let path = validate_contained_path(&path, &default_allowed_fs_roots())?;
    fs::read_to_string(path).map_err(|error| error.to_string())
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((triple >> 6) & 0x3f) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(triple & 0x3f) as usize] as char } else { '=' });
    }
    out
}

fn read_project_cover_from_dir(covers_dir: &std::path::Path, project_name: &str) -> Result<Option<String>, String> {
    let trimmed = project_name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Ok(None);
    }
    const EXTS: [(&str, &str); 4] = [
        ("png", "image/png"),
        ("jpg", "image/jpeg"),
        ("jpeg", "image/jpeg"),
        ("webp", "image/webp"),
    ];
    for (ext, mime) in EXTS {
        let candidate = covers_dir.join(format!("{trimmed}.{ext}"));
        if candidate.is_file() {
            let bytes = fs::read(&candidate).map_err(|error| error.to_string())?;
            if bytes.is_empty() || bytes.len() > 8 * 1024 * 1024 {
                continue;
            }
            return Ok(Some(format!("data:{mime};base64,{}", encode_base64(&bytes))));
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn fs_read_project_cover(project_name: String) -> Result<Option<String>, String> {
    let Some(home) = std::env::var_os("HOME") else {
        return Ok(None);
    };
    let covers_dir = PathBuf::from(home).join(".watchpost").join("data").join("covers");
    read_project_cover_from_dir(&covers_dir, &project_name)
}

#[cfg(test)]
mod cover_tests {
    use super::*;

    #[test]
    fn reads_local_cover_as_data_url_and_rejects_traversal() {
        let tmp = std::env::temp_dir().join(format!("tf-cover-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        fs::write(tmp.join("termfleet.png"), b"\x89PNG\r\n").unwrap();

        let found = read_project_cover_from_dir(&tmp, "termfleet").unwrap();
        assert!(found.as_deref().unwrap_or("").starts_with("data:image/png;base64,"));
        assert_eq!(read_project_cover_from_dir(&tmp, "missing").unwrap(), None);
        assert_eq!(read_project_cover_from_dir(&tmp, "../etc/passwd").unwrap(), None);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn validate_contained_path_rejects_traversal_and_outside_roots() {
        let tmp = std::env::temp_dir().join(format!("tf-contain-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let roots = vec![tmp.clone()];
        assert!(validate_contained_path(&tmp.join("file.txt").to_string_lossy(), &roots).is_ok());
        assert!(validate_contained_path("/etc/passwd", &roots).is_err());
        assert!(validate_contained_path(&format!("{}/../etc/passwd", tmp.display()), &roots).is_err());
        assert!(validate_contained_path("/", &roots).is_err());
        let _ = fs::remove_dir_all(&tmp);
    }
}


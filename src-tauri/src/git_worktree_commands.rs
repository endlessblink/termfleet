//! Git worktree inspection, creation, and cleanup Tauri commands.

use crate::commands::{git_output, git_status_facts};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkstreamGitContext {
    pub(crate) cwd: String,
    pub(crate) git_root: Option<String>,
    pub(crate) git_branch: Option<String>,
    pub(crate) git_dirty: Option<bool>,
    pub(crate) git_branch_exists: Option<bool>,
    pub(crate) git_has_commits: Option<bool>,
    pub(crate) git_has_conflicts: Option<bool>,
    pub(crate) worktree_path: Option<String>,
    pub(crate) isolation_status: Option<String>,
    pub(crate) isolation_note: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeCleanupResult {
    pub(crate) status: String,
    pub(crate) note: String,
}


fn sanitize_worktree_segment(value: &str) -> String {
    let mut sanitized = value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>();
    while sanitized.contains("--") {
        sanitized = sanitized.replace("--", "-");
    }
    sanitized.trim_matches('-').to_string()
}

pub(crate) fn worktree_target_for(git_root: &PathBuf, run_id: &str) -> Result<PathBuf, String> {
    let repo_name = git_root
        .file_name()
        .and_then(|name| name.to_str())
        .map(sanitize_worktree_segment)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "repo".to_string());
    let run_segment = sanitize_worktree_segment(run_id);
    if run_segment.is_empty() {
        return Err("Run id is required for dedicated worktree provisioning".to_string());
    }
    let parent = git_root
        .parent()
        .ok_or_else(|| "Git root has no parent directory for worktree storage".to_string())?;
    Ok(parent
        .join(".termfleet-worktrees")
        .join(repo_name)
        .join(run_segment))
}

pub(crate) fn worktree_branch_for(run_id: &str) -> String {
    format!("termfleet/{}", sanitize_worktree_segment(run_id))
}

pub(crate) fn is_managed_termfleet_worktree_path(path: &PathBuf) -> bool {
    path.components().any(|component| {
        component
            .as_os_str()
            .to_str()
            .map(|part| part == ".termfleet-worktrees")
            .unwrap_or(false)
    })
}

fn context_for_cwd(cwd: PathBuf) -> WorkstreamGitContext {
    let cwd = cwd.canonicalize().unwrap_or(cwd);
    let cwd_string = cwd.display().to_string();
    let git_root = git_output(&cwd, &["rev-parse", "--show-toplevel"]);
    let git_branch = git_output(&cwd, &["branch", "--show-current"])
        .or_else(|| git_output(&cwd, &["rev-parse", "--short", "HEAD"]));
    let (git_dirty, git_has_conflicts) = if git_root.is_some() {
        git_status_facts(&cwd)
    } else {
        (None, None)
    };
    let git_branch_exists = git_branch.as_ref().map(|branch| {
        git_output(
            &cwd,
            &["show-ref", "--verify", &format!("refs/heads/{branch}")],
        )
        .is_some()
    });
    let git_has_commits = git_root
        .as_ref()
        .map(|_| git_output(&cwd, &["rev-parse", "--verify", "HEAD"]).is_some());
    let worktree_path = git_root
        .as_ref()
        .and_then(|_| git_output(&cwd, &["rev-parse", "--show-toplevel"]));

    WorkstreamGitContext {
        cwd: cwd_string,
        git_root,
        git_branch,
        git_dirty,
        git_branch_exists,
        git_has_commits,
        git_has_conflicts,
        worktree_path,
        isolation_status: None,
        isolation_note: None,
    }
}

#[tauri::command]
pub fn workstream_git_context(cwd: Option<String>) -> Result<WorkstreamGitContext, String> {
    let cwd = match cwd {
        Some(value) if !value.trim().is_empty() => PathBuf::from(value),
        _ => std::env::current_dir().map_err(|error| error.to_string())?,
    };
    Ok(context_for_cwd(cwd))
}

#[tauri::command]
pub fn workstream_prepare_dedicated_worktree(
    cwd: Option<String>,
    run_id: String,
) -> Result<WorkstreamGitContext, String> {
    let cwd = match cwd {
        Some(value) if !value.trim().is_empty() => PathBuf::from(value),
        _ => std::env::current_dir().map_err(|error| error.to_string())?,
    };
    let base = context_for_cwd(cwd.clone());
    let Some(git_root) = base.git_root.as_ref() else {
        return Ok(WorkstreamGitContext {
            isolation_status: Some("unavailable".to_string()),
            isolation_note: Some("Dedicated worktree requires a Git repository.".to_string()),
            ..base
        });
    };

    let git_root_path = PathBuf::from(git_root);
    let target = worktree_target_for(&git_root_path, &run_id)?;
    if target.exists() {
        let is_ready_worktree = target.join(".git").exists();
        let is_empty = fs::read_dir(&target)
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(false);
        if !is_ready_worktree && !is_empty {
            return Ok(WorkstreamGitContext {
                isolation_status: Some("unavailable".to_string()),
                isolation_note: Some(format!(
                    "Dedicated worktree target already exists and is not empty: {}",
                    target.display()
                )),
                ..base
            });
        }
    }

    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    if !target.join(".git").exists() {
        let branch = worktree_branch_for(&run_id);
        let output = Command::new("git")
            .arg("-C")
            .arg(&git_root_path)
            .args(["worktree", "add", "-b"])
            .arg(&branch)
            .arg(&target)
            .arg("HEAD")
            .output()
            .map_err(|error| error.to_string())?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Ok(WorkstreamGitContext {
                isolation_status: Some("unavailable".to_string()),
                isolation_note: Some(if stderr.is_empty() {
                    "git worktree add failed".to_string()
                } else {
                    stderr
                }),
                ..base
            });
        }
    }

    let mut prepared = context_for_cwd(target.clone());
    prepared.isolation_status = Some("ready".to_string());
    prepared.isolation_note = Some(format!("Dedicated worktree ready at {}", target.display()));
    Ok(prepared)
}

#[tauri::command]
pub fn workstream_remove_dedicated_worktree(path: String) -> Result<WorktreeCleanupResult, String> {
    let target = PathBuf::from(path);
    let target = target.canonicalize().map_err(|error| error.to_string())?;
    if !is_managed_termfleet_worktree_path(&target) {
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: format!(
                "Refusing to remove unmanaged worktree path: {}",
                target.display()
            ),
        });
    }
    if !target.join(".git").exists() {
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: format!(
                "Refusing to remove path without worktree metadata: {}",
                target.display()
            ),
        });
    }
    let dirty = git_output(&target, &["status", "--porcelain"]).unwrap_or_default();
    if !dirty.trim().is_empty() {
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: "Refusing to remove dirty worktree; commit, stash, or clean it first."
                .to_string(),
        });
    }

    let command_cwd = git_output(
        &target,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )
    .map(PathBuf::from)
    .and_then(|path| {
        if path.file_name().and_then(|name| name.to_str()) == Some(".git") {
            path.parent().map(|parent| parent.to_path_buf())
        } else {
            Some(path)
        }
    })
    .ok_or_else(|| "Could not resolve owning Git repository for worktree cleanup".to_string())?;
    let output = Command::new("git")
        .arg("-C")
        .arg(command_cwd)
        .args(["worktree", "remove"])
        .arg(&target)
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Ok(WorktreeCleanupResult {
            status: "blocked".to_string(),
            note: if stderr.is_empty() {
                "git worktree remove failed".to_string()
            } else {
                stderr
            },
        });
    }

    Ok(WorktreeCleanupResult {
        status: "removed".to_string(),
        note: format!("Removed dedicated worktree {}", target.display()),
    })
}


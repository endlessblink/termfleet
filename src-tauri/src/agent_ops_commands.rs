//! Agent ops queue, task run registry, and desktop file opener Tauri commands.

use crate::user_config;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};

const AGENT_OPS_PLAN_FILE: &str = "MASTER_PLAN.md";
const AGENT_OPS_TOOL_FILE: &str = "agent_ops.py";
const AGENT_OPS_UNCONFIGURED: &str =
    "No shared agent queue is configured. Set agentOpsRoot in the TermFleet config file, or TERMFLEET_AGENT_OPS_ROOT.";
const TASK_RUN_REGISTRY_RELATIVE_PATH: &str = ".local/share/terminal-workspace/task-runs.json";

fn task_run_registry_path() -> Result<PathBuf, String> {
    let home =
        std::env::var_os("HOME").ok_or_else(|| "Home directory is unavailable".to_string())?;
    Ok(PathBuf::from(home).join(TASK_RUN_REGISTRY_RELATIVE_PATH))
}

#[tauri::command]
pub fn task_run_registry_read() -> Result<String, String> {
    let path = task_run_registry_path()?;
    match fs::read_to_string(path) {
        Ok(contents) => {
            let value: serde_json::Value = serde_json::from_str(&contents)
                .map_err(|error| format!("Task run registry is invalid: {error}"))?;
            if !value.is_array() {
                return Err("Task run registry must contain an array".to_string());
            }
            Ok(contents)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok("[]".to_string()),
        Err(error) => Err(format!("Could not read task run registry: {error}")),
    }
}

#[tauri::command]
pub fn task_run_registry_write(contents: String) -> Result<(), String> {
    if contents.len() > 256 * 1024 {
        return Err("Task run registry is too large".to_string());
    }
    let value: serde_json::Value = serde_json::from_str(&contents)
        .map_err(|error| format!("Task run registry is invalid: {error}"))?;
    if !value.is_array() {
        return Err("Task run registry must contain an array".to_string());
    }
    let path = task_run_registry_path()?;
    let parent = path
        .parent()
        .ok_or_else(|| "Task run registry has no parent".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create task run registry directory: {error}"))?;
    let lock = path.with_extension("json.lock");
    let _lock = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&lock)
        .map_err(|_| "Task run registry is busy".to_string())?;
    let temp = path.with_extension(format!("json.{}.tmp", std::process::id()));
    let result = (|| {
        fs::write(&temp, contents)
            .map_err(|error| format!("Could not write task run registry: {error}"))?;
        fs::rename(&temp, &path)
            .map_err(|error| format!("Could not promote task run registry: {error}"))
    })();
    let _ = fs::remove_file(&temp);
    let _ = fs::remove_file(&lock);
    result
}

#[tauri::command]
pub fn agent_ops(
    operation: String,
    task_id: Option<String>,
    status: Option<String>,
    agent: Option<String>,
    include_done: Option<bool>,
    note: Option<String>,
    evidence: Option<String>,
) -> Result<serde_json::Value, String> {
    let config = user_config::load();
    let root = user_config::agent_ops_root(&config)
        .ok_or_else(|| AGENT_OPS_UNCONFIGURED.to_string())?;
    let script = PathBuf::from(&root).join(AGENT_OPS_TOOL_FILE);
    let plan = PathBuf::from(&root).join(AGENT_OPS_PLAN_FILE);
    if !script.is_file() || !plan.is_file() {
        return Err(format!(
            "Canonical agent-ops queue is unavailable at {root}"
        ));
    }
    if operation == "authority" {
        return Ok(serde_json::json!({
            "schemaVersion": 1,
            "source": plan.to_string_lossy(),
            "mutationBoundary": script.to_string_lossy(),
        }));
    }
    let readback_task_id = task_id.clone();
    let mut command = Command::new("python3");
    command.arg(&script).arg("--plan").arg(&plan);
    match operation.as_str() {
        "list" => {
            command.arg("list").arg("--json");
            if include_done.unwrap_or(true) {
                command.arg("--all");
            }
        }
        "read" => {
            command
                .arg("read")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--json");
        }
        "validate" => {
            command.arg("validate").arg("--json");
        }
        "claim" => {
            command
                .arg("claim")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--agent")
                .arg(agent.ok_or_else(|| "An agent identity is required".to_string())?);
        }
        "progress" => {
            command
                .arg("progress")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--agent")
                .arg(agent.ok_or_else(|| "An agent identity is required".to_string())?)
                .arg("--note")
                .arg(note.ok_or_else(|| "A progress note is required".to_string())?);
        }
        "done" => {
            command
                .arg("done")
                .arg(task_id.ok_or_else(|| "A task ID is required".to_string())?)
                .arg("--agent")
                .arg(agent.ok_or_else(|| "An agent identity is required".to_string())?)
                .arg("--evidence")
                .arg(evidence.ok_or_else(|| "Completion evidence is required".to_string())?);
        }
        "transition" => {
            let task_id = task_id.ok_or_else(|| "A task ID is required".to_string())?;
            let status = status.ok_or_else(|| "A status is required".to_string())?;
            let agent = agent.ok_or_else(|| "An agent identity is required".to_string())?;
            command
                .arg("transition")
                .arg(task_id)
                .arg("--status")
                .arg(status)
                .arg("--agent")
                .arg(agent)
                .arg("--json");
        }
        _ => return Err("Unsupported canonical agent-ops operation".to_string()),
    }
    let output = command
        .output()
        .map_err(|error| format!("Could not start canonical agent-ops: {error}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    let value: serde_json::Value = if matches!(operation.as_str(), "claim" | "progress" | "done") {
        let mut readback = Command::new("python3");
        readback
            .arg(&script)
            .arg("--plan")
            .arg(&plan)
            .arg("read")
            .arg(readback_task_id.ok_or_else(|| "A task ID is required".to_string())?)
            .arg("--json");
        let read_output = readback
            .output()
            .map_err(|error| format!("Could not read the canonical task back: {error}"))?;
        if !read_output.status.success() {
            return Err(String::from_utf8_lossy(&read_output.stderr)
                .trim()
                .to_string());
        }
        serde_json::from_slice(&read_output.stdout).map_err(|error| {
            format!("Canonical agent-ops read-back returned invalid JSON: {error}")
        })?
    } else {
        serde_json::from_slice(&output.stdout)
            .map_err(|error| format!("Canonical agent-ops returned invalid JSON: {error}"))?
    };
    if value
        .get("schemaVersion")
        .and_then(serde_json::Value::as_u64)
        != Some(1)
    {
        return Err("Canonical agent-ops returned an unsupported schema".to_string());
    }
    Ok(value
        .get("tasks")
        .cloned()
        .map(|tasks| serde_json::json!({"schemaVersion": 1, "tasks": tasks}))
        .or_else(|| {
            value
                .get("task")
                .cloned()
                .map(|task| serde_json::json!({"schemaVersion": 1, "task": task}))
        })
        .unwrap_or(value))
}

#[tauri::command]
pub fn fs_open_external(path: String) -> Result<(), String> {
    let launchers: [(&str, &[&str]); 3] = [("kate", &[]), ("xdg-open", &[]), ("gio", &["open"])];

    for (command, args) in launchers {
        let mut child = Command::new(command);
        child
            .args(args)
            .arg(&path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if child.spawn().is_ok() {
            return Ok(());
        }
    }

    Err(
        "Could not find Kate or another desktop opener (tried kate, xdg-open, and gio)."
            .to_string(),
    )
}

#[tauri::command]
pub fn fs_write_file(path: String, contents: String) -> Result<(), String> {
    fs::write(path, contents).map_err(|error| error.to_string())
}


//! System CPU, memory, and PSI pressure snapshot Tauri commands.

use serde::Serialize;
use std::collections::HashMap;
use std::fs;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemPressureSnapshot {
    cpu_count: usize,
    load_average_1m: Option<f64>,
    mem_total_bytes: Option<u64>,
    mem_available_bytes: Option<u64>,
    swap_total_bytes: Option<u64>,
    swap_free_bytes: Option<u64>,
    swap_used_bytes: Option<u64>,
    cpu_some_avg10: Option<f64>,
    memory_some_avg10: Option<f64>,
    io_some_avg10: Option<f64>,
    procs_running: Option<u64>,
    procs_blocked: Option<u64>,
}

pub(crate) fn parse_meminfo_bytes(contents: &str) -> HashMap<String, u64> {
    contents
        .lines()
        .filter_map(|line| {
            let (key, rest) = line.split_once(':')?;
            let value_kib = rest
                .split_whitespace()
                .next()
                .and_then(|value| value.parse::<u64>().ok())?;
            Some((key.to_string(), value_kib.saturating_mul(1024)))
        })
        .collect()
}

pub(crate) fn parse_pressure_avg10(contents: &str) -> Option<f64> {
    contents
        .lines()
        .find(|line| line.starts_with("some "))
        .and_then(|line| {
            line.split_whitespace()
                .find_map(|part| part.strip_prefix("avg10="))
        })
        .and_then(|value| value.parse::<f64>().ok())
}

fn read_pressure_avg10(path: &str) -> Option<f64> {
    fs::read_to_string(path)
        .ok()
        .and_then(|contents| parse_pressure_avg10(&contents))
}

fn read_load_average_1m() -> Option<f64> {
    fs::read_to_string("/proc/loadavg")
        .ok()
        .and_then(|contents| contents.split_whitespace().next()?.parse::<f64>().ok())
}

fn read_proc_stat_counts() -> (Option<u64>, Option<u64>) {
    let Ok(contents) = fs::read_to_string("/proc/stat") else {
        return (None, None);
    };
    let mut running = None;
    let mut blocked = None;
    for line in contents.lines() {
        if let Some(value) = line.strip_prefix("procs_running ") {
            running = value.trim().parse::<u64>().ok();
        }
        if let Some(value) = line.strip_prefix("procs_blocked ") {
            blocked = value.trim().parse::<u64>().ok();
        }
    }
    (running, blocked)
}

#[tauri::command]
pub fn system_pressure_snapshot() -> SystemPressureSnapshot {
    let meminfo = fs::read_to_string("/proc/meminfo")
        .map(|contents| parse_meminfo_bytes(&contents))
        .unwrap_or_default();
    let swap_total_bytes = meminfo.get("SwapTotal").copied();
    let swap_free_bytes = meminfo.get("SwapFree").copied();
    let swap_used_bytes = match (swap_total_bytes, swap_free_bytes) {
        (Some(total), Some(free)) => Some(total.saturating_sub(free)),
        _ => None,
    };
    let (procs_running, procs_blocked) = read_proc_stat_counts();

    SystemPressureSnapshot {
        cpu_count: std::thread::available_parallelism()
            .map(|count| count.get())
            .unwrap_or(1),
        load_average_1m: read_load_average_1m(),
        mem_total_bytes: meminfo.get("MemTotal").copied(),
        mem_available_bytes: meminfo.get("MemAvailable").copied(),
        swap_total_bytes,
        swap_free_bytes,
        swap_used_bytes,
        cpu_some_avg10: read_pressure_avg10("/proc/pressure/cpu"),
        memory_some_avg10: read_pressure_avg10("/proc/pressure/memory"),
        io_some_avg10: read_pressure_avg10("/proc/pressure/io"),
        procs_running,
        procs_blocked,
    }
}

pub(crate) fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}


//! Terminal grid snapshot, diff, search, scroll, and selection Tauri commands.

use crate::vt_grid::{GridManager, Osc52ClipboardCopy, DEFAULT_COLS, DEFAULT_ROWS};
use tauri::ipc::Channel;
use tauri::State;

#[tauri::command]
pub fn grid_attach(
    grids: State<'_, GridManager>,
    id: String,
    cols: Option<usize>,
    rows: Option<usize>,
    attach_token: Option<String>,
    on_clipboard_copy: Channel<Osc52ClipboardCopy>,
) -> Result<(), String> {
    let cols = cols.filter(|value| *value > 0).unwrap_or(DEFAULT_COLS);
    let rows = rows.filter(|value| *value > 0).unwrap_or(DEFAULT_ROWS);
    crate::daemon::trace_pty("grid.attach", format!("id={id} cols={cols} rows={rows}"));
    grids.attach_with_clipboard(&id, cols, rows, attach_token, Some(on_clipboard_copy))
}

#[tauri::command]
pub fn grid_snapshot(grids: State<'_, GridManager>, id: String) -> Result<String, String> {
    grids.snapshot(&id)
}

/// Live visible text of a pane, for Approve all's last-moment check.
#[tauri::command]
pub fn grid_screen_text(grids: State<'_, GridManager>, id: String) -> Result<String, String> {
    grids.screen_text(&id)
}

#[tauri::command(async)]
pub fn daemon_clean_screen_text(
    grids: State<'_, GridManager>,
    id: String,
) -> Result<String, String> {
    grids.clean_screen_text(&id)
}

#[tauri::command]
pub fn grid_revision(grids: State<'_, GridManager>, id: String) -> Result<u64, String> {
    grids.revision(&id)
}

#[tauri::command]
pub fn grid_feed_status(
    grids: State<'_, GridManager>,
    id: String,
    attach_token: String,
) -> Result<crate::vt_grid::GridFeedStatus, String> {
    grids.feed_status(&id, &attach_token)
}

#[tauri::command]
pub fn grid_selection_text(
    grids: State<'_, GridManager>,
    id: String,
    start_row: i32,
    start_col: usize,
    end_row: i32,
    end_col: usize,
) -> Result<String, String> {
    grids.selection_text(&id, start_row, start_col, end_row, end_col)
}

#[tauri::command]
pub fn grid_detach(grids: State<'_, GridManager>, id: String, attach_token: Option<String>) {
    grids.detach(&id, attach_token.as_deref());
}

#[tauri::command]
pub fn grid_search(
    grids: State<'_, GridManager>,
    id: String,
    query: String,
    case_sensitive: bool,
) -> Result<Vec<crate::search::Match>, String> {
    grids.search(&id, &query, case_sensitive)
}

#[tauri::command]
pub fn grid_resize(
    grids: State<'_, GridManager>,
    id: String,
    cols: usize,
    rows: usize,
) -> Result<(), String> {
    crate::daemon::trace_pty("grid.resize", format!("id={id} cols={cols} rows={rows}"));
    grids.resize(&id, cols, rows)
}

#[tauri::command]
pub fn grid_scroll(grids: State<'_, GridManager>, id: String, delta: i32) -> Result<(), String> {
    crate::daemon::trace_pty("grid.scroll", format!("id={id} delta={delta}"));
    grids.scroll(&id, delta)
}

#[tauri::command]
pub fn grid_scroll_to_bottom(grids: State<'_, GridManager>, id: String) -> Result<(), String> {
    crate::daemon::trace_pty("grid.scroll_to_bottom", format!("id={id}"));
    grids.scroll_to_bottom(&id)
}

#[tauri::command]
pub fn grid_subscribe_diffs(
    grids: State<'_, GridManager>,
    id: String,
    on_diff: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
) -> Result<(), String> {
    grids.subscribe_diffs(&id, on_diff)
}


mod cockpit_health;
mod watchpost_floor;
mod watchpost_api;
mod agent_connect;
mod agent_lifecycle;
mod bidi;
pub mod board_helper_lifecycle;
mod cpu_priority;
mod commands;
mod fs_commands;
mod system_pressure_commands;
mod latency_trace_commands;
mod agent_ops_commands;
mod pty_commands;
mod layout_commands;
mod daemon_commands;
mod grid_commands;
mod git_worktree_commands;
mod clipboard_commands;
mod mutation_lock;
mod child_intake;
mod child_request_claim;
pub mod daemon;
mod daemon_ipc;
mod handoff_native_binding;
mod handoff_native_bridge;
mod handoff_native_resources;
mod handoff_native_host;
mod handoff_native;
mod handoff_native_wire;
mod default_shell;
#[cfg(target_os = "linux")]
mod gtk_keys;
mod native_terminal;
mod pane_process;
mod platform_paths;
mod platform_process;
mod platform_tty;
mod pty;
mod provider_launch_policy;
mod search;
mod scoped_provider_receipt;
mod session_events;
mod session_native;
pub mod startup_menu_input;
mod user_config;
pub mod vt_grid;
#[cfg(target_os = "linux")]
mod webview_snapshot;

use commands::FocusedTerminalState;
use pty::PtyManager;
use tauri::{Listener, Manager, RunEvent, WindowEvent};
use vt_grid::GridManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let focused_terminal = FocusedTerminalState::default();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(PtyManager::new())
        .manage(GridManager::new())
        .manage(focused_terminal.clone())
        .setup(move |app| {
            commands::start_daemon_input_worker();
            child_intake::start();
            app.listen_any(commands::DAEMON_INPUT_EVENT, |event| {
                commands::handle_daemon_input_event(event.payload());
            });
            app.listen_any(commands::TERMINAL_LATENCY_TRACE_EVENT, |event| {
                commands::handle_terminal_latency_trace_event(event.payload());
            });

            // Linux: WebKitGTK eats Tab/Shift+Tab for focus-traversal before JS
            // sees it, so route Tab to the focused terminal at the GTK layer.
            #[cfg(target_os = "linux")]
            {
                if let Some(window) = app.get_webview_window("main") {
                    if let Ok(gtk_window) = window.gtk_window() {
                        gtk_keys::install_terminal_key_interceptor(
                            &gtk_window,
                            focused_terminal.0.clone(),
                            app.handle().clone(),
                        );
                    }
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            agent_connect::agents_connect,
            watchpost_floor::factory_floor_source,
            watchpost_api::watchpost_request,
            cpu_priority::terminal_priority,
            cpu_priority::agent_cpu_share,
            commands::exit_application,
            commands::daemon_status,
            commands::agent_status_read_sidecar,
            session_events::agent_status_events_watch,
            session_native::agent_status_observe_process,
            session_native::agent_status_runtime_event,
            session_native::agent_status_source_snapshot,
            commands::agent_conversation_owner,
            commands::agent_conversation_has_other_owner,
            commands::agent_context_task_title,
            commands::session_transcript_read,
            commands::session_transcript_reply_read,
            commands::session_transcript_head_read,
            commands::session_transcript_context_read,
            commands::pane_foreground_command,
            commands::pane_root_is_idle_shell,
            commands::agent_provider_statuses,
            commands::provider_config_read,
            commands::provider_config_write,
            commands::pane_agent_provider,
            commands::pane_agent_lifecycle,
            commands::pane_agent_runtime_info,
            commands::system_pressure_snapshot,
            commands::workstream_git_context,
            commands::workstream_prepare_dedicated_worktree,
            commands::workstream_remove_dedicated_worktree,
            commands::terminal_latency_trace_enabled,
            commands::terminal_geometry_log,
            commands::daemon_ensure_running,
            commands::daemon_ensure_session,
            commands::daemon_prepare_helper_creation,
            commands::daemon_spawn_prepared_helper,
            commands::child_intake_list,
            commands::child_intake_mark,
            commands::daemon_exclusive_owner_launch,
            commands::handoff_lifecycle_quarantine,
            commands::handoff_unsent_recover,
            commands::handoff_framed_input,
            commands::handoff_provider_register,
            commands::handoff_provider_activate,
            commands::daemon_update_agent_recovery_manifest,
            commands::daemon_write_session,
            commands::daemon_resize_session,
            commands::daemon_snapshot_session,
            commands::daemon_read_session,
            commands::daemon_subscribe_session,
            commands::daemon_unsubscribe_session,
            commands::daemon_get_session_cwd,
            commands::daemon_kill_session,
            commands::daemon_restore_session,
            commands::daemon_list_sessions,
            commands::daemon_list_session_events,
            commands::lifecycle_audit,
            commands::terminal_matrix,
            commands::grid_attach,
            commands::grid_snapshot,
            commands::grid_screen_text,
            commands::daemon_clean_screen_text,
            commands::grid_revision,
            commands::grid_feed_status,
            commands::grid_selection_text,
            commands::grid_search,
            commands::grid_detach,
            commands::grid_resize,
            commands::grid_scroll,
            commands::grid_scroll_to_bottom,
            commands::grid_subscribe_diffs,
            commands::pty_spawn,
            commands::pty_ensure,
            commands::pty_write,
            commands::pty_resize,
            commands::pty_kill,
            commands::pty_forget_persisted_session,
            commands::pty_get_cwd,
            commands::pty_snapshot,
            commands::fs_home_dir,
            commands::clipboard_read_text,
            commands::clipboard_write_text,
            commands::paste_debug_log,
            commands::fs_pick_project_folder,
            commands::fs_list_dir,
            commands::fs_find_project_folders,
            commands::fs_find_master_plan_roots,
            commands::fs_create,
            commands::fs_rename,
            commands::fs_delete,
            commands::fs_read_file,
            commands::fs_read_project_cover,
            commands::agent_ops,
            commands::task_run_registry_read,
            commands::task_run_registry_write,
            commands::fs_open_external,
            commands::fs_write_file,
            commands::cockpit_snapshot_write,
            commands::cockpit_heartbeat_write,
            commands::workspace_layout_save,
            commands::workspace_layout_load,
            commands::workspace_persisted_sessions,
            commands::agent_status_list_sidecars,
            commands::child_requests_take,
            commands::child_requests_window_state,
            commands::child_request_complete,
            native_terminal::native_terminal_capabilities,
            native_terminal::native_terminal_create,
            native_terminal::native_terminal_update,
            native_terminal::native_terminal_destroy,
            commands::set_focused_terminal,
            #[cfg(target_os = "linux")]
            webview_snapshot::capture_webview_snapshot,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_, event| match event {
            RunEvent::WindowEvent { label, event, .. } => match event {
                WindowEvent::CloseRequested { .. } => {
                    eprintln!("termfleet.lifecycle close_requested window={label}");
                }
                WindowEvent::Destroyed => {
                    eprintln!("termfleet.lifecycle destroyed window={label}");
                }
                _ => {}
            },
            RunEvent::ExitRequested { code, .. } => {
                eprintln!("termfleet.lifecycle exit_requested code={code:?}");
            }
            RunEvent::Exit => {
                eprintln!("termfleet.lifecycle exit");
            }
            _ => {}
        });
}

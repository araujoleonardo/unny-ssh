mod adapters;
mod commands;
mod ipc;
mod services;
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }))
        .menu(|app| {
            use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

            let app_name = &app.package_info().name;
            let mac_accel = |key: &'static str| -> Option<&'static str> {
                #[cfg(target_os = "macos")]
                {
                    Some(key)
                }
                #[cfg(not(target_os = "macos"))]
                {
                    let _ = key;
                    None
                }
            };

            let about_item = MenuItem::with_id(
                app,
                "menu:about",
                format!("Sobre o {app_name}"),
                true,
                None::<&str>,
            )?;
            let shortcuts_item = MenuItem::with_id(
                app,
                "menu:shortcuts",
                "Atalhos de teclado",
                true,
                None::<&str>,
            )?;
            let vault_settings_item = MenuItem::with_id(
                app,
                "menu:vault-settings",
                "Configurações do cofre…",
                true,
                Some("CmdOrCtrl+,"),
            )?;
            let lock_vault_item = MenuItem::with_id(
                app,
                "menu:lock-vault",
                "Bloquear cofre",
                true,
                Some("CmdOrCtrl+Shift+L"),
            )?;
            // Cocoa's predefined Quit sends terminate: directly and bypasses
            // the runtime's ExitRequested guard. Route Cmd+Q through the UI.
            let quit_item = MenuItem::with_id(
                app,
                "quit-reviewed",
                format!("Sair do {app_name}"),
                true,
                Some("CmdOrCtrl+Q"),
            )?;

            let new_connection_item = MenuItem::with_id(
                app,
                "menu:new-connection",
                "Nova conexão…",
                true,
                mac_accel("CmdOrCtrl+N"),
            )?;
            let switch_connection_item = MenuItem::with_id(
                app,
                "menu:switch-connection",
                "Trocar conexão…",
                true,
                mac_accel("CmdOrCtrl+K"),
            )?;
            let new_terminal_item = MenuItem::with_id(
                app,
                "menu:new-terminal",
                "Novo terminal",
                true,
                mac_accel("CmdOrCtrl+T"),
            )?;
            let import_profiles_item = MenuItem::with_id(
                app,
                "menu:import-profiles",
                "Importar conexões JSON…",
                true,
                None::<&str>,
            )?;
            let export_profiles_item = MenuItem::with_id(
                app,
                "menu:export-profiles",
                "Exportar conexões JSON…",
                true,
                None::<&str>,
            )?;

            let view_overview_item = MenuItem::with_id(
                app,
                "menu:view-overview",
                "Início",
                true,
                mac_accel("CmdOrCtrl+1"),
            )?;
            let view_docker_item = MenuItem::with_id(
                app,
                "menu:view-docker",
                "Docker",
                true,
                mac_accel("CmdOrCtrl+2"),
            )?;
            let view_monitor_item = MenuItem::with_id(
                app,
                "menu:view-monitor",
                "Monitor de sistema",
                true,
                mac_accel("CmdOrCtrl+3"),
            )?;
            let view_drafts_item = MenuItem::with_id(
                app,
                "menu:view-drafts",
                "Rascunhos",
                true,
                mac_accel("CmdOrCtrl+4"),
            )?;
            let toggle_sidebar_item = MenuItem::with_id(
                app,
                "menu:toggle-sidebar",
                "Alternar painel lateral",
                true,
                mac_accel("CmdOrCtrl+B"),
            )?;
            let toggle_terminal_item = MenuItem::with_id(
                app,
                "menu:toggle-terminal",
                "Alternar terminal",
                true,
                mac_accel("CmdOrCtrl+J"),
            )?;
            let restore_layout_item = MenuItem::with_id(
                app,
                "menu:restore-layout",
                "Restaurar layout",
                true,
                None::<&str>,
            )?;

            #[cfg(target_os = "macos")]
            let file_menu = Submenu::with_items(
                app,
                "Arquivo",
                true,
                &[
                    &new_connection_item,
                    &switch_connection_item,
                    &new_terminal_item,
                    &PredefinedMenuItem::separator(app)?,
                    &import_profiles_item,
                    &export_profiles_item,
                ],
            )?;

            #[cfg(not(target_os = "macos"))]
            let file_menu = Submenu::with_items(
                app,
                "Arquivo",
                true,
                &[
                    &new_connection_item,
                    &switch_connection_item,
                    &new_terminal_item,
                    &PredefinedMenuItem::separator(app)?,
                    &import_profiles_item,
                    &export_profiles_item,
                    &PredefinedMenuItem::separator(app)?,
                    &vault_settings_item,
                    &lock_vault_item,
                    &PredefinedMenuItem::separator(app)?,
                    &quit_item,
                ],
            )?;

            let edit_menu = Submenu::with_items(
                app,
                "Editar",
                true,
                &[
                    &PredefinedMenuItem::undo(app, Some("Desfazer"))?,
                    &PredefinedMenuItem::redo(app, Some("Refazer"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, Some("Recortar"))?,
                    &PredefinedMenuItem::copy(app, Some("Copiar"))?,
                    &PredefinedMenuItem::paste(app, Some("Colar"))?,
                    &PredefinedMenuItem::select_all(app, Some("Selecionar tudo"))?,
                ],
            )?;

            let view_menu = Submenu::with_items(
                app,
                "Visualizar",
                true,
                &[
                    &view_overview_item,
                    &view_docker_item,
                    &view_monitor_item,
                    &view_drafts_item,
                    &PredefinedMenuItem::separator(app)?,
                    &toggle_sidebar_item,
                    &toggle_terminal_item,
                    &restore_layout_item,
                    #[cfg(target_os = "macos")]
                    &PredefinedMenuItem::separator(app)?,
                    #[cfg(target_os = "macos")]
                    &PredefinedMenuItem::fullscreen(app, Some("Tela cheia"))?,
                ],
            )?;

            let window_menu = Submenu::with_items(
                app,
                "Janela",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, Some("Minimizar"))?,
                    &PredefinedMenuItem::maximize(app, Some("Ampliar"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::close_window(app, Some("Fechar janela"))?,
                ],
            )?;

            let help_about_item = MenuItem::with_id(
                app,
                "menu:about",
                format!("Sobre o {app_name}"),
                true,
                None::<&str>,
            )?;
            let help_menu =
                Submenu::with_items(app, "Ajuda", true, &[&help_about_item, &shortcuts_item])?;

            #[cfg(target_os = "macos")]
            let menu = {
                let application = Submenu::with_items(
                    app,
                    app_name,
                    true,
                    &[
                        &about_item,
                        &PredefinedMenuItem::separator(app)?,
                        &vault_settings_item,
                        &lock_vault_item,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::services(app, Some("Serviços"))?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::hide(app, Some(&format!("Ocultar {app_name}")))?,
                        &PredefinedMenuItem::hide_others(app, Some("Ocultar outros"))?,
                        &PredefinedMenuItem::show_all(app, Some("Mostrar tudo"))?,
                        &PredefinedMenuItem::separator(app)?,
                        &quit_item,
                    ],
                )?;
                Menu::with_items(
                    app,
                    &[
                        &application,
                        &file_menu,
                        &edit_menu,
                        &view_menu,
                        &window_menu,
                        &help_menu,
                    ],
                )?
            };

            #[cfg(not(target_os = "macos"))]
            let menu = {
                let _ = about_item;
                Menu::with_items(
                    app,
                    &[&file_menu, &edit_menu, &view_menu, &window_menu, &help_menu],
                )?
            };

            Ok(menu)
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == "quit-reviewed" {
                let _ = app.emit_to("main", "app-close-requested", ());
            } else if let Some(action) = id.strip_prefix("menu:") {
                let _ = app.emit_to("main", "menu-action", action);
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                let state = window.state::<Arc<commands::AppState>>().inner().clone();
                let generation = state.access.load(std::sync::atomic::Ordering::SeqCst);
                if generation == 0 {
                    return;
                }
                let paths = paths.clone();
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let result = services::transfers::Transfers::open_sources(paths);
                    if state.authorize(generation).is_err() {
                        return;
                    }
                    match result.and_then(|sources| {
                        state
                            .transfers
                            .lock()
                            .map_err(|_| ipc::AppError::io())?
                            .selected(generation, sources)
                    }) {
                        Ok(selections) => {
                            let _ = app.emit_to("main", "local-files-selected", selections);
                        }
                        Err(error) => {
                            let _ = app.emit_to("main", "local-files-error", error);
                        }
                    }
                });
            }
        })
        .setup(|app| {
            if let (Some(window), Some(icon)) = (
                app.get_webview_window("main"),
                app.default_window_icon().cloned(),
            ) {
                let _ = window.set_icon(icon);
            }
            adapters::power::watch(app.handle().clone());
            let dir = app.path().app_local_data_dir()?.join("vault");
            #[cfg(debug_assertions)]
            let dir = std::env::var_os("UNNY_SMOKE_DATA_DIR")
                .map(std::path::PathBuf::from)
                .unwrap_or(dir);
            let storage = adapters::storage::Storage::open(dir).map_err(|_| {
                std::io::Error::other("Não foi possível abrir o armazenamento protegido.")
            })?;
            let state = Arc::new(commands::AppState {
                vault: Mutex::new(services::vault::Vault::new(storage)),
                access: std::sync::atomic::AtomicU64::new(0),
                streams: Mutex::default(),
                confirmations: Mutex::default(),
                sessions: Mutex::default(),
                imports: Mutex::default(),
                profile_deletes: Mutex::default(),
                docker: Mutex::default(),
                files: Mutex::default(),
                transfers: Mutex::default(),
            });
            let weak = Arc::downgrade(&state);
            tauri::async_runtime::spawn(async move {
                let mut timer = tokio::time::interval(std::time::Duration::from_secs(30));
                loop {
                    timer.tick().await;
                    let Some(state) = weak.upgrade() else { break };
                    if let Ok(mut imports) = state.imports.lock() {
                        imports.cleanup();
                    }
                    if let Ok(mut transfers) = state.transfers.lock() {
                        transfers.cleanup();
                    }
                }
            });
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::vault_status,
            commands::docker::docker_inventory,
            commands::docker::docker_inspect,
            commands::docker::docker_prepare,
            commands::docker::docker_apply,
            commands::docker::docker_logs,
            commands::docker::docker_stream_action,
            commands::docker::docker_exec,
            commands::docker::compose_list,
            commands::docker::compose_register,
            commands::docker::compose_remove,
            commands::docker::compose_status,
            commands::docker::compose_prepare,
            commands::docker::compose_apply,
            commands::monitor::monitor_snapshot,
            commands::lifecycle::workspace_lock,
            commands::lifecycle::workspace_recover,
            commands::lifecycle::drafts_list,
            commands::lifecycle::draft_read,
            commands::lifecycle::draft_remove,
            commands::lifecycle::draft_restore,
            commands::transfers::transfer_select_files,
            commands::transfers::transfer_select_destination,
            commands::transfers::transfer_upload,
            commands::transfers::transfer_download,
            commands::transfers::transfers_list,
            commands::transfers::transfer_action,
            commands::transfers::finish_window_close,
            commands::files::files_list,
            commands::files::files_terminal,
            commands::files::files_mutate,
            commands::files::document_open,
            commands::files::document_save,
            commands::files::files_release,
            commands::connections::clipboard_write,
            commands::connections::clipboard_read,
            commands::connections::profiles_list,
            commands::profile_backup::profiles_import,
            commands::profile_backup::profiles_export,
            commands::connections::profile_put,
            commands::connections::profile_duplicate,
            commands::connections::profile_delete_prepare,
            commands::connections::profile_delete,
            commands::connections::key_import,
            commands::connections::session_connect,
            commands::connections::sessions_list,
            commands::connections::session_confirm_host,
            commands::connections::session_disconnect,
            commands::connections::session_close,
            commands::connections::terminal_open,
            commands::connections::terminal_action,
            commands::app_info,
            commands::reset_challenge,
            commands::vault_action,
            commands::domain_probe,
            commands::stream_open,
            commands::stream_ack,
            commands::stream_cancel
        ])
        .manage(commands::transfers::ExitApproval::default())
        .build(tauri::generate_context!())
        .expect("Não foi possível iniciar unny-ssh")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if !app
                    .state::<commands::transfers::ExitApproval>()
                    .0
                    .load(std::sync::atomic::Ordering::SeqCst)
                {
                    api.prevent_exit();
                    let _ = app.emit_to("main", "app-close-requested", ());
                }
            }
        });
}

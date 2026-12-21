// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod asset_packs;
mod easylog;
mod easylog_dialogs;
mod log_folders;
mod wcl;

fn main() {
    if std::env::args_os().nth(1).as_deref()
        == Some(std::ffi::OsStr::new("--easylog-admin-install"))
    {
        std::process::exit(easylog::admin_install());
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(wcl::WclState::default())
        .manage(log_folders::FolderState::default())
        .invoke_handler(tauri::generate_handler![
            easylog::easylog_install,
            easylog::easylog_save,
            wcl::wcl_configured,
            wcl::wcl_configure,
            wcl::wcl_disconnect,
            wcl::wcl_report,
            wcl::wcl_events,
            log_folders::log_folder_choose,
            log_folders::log_folder_scan,
            log_folders::log_folder_stat,
            log_folders::log_folder_read,
            log_folders::log_folder_clear
        ])
        .run(context())
        .expect("error while running OpenLogs");
}

fn context() -> tauri::Context {
    let mut context = tauri::generate_context!();
    asset_packs::mount(&mut context);
    let version = context.package_info().version.to_string();
    for window in &mut context.config_mut().app.windows {
        window.title = format!("{} {version}", window.title);
    }
    if std::env::var_os("OPENLOGS_OFFSCREEN").is_some() {
        keep_off_screen(context.config_mut());
    }
    context
}

/// For automated visual checks over the WebView2 DevTools port: the window stays hidden,
/// without focus and without a taskbar button, so it does not disturb the user.
fn keep_off_screen(config: &mut tauri::Config) {
    for window in &mut config.app.windows {
        window.visible = false;
        window.focus = false;
        window.skip_taskbar = true;
    }
}

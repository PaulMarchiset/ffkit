pub mod commands;
pub mod ffmpeg;
pub mod state;

use commands::{encoders, estimate, jobs, presets, probe, settings, system, waveform};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(state::AppState::new())
        .setup(|app| {
            // Load persisted settings into state once, at startup, so the
            // get_settings command stays a pure read (no disk IO / mutation).
            let state = app.state::<state::AppState>();
            settings::load_persisted_settings(app.handle(), state.inner());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            probe::probe_file,
            estimate::estimate_output_size,
            waveform::extract_waveform,
            encoders::detect_encoders,
            jobs::start_job,
            jobs::start_jobs,
            jobs::cancel_job,
            jobs::list_jobs,
            jobs::clear_job,
            settings::get_settings,
            settings::set_settings,
            presets::list_presets,
            presets::save_preset,
            presets::update_preset,
            presets::rename_preset,
            presets::delete_preset,
            presets::apply_preset,
            system::open_path,
            system::open_url,
            system::ffmpeg_version,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

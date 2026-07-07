//! Shared job-event emission.
//!
//! `emit_done` is the single terminal-event emitter, used by both the pre-spawn
//! failure/cancel paths (`commands::jobs`) and the reader's normal completion
//! path (`ffmpeg::reader`). It lived duplicated in both; folded here so the
//! `job-done` payload has exactly one definition.

use tauri::{AppHandle, Emitter};

/// Emit the terminal `job-done` event. `success` is forced to false whenever the
/// job was cancelled, regardless of the process exit code.
pub(crate) fn emit_done(
    app: &AppHandle,
    job_id: &str,
    success: bool,
    cancelled: bool,
    output_path: &str,
    error: &Option<String>,
) {
    let _ = app.emit(
        "job-done",
        serde_json::json!({
            "jobId": job_id,
            "success": success && !cancelled,
            "cancelled": cancelled,
            "outputPath": output_path,
            "error": error,
        }),
    );
}

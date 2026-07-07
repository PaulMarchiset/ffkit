use crate::ffmpeg::events::emit_done;
use crate::ffmpeg::progress::{ProgressAccumulator, ProgressUpdate};
use crate::state::{JobState, JobsMap};
use tauri::{AppHandle, Emitter};
use tauri_plugin_shell::process::CommandEvent;

/// Derived per-tick figures the UI cares about.
#[derive(Clone, Copy, Debug)]
struct ProgressSnapshot {
    percentage: f64,
    eta_secs: f64,
}

fn compute_snapshot(update: &ProgressUpdate, total_ms: Option<i64>) -> ProgressSnapshot {
    let percentage = total_ms
        .filter(|&t| t > 0)
        .map(|t| (update.out_time_ms as f64 / t as f64 * 100.0).min(99.9))
        .unwrap_or(0.0);

    let eta_secs = if update.speed > 0.0 {
        total_ms
            .map(|t| {
                let remaining_ms = (t - update.out_time_ms).max(0);
                remaining_ms as f64 / 1000.0 / update.speed
            })
            .unwrap_or(0.0)
    } else {
        0.0
    };

    ProgressSnapshot { percentage, eta_secs }
}

async fn apply_progress(
    jobs: &JobsMap,
    job_id: &str,
    update: &ProgressUpdate,
    snapshot: ProgressSnapshot,
) {
    let mut jobs = jobs.lock().await;
    if let Some(entry) = jobs.get_mut(job_id) {
        entry.status.progress = snapshot.percentage;
        entry.status.speed = update.speed;
        entry.status.eta_secs = snapshot.eta_secs;
        entry.status.output_size = update.total_size;
    }
}

fn emit_progress(
    app: &AppHandle,
    job_id: &str,
    update: &ProgressUpdate,
    snapshot: ProgressSnapshot,
) {
    let _ = app.emit(
        "job-progress",
        serde_json::json!({
            "jobId": job_id,
            "frame": update.frame,
            "fps": update.fps,
            "speed": update.speed,
            "outTimeMs": update.out_time_ms,
            "totalSize": update.total_size,
            "percentage": snapshot.percentage,
            "etaSecs": snapshot.eta_secs,
            "done": update.done,
        }),
    );
}

fn emit_log(app: &AppHandle, job_id: &str, line: &str) {
    let _ = app.emit(
        "job-log",
        serde_json::json!({ "jobId": job_id, "line": line }),
    );
}

/// Whether a stderr line is a real diagnostic worth surfacing as *the* job
/// error, as opposed to ffmpeg's generic teardown noise. ffmpeg prints the
/// meaningful cause (e.g. "…: Invalid argument", "Could not find tag for
/// codec…") and then boilerplate "Terminating thread… / Task finished with
/// error code…" lines plus a final "Conversion failed!" banner — so the last
/// line is usually the least useful one. Skipping that noise keeps the specific
/// cause as the retained error.
fn is_meaningful_error(line: &str) -> bool {
    let l = line.to_ascii_lowercase();
    if l.contains("terminating thread")
        || l.contains("task finished with error code")
        || l.contains("conversion failed")
    {
        return false;
    }
    const NEEDLES: [&str; 10] = [
        "error",
        "invalid",
        "could not",
        "cannot",
        "unable to",
        "no such",
        "not found",
        "failed",
        "does not",
        "permission denied",
    ];
    NEEDLES.iter().any(|n| l.contains(n))
}

async fn was_cancelled(jobs: &JobsMap, job_id: &str) -> bool {
    let jobs = jobs.lock().await;
    jobs.get(job_id)
        .map(|e| e.status.state == JobState::Cancelled)
        .unwrap_or(false)
}

/// Apply the terminal status and emit job-done. Returns the cloned outputPath
/// + error so the caller doesn't have to re-lock to read them for the event.
async fn finalize(
    jobs: &JobsMap,
    job_id: &str,
    success: bool,
    cancelled: bool,
    last_stderr: Option<String>,
) -> Option<(String, Option<String>)> {
    let mut jobs = jobs.lock().await;
    let entry = jobs.get_mut(job_id)?;

    if !cancelled {
        if success {
            entry.status.state = JobState::Done;
            entry.status.progress = 100.0;
        } else {
            entry.status.state = JobState::Failed;
            entry.status.error = last_stderr;
        }
    }
    entry.child = None;
    Some((entry.status.output_path.clone(), entry.status.error.clone()))
}

/// Drive an ffmpeg sidecar to completion: parse stdout progress, forward
/// stderr as log events, and emit the terminal job-done event.
pub async fn run_job_reader(
    mut rx: tokio::sync::mpsc::Receiver<CommandEvent>,
    job_id: String,
    jobs: JobsMap,
    app: AppHandle,
    total_ms: Option<i64>,
) {
    let mut acc = ProgressAccumulator::new();
    // `last_stderr` is ffmpeg's final line (fallback); `last_error` is the most
    // recent line that actually names a cause — preferred when the job fails.
    let mut last_stderr: Option<String> = None;
    let mut last_error: Option<String> = None;

    while let Some(event) = rx.recv().await {
        match event {
            CommandEvent::Stdout(bytes) => {
                for update in acc.feed(&bytes) {
                    let snapshot = compute_snapshot(&update, total_ms);
                    apply_progress(&jobs, &job_id, &update, snapshot).await;
                    emit_progress(&app, &job_id, &update, snapshot);
                }
            }
            CommandEvent::Stderr(bytes) => {
                let chunk = String::from_utf8_lossy(&bytes);
                // A chunk may carry several lines; scan each so the retained
                // error/last line are true single lines, not a merged blob.
                for raw in chunk.lines() {
                    let line = raw.trim();
                    if line.is_empty() {
                        continue;
                    }
                    last_stderr = Some(line.to_string());
                    if is_meaningful_error(line) {
                        last_error = Some(line.to_string());
                    }
                }
                emit_log(&app, &job_id, &chunk);
            }
            CommandEvent::Terminated(status) => {
                let success = status.code.map(|c| c == 0).unwrap_or(false);
                let cancelled = was_cancelled(&jobs, &job_id).await;
                // Prefer the line that names the cause; fall back to the last
                // line ffmpeg printed if none matched the error heuristic.
                let reason = last_error.clone().or_else(|| last_stderr.clone());
                if let Some((output_path, error)) =
                    finalize(&jobs, &job_id, success, cancelled, reason).await
                {
                    emit_done(&app, &job_id, success, cancelled, &output_path, &error);
                }
                break;
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::is_meaningful_error;

    /// The retained error is the last meaningful line — mirrors the loop in
    /// `run_job_reader` over ffmpeg's real stderr tail for a container mismatch.
    fn pick(stderr: &[&str]) -> Option<String> {
        stderr
            .iter()
            .filter(|l| is_meaningful_error(l))
            .next_back()
            .map(|l| l.to_string())
    }

    #[test]
    fn keeps_the_cause_over_ffmpeg_teardown_noise() {
        // Verbatim tail of a real "H.264 into .gif" failure.
        let stderr = [
            "[vf#0:0 @ 0x1] Error sending frames to consumers: Invalid argument",
            "[vf#0:0 @ 0x1] Task finished with error code: -22 (Invalid argument)",
            "[vf#0:0 @ 0x1] Terminating thread with return code -22 (Invalid argument)",
            "Conversion failed!",
        ];
        assert_eq!(
            pick(&stderr).as_deref(),
            Some("[vf#0:0 @ 0x1] Error sending frames to consumers: Invalid argument"),
        );
    }

    #[test]
    fn recognizes_common_ffmpeg_error_phrasings() {
        assert!(is_meaningful_error(
            "Could not find tag for codec pcm_s16le in stream #1"
        ));
        assert!(is_meaningful_error("in.mp4: No such file or directory"));
        assert!(is_meaningful_error("Unable to find a suitable output format"));
    }

    #[test]
    fn rejects_teardown_and_banner_lines() {
        assert!(!is_meaningful_error("Conversion failed!"));
        assert!(!is_meaningful_error(
            "[vf#0:0 @ 0x1] Task finished with error code: -22 (Invalid argument)"
        ));
        assert!(!is_meaningful_error(
            "[vf#0:0 @ 0x1] Terminating thread with return code -22 (Invalid argument)"
        ));
        assert!(!is_meaningful_error("frame=  10 fps=0.0 q=28.0 size=..."));
    }
}

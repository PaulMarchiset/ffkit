use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;

use crate::ffmpeg::family::EncoderFamily;
use crate::ffmpeg::gpu::{detect_gpus, recommended_concurrency_hardware, recommended_concurrency_software, GpuPresence};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HwEncoder {
    pub name: String,
    pub codec: String,
    /// Display name of the family this encoder belongs to ("NVIDIA", "Intel",
    /// "AMD", "Apple", "VAAPI") — `EncoderFamily::vendor_label()`, exposed so
    /// the frontend can label a per-encoder picker without re-deriving vendor
    /// knowledge from the encoder name string itself.
    pub vendor: String,
    /// True if a synthetic probe encode succeeded. False means the encoder
    /// is included on hardware-presence grounds only (probe flaked) — see `warning`.
    pub probed: bool,
    pub warning: Option<String>,
    /// The `-hwaccel` method (e.g. "cuda", "vaapi") to pair with this encoder
    /// for a fully GPU-resident decode→encode pipeline — set only when a real
    /// probe (decode a sample clip, then encode with it) succeeded, not just
    /// because the family supports one in theory. `None` means decode stays
    /// on the CPU for this encoder.
    pub decode_hwaccel: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderList {
    pub available: Vec<HwEncoder>,
    pub best_h264: Option<String>,
    pub best_h265: Option<String>,
    pub gpus: GpuPresence,
    pub warnings: Vec<String>,
    /// Recommended concurrent-job ceiling for Settings, from CPU core count.
    /// Applies whenever the resolved encoder ends up software (libx264/5).
    pub recommended_concurrency_software: u32,
    /// Recommended ceiling when the resolved encoder is hardware, from the
    /// primary GPU's capability. `None` when no hardware encoder is usable at
    /// all, in which case the UI should fall back to the software number.
    pub recommended_concurrency_hardware: Option<u32>,
}

const HW_CANDIDATES: &[(&str, &str, EncoderFamily)] = &[
    ("h264_nvenc",        "h264", EncoderFamily::Nvenc),
    ("h264_videotoolbox", "h264", EncoderFamily::VideoToolbox),
    ("h264_qsv",          "h264", EncoderFamily::Qsv),
    ("h264_amf",          "h264", EncoderFamily::Amf),
    ("h264_vaapi",        "h264", EncoderFamily::Vaapi),
    ("hevc_nvenc",        "hevc", EncoderFamily::Nvenc),
    ("hevc_videotoolbox", "hevc", EncoderFamily::VideoToolbox),
    ("hevc_qsv",          "hevc", EncoderFamily::Qsv),
    ("hevc_amf",          "hevc", EncoderFamily::Amf),
    ("hevc_vaapi",        "hevc", EncoderFamily::Vaapi),
];

const H264_PRIORITY: &[&str] = &[
    "h264_nvenc", "h264_videotoolbox", "h264_qsv", "h264_amf", "h264_vaapi",
];
const H265_PRIORITY: &[&str] = &[
    "hevc_nvenc", "hevc_videotoolbox", "hevc_qsv", "hevc_amf", "hevc_vaapi",
];

pub async fn detect_hw_encoders(app: &AppHandle) -> EncoderList {
    let known = get_available_encoder_names(app).await;
    let gpus = detect_gpus();
    let mut available = Vec::new();
    let mut warnings = Vec::new();
    // Lazily generated the first time a candidate needs it; reused across
    // every decode-pipeline probe. See `ensure_decode_probe_sample`.
    let mut decode_sample: Option<std::path::PathBuf> = None;

    for (name, codec, family) in HW_CANDIDATES {
        if !known.iter().any(|n| n == name) {
            continue;
        }

        let probe = probe_encoder(app, name).await;
        if probe.ok {
            let decode_hwaccel = if family.decode_hwaccel().is_some() {
                if decode_sample.is_none() {
                    decode_sample = ensure_decode_probe_sample(app).await;
                }
                match &decode_sample {
                    Some(sample) if probe_decode_pipeline(app, name, *family, sample).await => {
                        family.decode_hwaccel().map(|(hwaccel, _)| hwaccel.to_string())
                    }
                    _ => None,
                }
            } else {
                None
            };

            available.push(HwEncoder {
                name: name.to_string(),
                codec: codec.to_string(),
                vendor: family.vendor_label().to_string(),
                probed: true,
                warning: None,
                decode_hwaccel,
            });
            continue;
        }

        // Probe failed — but if the vendor's hardware is present, the probe is
        // likely flaking (hybrid graphics, missing CUDA init in the sidecar process,
        // etc.) rather than the encoder being genuinely unavailable. Trust the
        // hardware and include it with a warning so the UI can explain itself.
        if hardware_present_for(*family, &gpus) {
            let reason = summarize_stderr(&probe.stderr);
            let warn = format!(
                "{} probe failed but {} hardware was detected — encoder kept based on hardware presence ({})",
                name,
                family.vendor_label(),
                reason
            );
            warnings.push(warn.clone());
            available.push(HwEncoder {
                name: name.to_string(),
                codec: codec.to_string(),
                vendor: family.vendor_label().to_string(),
                probed: false,
                warning: Some(reason),
                decode_hwaccel: None,
            });
        }
    }

    if let Some(sample) = &decode_sample {
        let _ = std::fs::remove_file(sample);
    }

    let best_h264 = H264_PRIORITY
        .iter()
        .find(|n| available.iter().any(|e| e.name == **n))
        .map(|s| s.to_string());

    let best_h265 = H265_PRIORITY
        .iter()
        .find(|n| available.iter().any(|e| e.name == **n))
        .map(|s| s.to_string());

    let cpu_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let has_hw = best_h264.is_some() || best_h265.is_some();

    EncoderList {
        available,
        best_h264,
        best_h265,
        recommended_concurrency_software: recommended_concurrency_software(cpu_cores),
        recommended_concurrency_hardware: has_hw
            .then(|| recommended_concurrency_hardware(gpus.primary.as_ref())),
        gpus,
        warnings,
    }
}

fn hardware_present_for(family: EncoderFamily, gpus: &GpuPresence) -> bool {
    let Some(expected) = family.gpu_vendor() else {
        // VideoToolbox and VAAPI: we don't gate on detection; if the encoder is
        // compiled in and the probe fails, that's a real failure on those platforms.
        return false;
    };

    let active_vendor = gpus
        .gpus
        .iter()
        .filter(|gpu| gpu.is_active_hint)
        .map(|gpu| gpu.vendor.as_str())
        .next();

    let primary_vendor = gpus.primary.as_ref().map(|gpu| gpu.vendor.as_str());
    let vendor_groups = gpus
        .gpus
        .iter()
        .map(|gpu| gpu.vendor.as_str())
        .collect::<Vec<_>>();
    let unique_vendors = vendor_groups
        .iter()
        .copied()
        .filter(|vendor| !vendor.is_empty())
        .collect::<std::collections::BTreeSet<_>>()
        .len();

    let active_or_primary_matches = active_vendor
        .or(primary_vendor)
        .is_some_and(|current| current.eq_ignore_ascii_case(expected));

    let global_vendor_present = gpus.has_vendor(expected);

    active_or_primary_matches || (global_vendor_present && unique_vendors <= 1)
}

async fn get_available_encoder_names(app: &AppHandle) -> Vec<String> {
    let cmd = match app.shell().sidecar("ffmpeg") {
        Ok(s) => s.args(["-encoders", "-v", "quiet"]),
        Err(_) => return Vec::new(),
    };
    match cmd.output().await {
        Ok(out) => parse_encoder_list(&String::from_utf8_lossy(&out.stdout)),
        Err(_) => Vec::new(),
    }
}

fn parse_encoder_list(output: &str) -> Vec<String> {
    let mut in_section = false;
    let mut names = Vec::new();
    for line in output.lines() {
        if line.trim_start().starts_with("------") {
            in_section = true;
            continue;
        }
        if !in_section {
            continue;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // format: "V..... name  description"
        let mut parts = trimmed.splitn(3, char::is_whitespace);
        let _flags = parts.next();
        if let Some(name) = parts.next() {
            let name = name.trim();
            if !name.is_empty() {
                names.push(name.to_string());
            }
        }
    }
    names
}

struct ProbeResult {
    ok: bool,
    stderr: String,
}

async fn probe_encoder(app: &AppHandle, encoder: &str) -> ProbeResult {
    use crate::ffmpeg::family::vaapi_device;

    let is_vaapi = EncoderFamily::from_encoder_name(encoder) == EncoderFamily::Vaapi;

    // VAAPI can't encode software frames directly: it needs its render device
    // opened before -i and the frames uploaded (format=nv12,hwupload). Without a
    // node the encoder is genuinely unavailable, so fail the probe early.
    let device = if is_vaapi { vaapi_device() } else { None };
    if is_vaapi && device.is_none() {
        return ProbeResult {
            ok: false,
            stderr: "no VAAPI render node under /dev/dri".to_string(),
        };
    }

    // NVENC requires a minimum frame size (~146x50 on H.264); QSV/AMF have their
    // own minimums too. 256x256 is safely above every HW encoder's floor and small
    // enough to probe in <100ms.
    let mut args: Vec<String> = Vec::new();
    if let Some(dev) = &device {
        args.push("-vaapi_device".to_string());
        args.push(dev.clone());
    }
    args.extend(
        ["-f", "lavfi", "-i", "color=black:s=256x256:d=0.04", "-frames:v", "1"]
            .map(String::from),
    );
    if is_vaapi {
        args.push("-vf".to_string());
        args.push("format=nv12,hwupload".to_string());
    }
    args.push("-c:v".to_string());
    args.push(encoder.to_string());
    args.extend(["-f", "null", "-"].map(String::from));

    let cmd = match app.shell().sidecar("ffmpeg") {
        Ok(s) => s.args(args),
        Err(e) => return ProbeResult { ok: false, stderr: format!("sidecar error: {e}") },
    };
    match cmd.output().await {
        Ok(out) => ProbeResult {
            ok: out.status.success(),
            stderr: String::from_utf8_lossy(&out.stderr).to_string(),
        },
        Err(e) => ProbeResult { ok: false, stderr: format!("spawn error: {e}") },
    }
}

/// Generate a tiny real-encoded clip to decode-probe against. A synthetic
/// `-f lavfi` source (as `probe_encoder` uses) never exercises a decoder —
/// only an encoder — so it can't stand in for testing `-hwaccel`, which
/// accelerates *decoding* an actual bitstream. Cached on disk for the
/// lifetime of one `detect_hw_encoders` call and cleaned up after.
async fn ensure_decode_probe_sample(app: &AppHandle) -> Option<std::path::PathBuf> {
    let path = std::env::temp_dir().join("ffkit-hwaccel-probe-sample.mp4");
    let args = [
        "-y", "-f", "lavfi", "-i", "color=red:s=320x240:d=0.5",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-frames:v", "5",
    ];
    let cmd = app
        .shell()
        .sidecar("ffmpeg")
        .ok()?
        .args(args)
        .arg(path.to_string_lossy().to_string());
    let out = cmd.output().await.ok()?;
    (out.status.success() && path.exists()).then_some(path)
}

/// Verify `-hwaccel <family>` actually decodes `sample` into a format
/// `encoder` accepts, end to end. This is the same "trust but verify"
/// philosophy as `probe_encoder`: the family *can* support hardware decode in
/// principle, but only a real probe confirms this build/driver/GPU combo
/// does — AMF/d3d11va in particular varies a lot by ffmpeg build.
async fn probe_decode_pipeline(
    app: &AppHandle,
    encoder: &str,
    family: EncoderFamily,
    sample: &std::path::Path,
) -> bool {
    use crate::ffmpeg::family::vaapi_device;

    let Some((hwaccel, fmt)) = family.decode_hwaccel() else {
        return false;
    };

    let mut args: Vec<String> = Vec::new();
    if family == EncoderFamily::Vaapi {
        match vaapi_device() {
            Some(dev) => {
                args.push("-vaapi_device".to_string());
                args.push(dev);
            }
            None => return false,
        }
    }
    args.push("-hwaccel".to_string());
    args.push(hwaccel.to_string());
    args.push("-hwaccel_output_format".to_string());
    args.push(fmt.to_string());
    args.push("-i".to_string());
    args.push(sample.to_string_lossy().to_string());
    args.push("-frames:v".to_string());
    args.push("1".to_string());
    args.push("-c:v".to_string());
    args.push(encoder.to_string());
    args.extend(["-f", "null", "-"].map(String::from));

    let Ok(cmd) = app.shell().sidecar("ffmpeg") else {
        return false;
    };
    matches!(cmd.args(args).output().await, Ok(out) if out.status.success())
}

/// Pull the most informative line out of ffmpeg's stderr — usually the last
/// non-empty line is the actual error. Cap at 200 chars so it fits in a tooltip.
fn summarize_stderr(stderr: &str) -> String {
    let last = stderr
        .lines()
        .rev()
        .map(|l| l.trim())
        .find(|l| !l.is_empty())
        .unwrap_or("probe returned non-zero exit");
    if last.chars().count() > 200 {
        let truncated: String = last.chars().take(200).collect();
        format!("{truncated}…")
    } else {
        last.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ffmpeg::gpu::{classify_gpu, GpuPresence, mark_active_gpu_hint};

    #[test]
    fn hybrid_laptop_rejects_fake_nvidia_fallback_when_intel_is_active() {
        let mut g = GpuPresence::default();
        classify_gpu("Intel(R) UHD Graphics 770", None, &mut g);
        classify_gpu("NVIDIA GeForce RTX 4060 Laptop GPU", Some(8192), &mut g);
        mark_active_gpu_hint(&mut g, "Intel(R) UHD Graphics 770");

        assert!(!hardware_present_for(EncoderFamily::Nvenc, &g));
        assert!(hardware_present_for(EncoderFamily::Qsv, &g));
    }

    #[test]
    fn videotoolbox_and_vaapi_are_never_gated_on_gpu_presence() {
        let g = GpuPresence::default();
        assert!(!hardware_present_for(EncoderFamily::VideoToolbox, &g));
        assert!(!hardware_present_for(EncoderFamily::Vaapi, &g));
    }
}

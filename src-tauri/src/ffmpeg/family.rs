//! Single source of truth for "what kind of hardware encoder is this, and how
//! do I feed it frames." Before this module, that knowledge was scattered as
//! ad hoc substring matching (`e.contains("nvenc")`, a local `Vendor` enum in
//! `encoders.rs`, more matching in `presets.rs`) repeated at every site that
//! needed to know. [`EncoderFamily`] is parsed once from the ffmpeg encoder
//! name; every downstream decision (codec args, VAAPI device/upload handling,
//! hardware-decode acceleration, GPU-presence gating) matches on it instead.
//! Adding a new vendor means adding one variant — the compiler flags every
//! `match` below that needs to learn about it.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum EncoderFamily {
    Nvenc,
    Qsv,
    Amf,
    VideoToolbox,
    Vaapi,
    Software,
}

impl EncoderFamily {
    /// Classify an ffmpeg encoder name (e.g. "h264_nvenc", "libx264"). Falls
    /// back to `Software` for anything unrecognized — the only names this
    /// app ever resolves to are libx264/libx265 or one of the hardware
    /// candidates in `encoders::HW_CANDIDATES`, both already covered.
    pub fn from_encoder_name(encoder: &str) -> Self {
        if encoder.contains("nvenc") {
            EncoderFamily::Nvenc
        } else if encoder.contains("qsv") {
            EncoderFamily::Qsv
        } else if encoder.contains("amf") {
            EncoderFamily::Amf
        } else if encoder.contains("videotoolbox") {
            EncoderFamily::VideoToolbox
        } else if encoder.contains("vaapi") {
            EncoderFamily::Vaapi
        } else {
            EncoderFamily::Software
        }
    }

    pub fn vendor_label(self) -> &'static str {
        match self {
            EncoderFamily::Nvenc => "NVIDIA",
            EncoderFamily::Qsv => "Intel",
            EncoderFamily::Amf => "AMD",
            EncoderFamily::VideoToolbox => "Apple",
            EncoderFamily::Vaapi => "VAAPI",
            EncoderFamily::Software => "Software",
        }
    }

    /// The `gpu::GpuInfo::vendor` string this family's hardware-presence gate
    /// should match, or `None` when the family isn't gated on GPU detection
    /// at all (see `encoders::hardware_present_for`): VideoToolbox is always
    /// compiled in on macOS, and VAAPI's own probe (render node + upload) is
    /// already the real gate, so neither needs gpu.rs's best-effort guess.
    pub fn gpu_vendor(self) -> Option<&'static str> {
        match self {
            EncoderFamily::Nvenc => Some("nvidia"),
            EncoderFamily::Qsv => Some("intel"),
            EncoderFamily::Amf => Some("amd"),
            EncoderFamily::VideoToolbox | EncoderFamily::Vaapi | EncoderFamily::Software => None,
        }
    }

    /// The `-hwaccel` method and matching `-hwaccel_output_format` that keep
    /// decoded frames GPU-resident for this family, so they can feed the
    /// matching encoder without a round trip through system RAM. `None` for
    /// software. Never trusted blindly — `encoders::detect_hw_encoders`
    /// verifies each pairing with a real probe before it's offered; see
    /// `HwEncoder::decode_hwaccel`.
    pub fn decode_hwaccel(self) -> Option<(&'static str, &'static str)> {
        match self {
            EncoderFamily::Nvenc => Some(("cuda", "cuda")),
            EncoderFamily::Qsv => Some(("qsv", "qsv")),
            // AMF has no ffmpeg hwaccel of its own; d3d11va is the general
            // Windows decode path, and AMF's encoders can consume D3D11
            // surfaces directly on recent ffmpeg builds — probed, not
            // assumed, since support varies by build/driver.
            EncoderFamily::Amf => Some(("d3d11va", "d3d11")),
            EncoderFamily::VideoToolbox => Some(("videotoolbox", "videotoolbox")),
            EncoderFamily::Vaapi => Some(("vaapi", "vaapi")),
            EncoderFamily::Software => None,
        }
    }
}

/// Args needed to get frames from the input into a form `encoder` accepts.
pub struct InputPipeline {
    /// Must precede `-i`: device opens (`-vaapi_device`), and — when
    /// `decode_accel_confirmed` — `-hwaccel`/`-hwaccel_output_format`.
    pub pre_input: Vec<String>,
    /// `-vf` filter (if any) applied right after `-i`.
    pub filter: Vec<String>,
}

/// The Linux DRI render node to feed VAAPI (`/dev/dri/renderD128`, or the
/// first `renderD*` present). `None` on non-Linux or when no node exists.
pub fn vaapi_device() -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        const DEFAULT: &str = "/dev/dri/renderD128";
        if std::path::Path::new(DEFAULT).exists() {
            return Some(DEFAULT.to_string());
        }
        let mut nodes: Vec<String> = std::fs::read_dir("/dev/dri")
            .ok()?
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("renderD"))
            })
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        nodes.sort();
        nodes.into_iter().next()
    }
    #[cfg(not(target_os = "linux"))]
    {
        None
    }
}

/// Build the input-side pipeline for `family`. `decode_accel_confirmed` must
/// only be true when a real probe already verified this family's `-hwaccel`
/// decodes into a format the encoder accepts (see
/// `encoders::detect_hw_encoders` / `HwEncoder::decode_hwaccel`) — never
/// assumed from capability alone. Only used on the preset (non-raw) job path;
/// raw mode is the user's own command, untouched.
pub fn input_pipeline(family: EncoderFamily, decode_accel_confirmed: bool) -> InputPipeline {
    let mut pre_input = Vec::new();

    if family == EncoderFamily::Vaapi {
        if let Some(dev) = vaapi_device() {
            pre_input.push("-vaapi_device".to_string());
            pre_input.push(dev);
        }
    }

    if decode_accel_confirmed {
        if let Some((hwaccel, fmt)) = family.decode_hwaccel() {
            pre_input.push("-hwaccel".to_string());
            pre_input.push(hwaccel.to_string());
            pre_input.push("-hwaccel_output_format".to_string());
            pre_input.push(fmt.to_string());
        }
    }

    // VAAPI needs software-decoded frames uploaded to its GPU surface via a
    // filter. When decode acceleration is confirmed, frames are already
    // VAAPI-resident straight out of the decoder — uploading them again
    // would fail, so skip the filter in that case.
    let filter = if family == EncoderFamily::Vaapi && !decode_accel_confirmed {
        vec!["-vf".to_string(), "format=nv12,hwupload".to_string()]
    } else {
        Vec::new()
    };

    InputPipeline { pre_input, filter }
}

/// Build the video codec arguments for `encoder` (family `family`) at `crf`.
/// `encoder` carries the exact ffmpeg name (e.g. "h264_nvenc") since the
/// family alone doesn't distinguish h264 from hevc variants.
pub fn codec_args(family: EncoderFamily, encoder: &str, crf: u32) -> Vec<String> {
    match family {
        EncoderFamily::Software => vec![
            "-c:v".to_string(),
            encoder.to_string(),
            "-crf".to_string(),
            crf.to_string(),
        ],
        EncoderFamily::Nvenc => vec![
            "-c:v".to_string(),
            encoder.to_string(),
            "-cq".to_string(),
            crf.to_string(),
        ],
        EncoderFamily::VideoToolbox => {
            let q = match crf {
                0..=18 => 80u32,
                19..=23 => 65,
                _ => 50,
            };
            vec![
                "-c:v".to_string(),
                encoder.to_string(),
                "-q:v".to_string(),
                q.to_string(),
            ]
        }
        EncoderFamily::Qsv => vec![
            "-c:v".to_string(),
            encoder.to_string(),
            "-global_quality".to_string(),
            crf.to_string(),
        ],
        EncoderFamily::Amf => vec![
            "-c:v".to_string(),
            encoder.to_string(),
            "-qp_i".to_string(),
            crf.to_string(),
            "-qp_p".to_string(),
            crf.to_string(),
            "-qp_b".to_string(),
            crf.to_string(),
        ],
        EncoderFamily::Vaapi => vec![
            "-c:v".to_string(),
            encoder.to_string(),
            "-qp".to_string(),
            crf.to_string(),
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_every_hw_candidate_family() {
        assert_eq!(EncoderFamily::from_encoder_name("h264_nvenc"), EncoderFamily::Nvenc);
        assert_eq!(EncoderFamily::from_encoder_name("hevc_nvenc"), EncoderFamily::Nvenc);
        assert_eq!(EncoderFamily::from_encoder_name("h264_qsv"), EncoderFamily::Qsv);
        assert_eq!(EncoderFamily::from_encoder_name("h264_amf"), EncoderFamily::Amf);
        assert_eq!(
            EncoderFamily::from_encoder_name("h264_videotoolbox"),
            EncoderFamily::VideoToolbox
        );
        assert_eq!(EncoderFamily::from_encoder_name("h264_vaapi"), EncoderFamily::Vaapi);
        assert_eq!(EncoderFamily::from_encoder_name("libx264"), EncoderFamily::Software);
        assert_eq!(EncoderFamily::from_encoder_name("libx265"), EncoderFamily::Software);
    }

    #[test]
    fn vaapi_pipeline_skips_hwupload_once_decode_is_confirmed() {
        let without_decode = input_pipeline(EncoderFamily::Vaapi, false);
        assert!(!without_decode.filter.is_empty(), "software-decoded frames need hwupload");

        let with_decode = input_pipeline(EncoderFamily::Vaapi, true);
        assert!(with_decode.filter.is_empty(), "already-vaapi frames shouldn't be re-uploaded");
        assert!(with_decode.pre_input.iter().any(|a| a == "vaapi"));
    }

    #[test]
    fn non_vaapi_families_never_get_vaapi_device_or_upload() {
        let pipeline = input_pipeline(EncoderFamily::Nvenc, true);
        assert!(!pipeline.pre_input.iter().any(|a| a == "-vaapi_device"));
        assert!(pipeline.filter.is_empty());
        assert!(pipeline.pre_input.iter().any(|a| a == "cuda"));
    }

    #[test]
    fn software_has_no_decode_hwaccel() {
        assert_eq!(EncoderFamily::Software.decode_hwaccel(), None);
        assert!(input_pipeline(EncoderFamily::Software, true).pre_input.is_empty());
    }
}

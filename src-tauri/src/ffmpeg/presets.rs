use crate::ffmpeg::family::{self, EncoderFamily};

/// Whether an encoder is a VAAPI (Linux Intel/AMD) encoder, which — unlike
/// NVENC/QSV/VideoToolbox that accept software frames directly — needs its
/// render device opened before `-i` and software frames uploaded to a GPU
/// surface via a filter. See [`pre_input_args`] and [`hw_upload_filter`].
pub fn is_vaapi(encoder: &str) -> bool {
    EncoderFamily::from_encoder_name(encoder) == EncoderFamily::Vaapi
}

/// Re-exported so existing callers (`encoders::probe_encoder`) don't need to
/// reach into `ffmpeg::family` directly.
pub use family::vaapi_device;

/// Options that must precede `-i` for `encoder`, ignoring hardware-decode
/// acceleration (the size-estimate sampler's use case — it doesn't need the
/// speed win, and keeps its arg-building independent of the per-job hwaccel
/// probing in `jobs::build_args`). VAAPI opens its render device here; every
/// other encoder uploads internally, so this is empty. Returns empty for
/// VAAPI too when no render node is found (the encoder would then fail — but
/// resolve only picks VAAPI after a successful probe, which needs a node).
pub fn pre_input_args(encoder: &str) -> Vec<String> {
    family::input_pipeline(EncoderFamily::from_encoder_name(encoder), false).pre_input
}

/// The `-vf` filter that uploads decoded software frames to the GPU surface
/// the encoder consumes (VAAPI only; see [`pre_input_args`]). Only used on
/// the preset (non-raw) path, so it never collides with a user-supplied `-vf`.
pub fn hw_upload_filter(encoder: &str) -> Vec<String> {
    family::input_pipeline(EncoderFamily::from_encoder_name(encoder), false).filter
}

/// Build the video/audio codec arguments for a given quality preset and encoder.
pub fn preset_args(quality: &str, encoder: &str) -> Vec<String> {
    let family = EncoderFamily::from_encoder_name(encoder);
    let (crf, sw_preset, audio_bitrate) = match quality {
        "low" => (30u32, "medium", "96k"),
        "lossless" => (18u32, "slow", "192k"),
        _ => (23u32, "medium", "128k"),
    };

    let mut args = family::codec_args(family, encoder, crf);

    if family == EncoderFamily::Software {
        args.push("-preset".to_string());
        args.push(sw_preset.to_string());
    }

    args.extend([
        "-c:a".to_string(),
        "aac".to_string(),
        "-b:a".to_string(),
        audio_bitrate.to_string(),
        "-movflags".to_string(),
        "+faststart".to_string(),
    ]);

    args
}

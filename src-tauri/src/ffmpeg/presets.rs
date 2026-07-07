/// Whether an encoder is a VAAPI (Linux Intel/AMD) encoder, which — unlike
/// NVENC/QSV/VideoToolbox that accept software frames directly — needs its
/// render device opened before `-i` and software frames uploaded to a GPU
/// surface via a filter. See [`pre_input_args`] and [`hw_upload_filter`].
pub fn is_vaapi(encoder: &str) -> bool {
    encoder.contains("vaapi")
}

/// The Linux DRI render node to feed VAAPI (`/dev/dri/renderD128`, or the first
/// `renderD*` present). None on non-Linux or when no node exists.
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

/// Options that must precede `-i` for `encoder`. VAAPI opens its render device
/// here; every other encoder uploads internally, so this is empty. Returns empty
/// for VAAPI too when no render node is found (the encoder would then fail — but
/// resolve only picks VAAPI after a successful probe, which needs a node).
pub fn pre_input_args(encoder: &str) -> Vec<String> {
    if is_vaapi(encoder) {
        if let Some(dev) = vaapi_device() {
            return vec!["-vaapi_device".to_string(), dev];
        }
    }
    Vec::new()
}

/// The `-vf` filter that uploads decoded software frames to the GPU surface the
/// encoder consumes. VAAPI needs `format=nv12,hwupload`; others upload
/// internally, so this is empty. Only used on the preset (non-raw) path, so it
/// never collides with a user-supplied `-vf`.
pub fn hw_upload_filter(encoder: &str) -> Vec<String> {
    if is_vaapi(encoder) {
        vec!["-vf".to_string(), "format=nv12,hwupload".to_string()]
    } else {
        Vec::new()
    }
}

/// Build the video/audio codec arguments for a given quality preset and encoder.
pub fn preset_args(quality: &str, encoder: &str) -> Vec<String> {
    let is_software = matches!(encoder, "libx264" | "libx265");
    let (crf, sw_preset, audio_bitrate) = match quality {
        "low" => (30u32, "medium", "96k"),
        "lossless" => (18u32, "slow", "192k"),
        _ => (23u32, "medium", "128k"),
    };

    let mut args = codec_args(encoder, crf);

    if is_software {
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

fn codec_args(encoder: &str, crf: u32) -> Vec<String> {
    match encoder {
        "libx264" | "libx265" => vec![
            "-c:v".to_string(),
            encoder.to_string(),
            "-crf".to_string(),
            crf.to_string(),
        ],
        e if e.contains("nvenc") => vec![
            "-c:v".to_string(),
            e.to_string(),
            "-cq".to_string(),
            crf.to_string(),
        ],
        e if e.contains("videotoolbox") => {
            let q = match crf {
                0..=18 => 80u32,
                19..=23 => 65,
                _ => 50,
            };
            vec![
                "-c:v".to_string(),
                e.to_string(),
                "-q:v".to_string(),
                q.to_string(),
            ]
        }
        e if e.contains("qsv") => vec![
            "-c:v".to_string(),
            e.to_string(),
            "-global_quality".to_string(),
            crf.to_string(),
        ],
        e if e.contains("amf") => vec![
            "-c:v".to_string(),
            e.to_string(),
            "-qp_i".to_string(),
            crf.to_string(),
            "-qp_p".to_string(),
            crf.to_string(),
            "-qp_b".to_string(),
            crf.to_string(),
        ],
        e if e.contains("vaapi") => vec![
            "-c:v".to_string(),
            e.to_string(),
            "-qp".to_string(),
            crf.to_string(),
        ],
        e => vec!["-c:v".to_string(), e.to_string()],
    }
}

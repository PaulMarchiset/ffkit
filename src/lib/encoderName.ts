/**
 * Display form of an ffmpeg encoder name: uppercased, with the codec family
 * spelled the way the specs do — "h264_nvenc" → "H.264_NVENC",
 * "hevc_nvenc" → "H.265_NVENC". Software names carry no codec prefix to
 * normalize ("libx264" → "LIBX264"), which is why the substitution keys off
 * the "h264"/"h265"/"hevc" spellings rather than the bare digits.
 *
 * Display only — the raw name is what gets stored in settings and passed to
 * ffmpeg.
 */
export function formatEncoderName(name: string): string {
  return name
    .toUpperCase()
    .replace(/H264/g, "H.264")
    .replace(/H265|HEVC/g, "H.265");
}

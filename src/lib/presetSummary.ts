import type { Preset } from "./types";

const VIDEO_CODEC_LABELS: Record<string, string> = {
  libx264: "H.264",
  libx265: "H.265",
  "libvpx-vp9": "VP9",
  libvpx: "VP8",
  gif: "GIF",
  copy: "copy",
};

interface Labels {
  noAudio: string;
  noVideo: string;
  watermark: string;
  trim: string;
  cut: string;
  metadata: string;
}

/**
 * A short, human-readable summary of what a preset does. Feature-aware first
 * (watermark/trim/metadata read clearly from the stored featureId + params),
 * otherwise parsed best-effort from the ffmpeg command — e.g. "H.264 · 720p ·
 * CRF 30" or "copy · no audio". Falls back to the output extension.
 */
export function summarizePreset(
  preset: Pick<Preset, "command" | "ext" | "featureId" | "params">,
  labels: Labels,
): string {
  const params = preset.params ?? {};

  switch (preset.featureId) {
    case "watermark": {
      const pct = params.size ? Math.round(parseFloat(params.size) * 100) : null;
      return pct ? `${labels.watermark} · ${pct}%` : labels.watermark;
    }
    case "trim":
      return params.start && params.end
        ? `${labels.trim} ${params.start}–${params.end}`
        : labels.trim;
    case "cut": {
      const count = (params.segments ?? "")
        .split(",")
        .filter((s) => s.trim() !== "").length;
      return count > 0 ? `${labels.cut} × ${count}` : labels.cut;
    }
    case "remove-metadata":
      return labels.metadata;
  }

  const cmd = preset.command;
  const parts: string[] = [];

  const vcodec =
    /-c:v\s+(\S+)/.exec(cmd)?.[1] ??
    (/(^|\s)-c\s+copy(\s|$)/.test(cmd) ? "copy" : undefined);
  if (vcodec) parts.push(VIDEO_CODEC_LABELS[vcodec] ?? vcodec);

  const scale = /scale=([^\s,"']+)/.exec(cmd)?.[1];
  if (scale) {
    const [w, h] = scale.split(":").map((d) => parseInt(d, 10));
    const height = h > 0 ? h : w > 0 ? w : null;
    if (height) parts.push(`${height}p`);
  }

  const crf = /-crf\s+(\d+)/.exec(cmd)?.[1] ?? /-cq\s+(\d+)/.exec(cmd)?.[1];
  if (crf) parts.push(`CRF ${crf}`);

  const fps = /\bfps=(\d+)/.exec(cmd)?.[1];
  if (fps) parts.push(`${fps} fps`);

  if (/(^|\s)-an(\s|$)/.test(cmd)) parts.push(labels.noAudio);
  if (/(^|\s)-vn(\s|$)/.test(cmd)) parts.push(labels.noVideo);

  // A lone "copy" is opaque; pin it to the container so it reads as a remux.
  if (parts.length === 1 && parts[0] === "copy") parts.push(preset.ext.toUpperCase());

  return parts.length > 0 ? parts.join(" · ") : preset.ext.toUpperCase();
}

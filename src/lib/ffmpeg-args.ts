import {
  buildCutCommand,
  keptDurationSecs,
  parseCutRanges,
} from "@/lib/cutSegments";
import { parseTimecode } from "@/lib/format";

export const CATEGORIES = ["Compress", "Convert", "Scale", "Extract", "Clean", "Edit"] as const;
export type Category = (typeof CATEGORIES)[number];

/**
 * Media facts a template may need to build its command — passed alongside the
 * prompt values wherever a command is resolved (see {@link resolveTemplateCommand}).
 */
export interface CommandBuildContext {
  /** Input duration in seconds, when the file has been probed. */
  duration?: number;
  /** Whether the input has an audio stream (true when unknown — safe default
   *  for the common case; the command is rebuilt once a real file is known). */
  hasAudio: boolean;
}

/** A single user-supplied parameter substituted into a template command. */
export interface PromptField {
  /** Placeholder name in the command, e.g. "fps" for `{fps}`. */
  key: string;
  /** Human label shown above the control, e.g. "Frames per second". */
  label: string;
  /** Example value; also seeded as the field's default so the command is
   *  immediately complete. */
  placeholder: string;
  /** Optional unit suffix rendered inside the input (e.g. "fps", "px"). */
  unit?: string;
  /** Quick-pick values rendered as chips below a numeric field. */
  presets?: string[];
}

export interface FeatureTemplate {
  id: string;
  label: string;
  command: string;
  category: Category;
  /**
   * Output container extension this template actually produces (no leading dot).
   * This is the single source of truth for the output file's extension: ffmpeg
   * picks the muxer from the output filename, so the name must match the format
   * the command encodes. Copy/passthrough templates that don't transcode the
   * container keep "mp4" to preserve existing behavior — see notes below.
   */
  ext: string;
  /** Fields that need extra user input before use */
  prompts?: PromptField[];
  /**
   * How the prompt fields are presented. "fields" (default) renders labeled
   * numeric inputs with preset chips; "timeRange" renders the Trim selection
   * timeline (waveform + draggable start/end handles). The timeRange UI expects
   * exactly a `start` and an `end` prompt holding "HH:MM:SS" timecodes.
   * "watermark" renders the image picker + position grid (expects a `watermark`
   * prompt holding the overlay image path and a `position` prompt holding the
   * overlay x:y expression). "cutSegments" renders the multi-range cut timeline
   * (expects a `segments` prompt holding serialized removed ranges — see
   * cutSegments.ts).
   */
  promptUi?: "fields" | "timeRange" | "watermark" | "cutSegments";
  /**
   * Builds the command when its *structure* depends on the parameter values
   * (e.g. one filter chain per cut segment) — something placeholder
   * substitution can't express. Takes precedence over `command` in
   * {@link resolveTemplateCommand}; `command` stays as the representative
   * default so template-agnostic consumers keep working.
   */
  build?: (values: Record<string, string>, ctx: CommandBuildContext) => string;
  /**
   * The *output* duration this command produces, in seconds — when it differs
   * from the input's (trim, cut). Feeds the job's totalDurationMs so the
   * progress bar tracks the encode instead of stalling short of 100%.
   * Undefined means "can't tell" and callers fall back to the input duration.
   */
  outputDurationSecs?: (
    values: Record<string, string>,
    ctx: CommandBuildContext,
  ) => number | undefined;
  /**
   * Prompt keys whose values are file paths to *bundle* when saved as a custom
   * preset (e.g. the watermark image). The backend copies these into the preset's
   * asset folder and rewrites the path to a `{asset:<key>}` placeholder.
   */
  assetKeys?: string[];
}

export const DEFAULT_TEMPLATE_ID = "compress-h264";

/** Seed cut for the "Remove parts" template — one 10 s cut, like Trim's seeds. */
const DEFAULT_CUT_SEGMENTS = "00:00:10-00:00:20";

export const FEATURE_TEMPLATES: FeatureTemplate[] = [
  {
    id: DEFAULT_TEMPLATE_ID,
    label: "Standard (H.264)",
    category: "Compress",
    command: "ffmpeg -i {input} -c:v libx264 -crf 23 -preset medium -c:a aac -b:a 128k {output}",
    ext: "mp4",
  },
  {
    id: "compress-h265",
    label: "Efficient (H.265)",
    category: "Compress",
    command: "ffmpeg -i {input} -c:v libx265 -crf 28 -preset medium -c:a aac -b:a 128k {output}",
    ext: "mp4",
  },
  {
    id: "to-mp4",
    label: "to MP4",
    category: "Convert",
    command: "ffmpeg -i {input} -c:v libx264 -c:a aac {output}",
    ext: "mp4",
  },
  {
    id: "to-webm",
    label: "to WebM (VP9)",
    category: "Convert",
    command:
      "ffmpeg -i {input} -c:v libvpx-vp9 -crf 32 -b:v 0 -c:a libopus -b:a 96k {output}",
    ext: "webm",
  },
  {
    id: "to-mov",
    label: "to MOV",
    category: "Convert",
    command: "ffmpeg -i {input} -c:v libx264 -c:a aac {output}",
    ext: "mov",
  },
  {
    id: "resize-1080p",
    label: "1080p",
    category: "Scale",
    command:
      "ffmpeg -i {input} -vf scale=-2:1080 -c:v libx264 -crf 23 -c:a copy {output}",
    ext: "mp4",
  },
  {
    id: "resize-720p",
    label: "720p",
    category: "Scale",
    command:
      "ffmpeg -i {input} -vf scale=-2:720 -c:v libx264 -crf 23 -c:a copy {output}",
    ext: "mp4",
  },
  {
    id: "resize-480p",
    label: "480p",
    category: "Scale",
    command:
      "ffmpeg -i {input} -vf scale=-2:480 -c:v libx264 -crf 23 -c:a copy {output}",
    ext: "mp4",
  },
  {
    id: "audio-mp3",
    label: "Audio MP3",
    category: "Extract",
    command: "ffmpeg -i {input} -vn -c:a libmp3lame -b:a 192k {output}",
    ext: "mp3",
  },
  {
    id: "audio-wav",
    label: "Audio WAV",
    category: "Extract",
    command: "ffmpeg -i {input} -vn -c:a pcm_s16le {output}",
    ext: "wav",
  },
  {
    // Copy-passthrough: drops the audio, copies the video stream. Output stays
    // mp4 (matches prior behavior); a fully format-aware choice would follow the
    // source container — see report's "ambiguous" note.
    id: "strip-audio",
    label: "Strip audio",
    category: "Clean",
    command: "ffmpeg -i {input} -an -c:v copy {output}",
    ext: "mp4",
  },
  {
    // Copy-passthrough: drops the video, copies the audio stream. Output stays
    // mp4 (matches prior behavior); see report's "ambiguous" note.
    id: "strip-video",
    label: "Strip video",
    category: "Clean",
    command: "ffmpeg -i {input} -vn -c:a copy {output}",
    ext: "mp4",
  },
  {
    // Copy-passthrough trim (-c copy). Output stays mp4 (matches prior behavior);
    // a format-aware choice would follow the source container — see report's note.
    id: "trim",
    label: "Trim",
    category: "Edit",
    command:
      "ffmpeg -i {input} -ss {start} -to {end} -c copy {output}",
    ext: "mp4",
    promptUi: "timeRange",
    prompts: [
      { key: "start", label: "Start", placeholder: "00:00:10" },
      { key: "end", label: "End", placeholder: "00:01:00" },
    ],
    outputDurationSecs: (values) => {
      const start = parseTimecode(values.start ?? "");
      const end = parseTimecode(values.end ?? "");
      return start != null && end != null && end > start ? end - start : undefined;
    },
  },
  {
    // Inverse of Trim: remove one or more ranges and splice the rest, in a
    // single filter_complex pass. Re-encodes for frame-accurate cuts (a -c
    // copy splice would snap to keyframes); see cutSegments.ts for the graph.
    id: "cut",
    label: "Remove parts",
    category: "Edit",
    command: buildCutCommand(parseCutRanges(DEFAULT_CUT_SEGMENTS), { hasAudio: true }),
    ext: "mp4",
    promptUi: "cutSegments",
    prompts: [{ key: "segments", label: "Cuts", placeholder: DEFAULT_CUT_SEGMENTS }],
    build: (values, ctx) => buildCutCommand(parseCutRanges(values.segments ?? ""), ctx),
    outputDurationSecs: (values, ctx) =>
      ctx.duration != null
        ? keptDurationSecs(parseCutRanges(values.segments ?? ""), ctx.duration)
        : undefined,
  },
  {
    id: "framerate",
    label: "Framerate",
    category: "Edit",
    command: "ffmpeg -i {input} -vf fps={fps} -c:v libx264 -c:a copy {output}",
    ext: "mp4",
    prompts: [
      {
        key: "fps",
        label: "Frames per second",
        placeholder: "30",
        unit: "fps",
        presets: ["24", "30", "60"],
      },
    ],
  },
  {
    // Two inputs: the clip + the overlay image. The image path is quoted so a
    // path with spaces survives the backend tokenizer (it substitutes the value
    // here, then the backend tokenizes honoring quotes). overlay re-encodes the
    // video, so audio is copied. `position` is an x:y overlay expression.
    id: "watermark",
    label: "Watermark",
    category: "Edit",
    command:
      "ffmpeg -i {input} -i \"{watermark}\" -filter_complex \"[1:v][0:v]scale2ref=w=main_w*{size}:h=ih*main_w*{size}/iw[wm][base];[base][wm]overlay={position}\" -c:v libx264 -crf 23 -c:a copy {output}",
    ext: "mp4",
    promptUi: "watermark",
    assetKeys: ["watermark"],
    prompts: [
      { key: "watermark", label: "Watermark image", placeholder: "" },
      { key: "position", label: "Position", placeholder: "W-w-10:H-h-10" },
      { key: "size", label: "Size", placeholder: "0.12" },
    ],
  },
  {
    // Strip global container metadata (title, comment, encoder tags, GPS, …) by
    // remapping metadata to nothing, while copying the streams untouched.
    id: "remove-metadata",
    label: "Metadata",
    category: "Clean",
    command: "ffmpeg -i {input} -map_metadata -1 -c copy {output}",
    ext: "mp4",
  },
  {
    id: "gif",
    label: "GIF",
    category: "Convert",
    command:
      "ffmpeg -i {input} -vf fps={fps},scale={width}:-1:flags=lanczos -c:v gif {output}",
    ext: "gif",
    prompts: [
      {
        key: "fps",
        label: "Frames per second",
        placeholder: "10",
        unit: "fps",
        presets: ["10", "15", "24"],
      },
      {
        key: "width",
        label: "Width",
        placeholder: "320",
        unit: "px",
        presets: ["320", "480", "600"],
      },
    ],
  },
];

/** Seed the default value for each prompt (its placeholder doubles as default),
 *  so a freshly selected template yields a fully substituted command. */
export function defaultPromptValues(t: FeatureTemplate): Record<string, string> {
  const values: Record<string, string> = {};
  (t.prompts ?? []).forEach((p) => (values[p.key] = p.placeholder));
  return values;
}

/** Apply user-supplied prompt values to a template command. */
export function applyPromptValues(
  template: string,
  values: Record<string, string>,
): string {
  let result = template;
  for (const [key, val] of Object.entries(values)) {
    result = result.split(`{${key}}`).join(val);
  }
  return result;
}

/**
 * The one way to turn a template + prompt values into a command: the
 * template's own `build` when it has one, plain placeholder substitution
 * otherwise. Call sites should never pick between the two themselves.
 */
export function resolveTemplateCommand(
  template: FeatureTemplate,
  values: Record<string, string>,
  ctx: CommandBuildContext,
): string {
  return template.build
    ? template.build(values, ctx)
    : applyPromptValues(template.command, values);
}

// Muxer / codec → output container extension. Keeps the output file name in
// sync with what a hand-edited Advanced-mode command actually encodes, so the
// container can hold the streams (writing H.264 into a `.gif`/`.mp3` name makes
// ffmpeg fail with a cryptic "Invalid argument"). Only the codecs the app can
// produce are mapped; anything unknown yields no guess (caller keeps its ext).
const FORMAT_EXT: Record<string, string> = {
  mp4: "mp4",
  mov: "mov",
  matroska: "mkv",
  webm: "webm",
  gif: "gif",
  mp3: "mp3",
  wav: "wav",
  flac: "flac",
  ipod: "m4a",
};
const VIDEO_CODEC_EXT: Record<string, string> = {
  libx264: "mp4",
  libx265: "mp4",
  h264: "mp4",
  hevc: "mp4",
  mpeg4: "mp4",
  libvpx: "webm",
  "libvpx-vp9": "webm",
  vp8: "webm",
  vp9: "webm",
  gif: "gif",
  prores: "mov",
  prores_ks: "mov",
};
const AUDIO_CODEC_EXT: Record<string, string> = {
  libmp3lame: "mp3",
  mp3: "mp3",
  pcm_s16le: "wav",
  pcm_s24le: "wav",
  pcm_s32le: "wav",
  flac: "flac",
  libopus: "opus",
  opus: "opus",
  aac: "m4a",
};

/** Value of the last occurrence of any of `flags` in `tokens` (e.g. the codec
 *  after `-c:v`). Returns undefined when the flag isn't present or is trailing. */
function valueAfter(tokens: string[], flags: string[]): string | undefined {
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (flags.includes(tokens[i]) && i + 1 < tokens.length) return tokens[i + 1];
  }
  return undefined;
}

/**
 * Best-effort guess of the output container extension a raw ffmpeg command
 * produces, from its explicit `-f` muxer or its output codecs. Returns null when
 * the command only copies streams (`-c copy`) or uses no recognizable codec —
 * the container is genuinely ambiguous then, so callers fall back to their own
 * extension (the selected template's). Used by Advanced mode to keep the output
 * file name valid for a command the user has edited away from its template.
 */
export function inferContainerExt(command: string): string | null {
  const tokens = command.toLowerCase().split(/\s+/).filter(Boolean);

  const fmt = valueAfter(tokens, ["-f"]);
  if (fmt) return FORMAT_EXT[fmt] ?? fmt;

  const vcodec = valueAfter(tokens, ["-c:v", "-codec:v", "-vcodec"]);
  if (vcodec && vcodec !== "copy" && VIDEO_CODEC_EXT[vcodec]) {
    return VIDEO_CODEC_EXT[vcodec];
  }

  // Audio container only matters when there's no (recognized) video stream —
  // e.g. an extract command (`-vn -c:a libmp3lame`).
  const acodec = valueAfter(tokens, ["-c:a", "-codec:a", "-acodec"]);
  if (acodec && acodec !== "copy" && AUDIO_CODEC_EXT[acodec]) {
    return AUDIO_CODEC_EXT[acodec];
  }

  return null;
}

export function defaultCommandTemplate(): string {
  const tpl = FEATURE_TEMPLATES.find((t) => t.id === DEFAULT_TEMPLATE_ID);
  if (!tpl) throw new Error(`Missing default template '${DEFAULT_TEMPLATE_ID}'`);
  return tpl.command;
}

/** Output extension matching {@link defaultCommandTemplate} (currently "mp4"). */
export function defaultTemplateExt(): string {
  const tpl = FEATURE_TEMPLATES.find((t) => t.id === DEFAULT_TEMPLATE_ID);
  if (!tpl) throw new Error(`Missing default template '${DEFAULT_TEMPLATE_ID}'`);
  return tpl.ext;
}

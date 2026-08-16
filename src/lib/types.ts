export interface FileInfo {
  path: string;
  name: string;
  size: number;
  duration?: number;
  width?: number;
  height?: number;
  videoCodec?: string;
  audioCodec?: string;
  bitrate?: number;
  container?: string;
  // Richer detail for the media-info modal; `fps` also feeds the size estimate.
  fps?: number;
  pixFmt?: string;
  videoBitrate?: number;
  videoProfile?: string;
  audioChannels?: number;
  audioSampleRate?: number;
  audioBitrate?: number;
}

export type Quality = "low" | "medium" | "lossless";
export type JobMode = "preset" | "raw";
/** "auto" (best detected hardware encoder) | "software" (force libx264) | a
 *  specific `HwEncoder.name` (e.g. "h264_nvenc") to pin one encoder. */
export type HardwareAccel = "auto" | "software" | (string & {});
export type UpdateChannel = "stable" | "beta";
export type Theme = "system" | "light" | "dark";
export type LanguagePref = "system" | "en" | "fr";

export interface JobSpec {
  inputPath: string;
  outputPath: string;
  mode: JobMode;
  quality?: Quality;
  /** Raw-mode command template ({input}/{output} placeholders); the backend
   *  substitutes and tokenizes it. */
  rawTemplate?: string;
  /** Duration in ms from the load-time probe; lets the backend skip re-probing. */
  totalDurationMs?: number;
}

/**
 * Lightweight input-file metadata forwarded from the converter to the progress
 * view, so the result card can show the size reduction ("SAVED") and clip
 * length ("TIME") without re-probing the file.
 */
export interface JobInputMeta {
  size?: number;
  durationMs?: number;
}

/**
 * One file queued in a batch conversion: the started job's id paired with the
 * source file, the quality it's being encoded at, and its destination. Drives
 * the batch progress screen (which overlays live status from the jobs store).
 */
export interface BatchItem {
  jobId: string;
  file: FileInfo;
  /** Quality preset, when the batch ran via the quality buttons. */
  quality?: Quality;
  /** Human label (e.g. a saved-preset name) shown instead of the quality. */
  label?: string;
  outputPath: string;
}

export interface JobStatus {
  id: string;
  inputPath: string;
  outputPath: string;
  state: "queued" | "running" | "done" | "cancelled" | "failed";
  progress: number;
  speed: number;
  etaSecs: number;
  outputSize: number;
  error?: string;
}

/**
 * The job status as the progress view models it: "running" until the job
 * finishes, then one of the terminal outcomes. Distinct from the backend-shaped
 * {@link JobStatus} (whose `state` includes "queued"/"done").
 */
export type JobViewStatus = "running" | "success" | "cancelled" | "failed";

export interface HwEncoder {
  name: string;
  codec: string;
  /** Display name of the family this encoder belongs to, e.g. "NVIDIA",
   *  "Intel", "AMD", "Apple", "VAAPI". */
  vendor: string;
  probed: boolean;
  warning?: string;
  /** "-hwaccel" method (e.g. "cuda", "vaapi") confirmed by a real probe to
   *  decode straight into a format this encoder accepts — a fully
   *  GPU-resident pipeline. Undefined means decode stays on the CPU. */
  decodeHwaccel?: string;
}

export interface GpuInfo {
  vendor: string;
  name: string;
  isIntegrated: boolean;
  isDiscrete: boolean;
  memoryMb?: number;
  isActiveHint: boolean;
  score: number;
}

export interface GpuPresence {
  nvidia: boolean;
  intel: boolean;
  amd: boolean;
  names: string[];
  gpus: GpuInfo[];
  primary?: GpuInfo;
}

export interface EncoderList {
  available: HwEncoder[];
  bestH264?: string;
  bestH265?: string;
  gpus: GpuPresence;
  warnings: string[];
  /** Recommended concurrent-job ceiling when the resolved encoder is software
   *  (libx264/5), from CPU core count. */
  recommendedConcurrencySoftware: number;
  /** Recommended ceiling when the resolved encoder is hardware, from the
   *  primary GPU's capability. Absent when no hardware encoder is usable. */
  recommendedConcurrencyHardware?: number;
}

export interface Settings {
  outputFolder?: string;
  outputNaming: string;
  defaultQuality: Quality;
  hardwareAccel: HardwareAccel;
  updateChannel: UpdateChannel;
  concurrentJobs: number;
  notifyOnDone: boolean;
  openFolderOnDone: boolean;
  /** Cycle the home greeting's action word with the typewriter animation;
   *  when false the greeting shows a static "ffmpeg". */
  animateGreeting: boolean;
  /** Color theme: follow the OS, or force light/dark. Defaults to dark. */
  theme: Theme;
  /** UI language: follow the OS, or force English/French. Defaults to system. */
  language: LanguagePref;
}

/** An asset bundled with a preset (e.g. a watermark image), referenced in the
 *  command by a `{asset:<key>}` placeholder and copied into preset storage. */
export interface PresetAsset {
  key: string;
  file: string;
}

/** A saved custom Advanced-mode recipe: the (possibly hand-edited) ffmpeg
 *  command + output container, the structured params it derived from, and any
 *  bundled assets. Stored outside settings (see commands/presets.rs). */
export interface Preset {
  id: string;
  name: string;
  /** Epoch-millis string. */
  createdAt: string;
  version: number;
  featureId?: string;
  params: Record<string, string>;
  assets: PresetAsset[];
  ext: string;
  command: string;
}

/** Save payload: the command still has concrete asset paths; the backend copies
 *  each `assets[].sourcePath` and rewrites it to a `{asset:<key>}` placeholder. */
export interface NewPreset {
  name: string;
  featureId?: string;
  params: Record<string, string>;
  ext: string;
  command: string;
  assets: { key: string; sourcePath: string }[];
}

/** A preset resolved for use: asset placeholders replaced with the absolute path
 *  of the on-disk copy. */
export interface ResolvedPreset {
  id: string;
  name: string;
  featureId?: string;
  params: Record<string, string>;
  ext: string;
  command: string;
}

export interface JobProgressEvent {
  jobId: string;
  frame: number;
  fps: number;
  speed: number;
  outTimeMs: number;
  totalSize: number;
  percentage: number;
  etaSecs: number;
  done: boolean;
}

export interface JobDoneEvent {
  jobId: string;
  success: boolean;
  cancelled: boolean;
  outputPath: string;
  error?: string;
}

export interface JobLogEvent {
  jobId: string;
  line: string;
}

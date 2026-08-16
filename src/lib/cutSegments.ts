import { formatTimecode, parseTimecode } from "@/lib/format";

/** A time range in seconds. `end` may be Infinity for an open-ended tail. */
export interface TimeRange {
  start: number;
  end: number;
}

/**
 * Parse the `segments` prompt value — removed ranges serialized as
 * "HH:MM:SS-HH:MM:SS,HH:MM:SS-HH:MM:SS" (each side accepts anything
 * {@link parseTimecode} does). Malformed or empty/negative-length entries are
 * skipped rather than failing the whole list, so a half-typed timecode in the
 * UI degrades to "that cut doesn't apply yet" instead of a broken command.
 */
export function parseCutRanges(serialized: string): TimeRange[] {
  return serialized
    .split(",")
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk !== "")
    .flatMap((chunk) => {
      const dash = chunk.indexOf("-");
      if (dash < 0) return [];
      const start = parseTimecode(chunk.slice(0, dash));
      const end = parseTimecode(chunk.slice(dash + 1));
      return start != null && end != null && end > start ? [{ start, end }] : [];
    });
}

/** Inverse of {@link parseCutRanges} (whole-second timecodes). */
export function serializeCutRanges(ranges: TimeRange[]): string {
  return ranges
    .map((r) => `${formatTimecode(r.start)}-${formatTimecode(r.end)}`)
    .join(",");
}

/**
 * Canonicalize removed ranges: clamp to [0, duration], drop empty ones, sort,
 * and merge overlapping/touching neighbors. The UI deliberately does NOT keep
 * its ranges canonical while the user drags (that would make handles jump), so
 * canonicalization happens here, at command-build time.
 */
export function normalizeCuts(removed: TimeRange[], duration?: number): TimeRange[] {
  const max = duration ?? Infinity;
  const sorted = removed
    .map((r) => ({ start: Math.max(0, r.start), end: Math.min(r.end, max) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);

  const merged: TimeRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

/**
 * Complement of the removed ranges: the segments to keep, in order. When
 * `duration` is unknown the tail segment is open-ended (end = Infinity) — the
 * generated `trim=start=X` without an end then runs to EOF, so the command
 * works even before the media has been probed.
 */
export function keptSegments(removed: TimeRange[], duration?: number): TimeRange[] {
  const cuts = normalizeCuts(removed, duration);
  const kept: TimeRange[] = [];
  let cursor = 0;
  for (const c of cuts) {
    if (c.start > cursor) kept.push({ start: cursor, end: c.start });
    cursor = c.end;
  }
  const tailEnd = duration ?? Infinity;
  if (cursor < tailEnd) kept.push({ start: cursor, end: tailEnd });
  return kept;
}

/** Output duration in seconds once the cuts are applied. */
export function keptDurationSecs(removed: TimeRange[], duration: number): number {
  return keptSegments(removed, duration).reduce(
    (total, s) => total + (s.end - s.start),
    0,
  );
}

/**
 * The -filter_complex graph that splices `kept` segments in one pass:
 * trim/atrim each segment, reset timestamps, then concat. `hasAudio` must
 * reflect the real input — an `[0:a]` chain on an audio-less file fails, and
 * a missing one silently drops the soundtrack.
 */
export function buildCutFilter(kept: TimeRange[], hasAudio: boolean): string {
  const chains: string[] = [];
  const concatInputs: string[] = [];
  kept.forEach((seg, i) => {
    const bounds = Number.isFinite(seg.end)
      ? `start=${seg.start}:end=${seg.end}`
      : `start=${seg.start}`;
    chains.push(`[0:v]trim=${bounds},setpts=PTS-STARTPTS[v${i}]`);
    if (hasAudio) chains.push(`[0:a]atrim=${bounds},asetpts=PTS-STARTPTS[a${i}]`);
    concatInputs.push(hasAudio ? `[v${i}][a${i}]` : `[v${i}]`);
  });
  const outs = hasAudio ? "[v][a]" : "[v]";
  chains.push(
    `${concatInputs.join("")}concat=n=${kept.length}:v=1:a=${hasAudio ? 1 : 0}${outs}`,
  );
  return chains.join(";");
}

export interface CutContext {
  /** Media duration in seconds, when known (prunes cuts past the end). */
  duration?: number;
  /** Whether the input has an audio stream. */
  hasAudio: boolean;
}

/**
 * Full ffmpeg command template ({input}/{output} placeholders, backend-style)
 * removing `removed` ranges and splicing the rest. Re-encodes (H.264 CRF 23 +
 * AAC) — the price of frame-accurate cuts; `-c copy` splicing would snap to
 * keyframes. Degenerate inputs (no valid cuts, or cuts covering the whole
 * file) fall back to keeping everything, so the command is always runnable.
 */
export function buildCutCommand(removed: TimeRange[], ctx: CutContext): string {
  let kept = keptSegments(removed, ctx.duration);
  if (kept.length === 0) kept = [{ start: 0, end: Infinity }];
  const filter = buildCutFilter(kept, ctx.hasAudio);
  const maps = ctx.hasAudio ? '-map "[v]" -map "[a]"' : '-map "[v]"';
  const audioArgs = ctx.hasAudio ? " -c:a aac -b:a 128k" : "";
  return `ffmpeg -i {input} -filter_complex "${filter}" ${maps} -c:v libx264 -crf 23 -preset medium${audioArgs} {output}`;
}

import type { ReactNode, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useWaveform } from "@/lib/useWaveform";
import type { FileInfo } from "@/lib/types";

const BUCKETS = 160;
// Max bar height as a % of the track, so the loudest peak leaves headroom
// above/below instead of filling the full track height.
const MAX_BAR_PCT = 55;

interface WaveformTrackProps {
  inputFile: FileInfo | null;
  /**
   * Whether the bar centered at `frac` (0..1 across the track) renders as
   * selected (accent) or deselected (dim). Callers map the fraction onto
   * their own time model — TrimSelector keeps inside [start, end], the cut
   * editor keeps everything *outside* its removed ranges.
   */
  isSelected: (frac: number) => boolean;
  /** Exposed so the parent can hit-test pointer drags against the track. */
  trackRef: RefObject<HTMLDivElement | null>;
  /** Overlays rendered above the bars: dim regions, drag handles. */
  children?: ReactNode;
}

/**
 * The shared timeline track: a real audio waveform (peaks decoded in the Rust
 * backend) or a flat baseline for silent files, with room for selection
 * overlays. Selection semantics and drag behavior belong to the parent.
 */
export function WaveformTrack({
  inputFile,
  isSelected,
  trackRef,
  children,
}: WaveformTrackProps) {
  const { t } = useTranslation();
  const { peaks, loading } = useWaveform(
    inputFile?.path ?? null,
    BUCKETS,
    !!inputFile,
  );

  // Render `BUCKETS` bars: real peaks once decoded, a gentle flat baseline
  // otherwise.
  const bars = peaks ?? Array.from({ length: BUCKETS }, () => 0.12);

  return (
    <div
      ref={trackRef}
      className="relative h-24 rounded-[10px] border border-border-soft bg-surface-2 overflow-hidden select-none"
    >
      <div className="absolute inset-0 flex items-center gap-px px-1">
        {bars.map((h, i) => (
          <div
            key={i}
            className={cn(
              "flex-1 rounded-full transition-colors",
              isSelected((i + 0.5) / bars.length) ? "bg-accent" : "bg-elevate-5",
            )}
            style={{ height: `${Math.max(4, h * MAX_BAR_PCT)}%` }}
          />
        ))}
      </div>

      {children}

      {loading && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="text-xs text-muted">{t("trim.readingAudio")}</span>
        </div>
      )}
    </div>
  );
}

export function Handle({
  pct,
  active,
  onGrab,
}: {
  pct: number;
  active: boolean;
  onGrab: () => void;
}) {
  return (
    <div
      onPointerDown={(e) => {
        e.preventDefault();
        onGrab();
      }}
      className="absolute inset-y-0 -ml-1.5 w-3 cursor-ew-resize flex items-center justify-center group"
      style={{ left: `${pct}%` }}
    >
      <div
        className={cn(
          "h-full w-0.5 bg-accent transition-colors",
          active ? "bg-accent" : "group-hover:bg-accent",
        )}
      />
      <div
        className={cn(
          "absolute h-9 w-3 rounded-[4px] bg-accent flex flex-col items-center justify-center gap-0.5 shadow-sm",
          active ? "scale-105" : "",
        )}
      >
        <span className="h-2.5 w-px bg-white/70" />
        <span className="h-2.5 w-px bg-white/70" />
      </div>
    </div>
  );
}

export function TimeField({
  label,
  value,
  onChange,
  onBlur,
}: {
  /** Empty string skips the label row (follow-up rows in a labeled column). */
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {label !== "" && <label className="text-sm text-muted">{label}</label>}
      <div className="relative">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-accent font-mono text-base select-none pointer-events-none">
          &gt;
        </span>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          spellCheck={false}
          className="w-full pl-9 pr-4 py-3 rounded-[10px] border border-border-soft bg-surface-2 text-fg font-mono text-base outline-none focus:border-accent/40 transition-colors"
        />
      </div>
    </div>
  );
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

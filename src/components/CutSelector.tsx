import { Fragment, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatTimecode, parseTimecode } from "@/lib/format";
import {
  keptDurationSecs,
  keptSegments,
  parseCutRanges,
  serializeCutRanges,
  type TimeRange,
} from "@/lib/cutSegments";
import { WaveformTrack, Handle, TimeField, clamp } from "./WaveformTrack";
import type { FileInfo } from "@/lib/types";

interface Props {
  inputFile: FileInfo | null;
  /** Serialized removed ranges — the template's `segments` prompt value. */
  value: string;
  onChange: (key: "segments", value: string) => void;
}

interface DragTarget {
  index: number;
  edge: "start" | "end";
}

/**
 * "Remove parts" control: the shared waveform track where each removed range
 * is a dimmed region with two draggable handles; the kept parts stay accent.
 * Each range also gets a timecode field pair below, plus add/remove actions.
 * State lives entirely in the serialized `segments` prompt value — parsed on
 * the way in, serialized on the way out — so the command stays the single
 * source of truth and presets capture the cuts for free.
 */
export function CutSelector({ inputFile, value, onChange }: Props) {
  const { t } = useTranslation();
  const duration = inputFile?.duration ?? null;
  const ranges = parseCutRanges(value);

  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<DragTarget | null>(null);

  const canDrag = duration != null && duration > 0;

  function commit(next: TimeRange[]) {
    onChange("segments", serializeCutRanges(next));
  }

  // Move one bound of one range, keeping the range well-formed (start < end,
  // ≥1 s wide) so it can't invert and get dropped by the parser on the next
  // round-trip. Overlaps *between* ranges are allowed here — they're merged
  // at command-build time (see normalizeCuts), and preventing them mid-drag
  // would make handles jump.
  function updateEdge(index: number, edge: "start" | "end", seconds: number) {
    commit(
      ranges.map((r, i) => {
        if (i !== index) return r;
        return edge === "start"
          ? { ...r, start: clamp(seconds, 0, r.end - 1) }
          : { ...r, end: clamp(seconds, r.start + 1, duration ?? Infinity) };
      }),
    );
  }

  // Window-level listeners while dragging so the handle keeps tracking the
  // pointer even if it leaves the track bounds.
  useEffect(() => {
    if (!dragging || !canDrag) return;

    function onMove(e: PointerEvent) {
      const rect = trackRef.current!.getBoundingClientRect();
      const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      updateEdge(dragging!.index, dragging!.edge, ratio * duration!);
    }
    function onUp() {
      setDragging(null);
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // `value` is in the deps so onMove always edits the freshest ranges.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, canDrag, duration, value]);

  // New cuts land centered in the largest kept gap, sized to a slice of it,
  // so they never spawn on top of an existing cut.
  function addCut() {
    if (duration == null) {
      commit([...ranges, { start: 10, end: 20 }]);
      return;
    }
    const kept = keptSegments(ranges, duration).filter((s) => s.end - s.start >= 2);
    if (kept.length === 0) return; // nothing meaningful left to cut
    const largest = kept.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
    const mid = (largest.start + largest.end) / 2;
    const half = Math.max(1, (largest.end - largest.start) * 0.15);
    commit([...ranges, { start: mid - half, end: mid + half }]);
  }

  function removeCut(index: number) {
    commit(ranges.filter((_, i) => i !== index));
  }

  const keptSecs = duration != null ? keptDurationSecs(ranges, duration) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <label className="text-sm text-muted">{t("cut.segments")}</label>
        {keptSecs != null && (
          <span className="font-mono text-sm text-fg tabular-nums">
            {t("cut.keeps", { duration: formatTimecode(keptSecs) })}
          </span>
        )}
      </div>

      {/* A bar reads as selected (kept) when it's outside every removed range. */}
      <WaveformTrack
        inputFile={inputFile}
        trackRef={trackRef}
        isSelected={(frac) => {
          if (!canDrag) return true;
          const t = frac * duration;
          return !ranges.some((r) => t >= r.start && t <= r.end);
        }}
      >
        {canDrag &&
          ranges.map((r, i) => {
            const startPct = clamp((r.start / duration) * 100, 0, 100);
            const endPct = clamp((r.end / duration) * 100, 0, 100);
            return (
              <Fragment key={i}>
                {/* Dimmed region over the removed range */}
                <div
                  className="absolute inset-y-0 bg-bg/55 pointer-events-none"
                  style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }}
                />
                <Handle
                  pct={startPct}
                  active={dragging?.index === i && dragging.edge === "start"}
                  onGrab={() => setDragging({ index: i, edge: "start" })}
                />
                <Handle
                  pct={endPct}
                  active={dragging?.index === i && dragging.edge === "end"}
                  onGrab={() => setDragging({ index: i, edge: "end" })}
                />
              </Fragment>
            );
          })}
      </WaveformTrack>

      {ranges.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-4">
          <DraftTimeField
            label={i === 0 ? t("field.start") : ""}
            committed={formatTimecode(r.start)}
            onCommit={(secs) => updateEdge(i, "start", secs)}
          />
          <DraftTimeField
            label={i === 0 ? t("field.end") : ""}
            committed={formatTimecode(r.end)}
            onCommit={(secs) => updateEdge(i, "end", secs)}
          />
          <button
            onClick={() => removeCut(i)}
            title={t("cut.remove")}
            className="flex items-center justify-center h-12 w-12 rounded-[10px] border border-border-soft text-muted hover:text-fg hover:border-border-hover transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}

      <button
        onClick={addCut}
        className="flex items-center justify-center gap-2 py-2 rounded-[10px] border border-dashed border-border text-sm text-muted hover:text-fg hover:border-border-hover transition-colors"
      >
        <Plus className="w-4 h-4" />
        {t("cut.add")}
      </button>
    </div>
  );
}

/**
 * TimeField wrapper that tolerates mid-keystroke states: the raw draft is
 * shown while typing (parsable prefixes commit live through the same clamp
 * path as dragging), and the canonical clamped timecode replaces it on blur.
 */
function DraftTimeField({
  label,
  committed,
  onCommit,
}: {
  label: string;
  committed: string;
  onCommit: (seconds: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <TimeField
      label={label}
      value={draft ?? committed}
      onChange={(v) => {
        setDraft(v);
        const secs = parseTimecode(v);
        if (secs != null) onCommit(secs);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

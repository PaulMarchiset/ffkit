import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatTimecode, parseTimecode } from "@/lib/format";
import { WaveformTrack, Handle, TimeField, clamp } from "./WaveformTrack";
import type { FileInfo } from "@/lib/types";

interface Props {
  inputFile: FileInfo | null;
  startValue: string;
  endValue: string;
  onChange: (key: "start" | "end", value: string) => void;
}

/**
 * Trim "Selection" control: the shared waveform track with two draggable
 * handles mapped to the file's actual duration. The handles and the Start/End
 * timecode fields stay in sync; for files with no audio the track renders a
 * flat baseline and still works as a scrubber.
 */
export function TrimSelector({ inputFile, startValue, endValue, onChange }: Props) {
  const { t } = useTranslation();
  const duration = inputFile?.duration ?? null;

  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<"start" | "end" | null>(null);

  // Selection in seconds, derived from the timecode fields (clamped to media).
  const startSec = clamp(parseTimecode(startValue) ?? 0, 0, duration ?? Infinity);
  const endSec = clamp(
    parseTimecode(endValue) ?? duration ?? 0,
    0,
    duration ?? Infinity,
  );

  const canDrag = duration != null && duration > 0;
  const startPct = canDrag ? (startSec / duration) * 100 : 0;
  const endPct = canDrag ? (endSec / duration) * 100 : 100;

  // Window-level listeners while dragging so the handle keeps tracking the
  // pointer even if it leaves the track bounds.
  useEffect(() => {
    if (!dragging || !canDrag) return;

    function timeAt(clientX: number): number {
      const rect = trackRef.current!.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return ratio * duration!;
    }

    function onMove(e: PointerEvent) {
      const t = timeAt(e.clientX);
      if (dragging === "start") {
        onChange("start", formatTimecode(clamp(t, 0, endSec)));
      } else {
        onChange("end", formatTimecode(clamp(t, startSec, duration!)));
      }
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
  }, [dragging, canDrag, duration, startSec, endSec, onChange]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <label className="text-sm text-muted">{t("trim.selection")}</label>
        <span className="font-mono text-sm text-fg tabular-nums">
          {formatTimecode(Math.max(0, endSec - startSec))}
        </span>
      </div>

      {/* A bar is "selected" when its center falls inside [start, end]. */}
      <WaveformTrack
        inputFile={inputFile}
        trackRef={trackRef}
        isSelected={(frac) => {
          if (!canDrag) return true;
          const t = frac * duration;
          return t >= startSec && t <= endSec;
        }}
      >
        {canDrag && (
          <>
            {/* Dimmed regions outside the selection */}
            <div
              className="absolute inset-y-0 left-0 bg-bg/55 pointer-events-none"
              style={{ width: `${startPct}%` }}
            />
            <div
              className="absolute inset-y-0 right-0 bg-bg/55 pointer-events-none"
              style={{ width: `${100 - endPct}%` }}
            />
            {/* Draggable handles */}
            <Handle pct={startPct} active={dragging === "start"} onGrab={() => setDragging("start")} />
            <Handle pct={endPct} active={dragging === "end"} onGrab={() => setDragging("end")} />
          </>
        )}
      </WaveformTrack>

      <div className="grid grid-cols-2 gap-4">
        <TimeField label={t("field.start")} value={startValue} onChange={(v) => onChange("start", v)} />
        <TimeField label={t("field.end")} value={endValue} onChange={(v) => onChange("end", v)} />
      </div>
    </div>
  );
}

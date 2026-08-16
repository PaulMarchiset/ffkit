import { useState } from "react";
import type { BatchItem, JobInputMeta } from "@/lib/types";

export interface ActiveJob {
  id: string;
  outputPath: string;
  input?: JobInputMeta;
}

/**
 * What the main area shows when Settings is closed. A single discriminated
 * value — rather than independent `show*` booleans — so impossible
 * combinations (job and batch view at once) can't be represented, and a
 * handler leaving one screen can't clobber state belonging to another.
 */
export type Screen =
  | { kind: "converter" }
  | { kind: "job"; job: ActiveJob }
  | { kind: "batch" };

/**
 * The app shell's navigation state machine: which screen is showing, plus the
 * active batch. The batch outlives its screen — "Run in background" returns to
 * the converter but keeps the batch reopenable from the dock — which is why
 * its items live here rather than on the "batch" variant of `screen`.
 *
 * `resetConverter` is invoked whenever a navigation frees the drop zone for a
 * new file (the shell wires it to SimpleMode's imperative reset).
 */
export function useAppNavigation(resetConverter: () => void) {
  const [screen, setScreen] = useState<Screen>({ kind: "converter" });
  const [activeBatch, setActiveBatch] = useState<BatchItem[] | null>(null);

  // Open the progress view for a job — whether it was just started (SimpleMode,
  // which forwards input metadata for the result card) or picked from the dock
  // (JobsDock, where that metadata isn't available).
  function showJobProgress(jobId: string, outputPath: string, input?: JobInputMeta) {
    setScreen({ kind: "job", job: { id: jobId, outputPath, input } });
  }

  // Open the batch progress screen for a freshly-started preset batch.
  function showBatchProgress(items: BatchItem[]) {
    setActiveBatch(items);
    setScreen({ kind: "batch" });
  }

  // Dock click: reopen the batch screen if the picked job belongs to the active
  // batch, otherwise open the single-job progress view.
  function handleDockSelect(jobId: string, outputPath: string) {
    if (activeBatch?.some((b) => b.jobId === jobId)) {
      setScreen({ kind: "batch" });
    } else {
      showJobProgress(jobId, outputPath);
    }
  }

  // Return to the converter with a fresh drop zone — clears the selected media
  // (quality/advanced settings are preserved). Shared by "Run in background"
  // (both views) and single-job "Convert another". Deliberately does NOT touch
  // `activeBatch`: a backgrounded batch is independent of whatever view is
  // being left and must stay reopenable from the dock.
  function returnToConverter() {
    setScreen({ kind: "converter" });
    resetConverter();
  }

  // Leave the current view but KEEP the selected clips — offered on a failed
  // or cancelled run so the command/settings can be fixed and re-run on the
  // same media (unlike "Convert another", which clears the drop zone). Like
  // returnToConverter, leaves a backgrounded batch alone.
  function returnKeepingClips() {
    setScreen({ kind: "converter" });
  }

  // Closing the *batch* screen for good ("Convert another" / keep-clips
  // exits): the batch is finished business, so also drop it — unlike "Run in
  // background" (returnToConverter), which keeps it alive for the dock.
  function closeBatch() {
    setActiveBatch(null);
    returnToConverter();
  }
  function closeBatchKeepingClips() {
    setActiveBatch(null);
    returnKeepingClips();
  }

  return {
    screen,
    activeBatch,
    showJobProgress,
    showBatchProgress,
    handleDockSelect,
    returnToConverter,
    returnKeepingClips,
    closeBatch,
    closeBatchKeepingClips,
  };
}

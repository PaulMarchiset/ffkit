import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { ChevronDown, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FileDropZone } from "./FileDropZone";
import { FileCard } from "./FileCard";
import { FileList } from "./FileList";
import { QualityButtons } from "./QualityButtons";
import { AdvancedMode } from "./AdvancedMode";
import { HeroGreeting } from "./HeroGreeting";
import { jobsService } from "@/lib/services/jobsService";
import { pickVideoFiles, pickOutputFile, pickOutputFolder } from "@/lib/dialogs";
import { useFileDrop } from "@/lib/useFileDrop";
import { useFileSelection } from "@/lib/useFileSelection";
import { defaultOutputPath, replaceExtension } from "@/lib/path";
import { useSettings } from "@/lib/settingsContext";
import { usePresets } from "@/lib/presetsContext";
import { cn } from "@/lib/cn";
import type {
  BatchItem,
  FileInfo,
  JobInputMeta,
  JobSpec,
  Quality,
} from "@/lib/types";

/** Advanced panel timings, in ms. Fed to the transitions as an inline duration
 *  rather than a `duration-*` class so these are the ONLY place the numbers
 *  live: the unmount timer has to outlast the collapse, and a class that drifts
 *  from the constant pulls the content out from under an animation still in
 *  flight — which reads as the panel snapping shut halfway.
 *  Closing is the slower of the two on purpose: a collapse played at the
 *  expand's speed always feels more abrupt than it measures. */
const ADVANCED_OPEN_MS = 600;
const ADVANCED_CLOSE_MS = 600;
/** Small margin so the unmount lands after the last painted frame, never on it. */
const ADVANCED_UNMOUNT_MS = ADVANCED_CLOSE_MS + 60;
/** How long the page takes to settle back up — it runs alongside the collapse,
 *  not after it. Paced by the distance travelled: a fixed duration makes a long
 *  climb race and a short one crawl. */
function settleDuration(px: number) {
  return Math.round(Math.min(1000, Math.max(350, px * 2.2)));
}

/** easeInOutCubic — the JS twin of the CSS ease-in-out the panel collapses on,
 *  so the two motions share a shape and not just a start. */
function easeInOut(p: number) {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

/** Nearest scrollable ancestor — the app's <main>, but found rather than
 *  assumed so this keeps working if the shell is restructured. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if (oy === "auto" || oy === "scroll") return n;
  }
  return null;
}

interface Props {
  /** Called when a preset batch is started — drives the batch progress screen. */
  onBatchStart: (items: BatchItem[]) => void;
  /** Single-job start, used by Advanced (raw) mode. */
  onJobStart: (jobId: string, outputPath: string, input?: JobInputMeta) => void;
}

/** Imperative handle so the shell can request "Convert another" (clear media). */
export interface SimpleModeHandle {
  /** Clear the selected media, keeping quality / advanced settings. */
  reset: () => void;
}

export const SimpleMode = forwardRef<SimpleModeHandle, Props>(function SimpleMode(
  { onBatchStart, onJobStart },
  ref,
) {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { presets, apply: applyPresetCtx } = usePresets();

  const selection = useFileSelection();
  const { files, overrides } = selection;

  // Saved preset to run across the whole batch (instead of the quality buttons).
  const [batchPresetId, setBatchPresetId] = useState<string | null>(null);
  const [globalQuality, setGlobalQuality] = useState<Quality>(
    settings?.defaultQuality ?? "medium",
  );
  const [outputFolder, setOutputFolder] = useState<string | undefined>(
    settings?.outputFolder,
  );
  // Per-file custom output paths, keyed by input path — parallel to the hook's
  // quality overrides, so a destination the user picked by hand survives the
  // single↔batch transitions instead of being recomputed away.
  const [outputOverrides, setOutputOverrides] = useState<Record<string, string>>({});
  const [converting, setConverting] = useState(false);
  // Conversion errors (the collection's own probe errors live on `selection`).
  const [error, setError] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  // Advanced is unmounted while closed (its command state is meant to be
  // discarded), but a collapse needs something to animate against — so the
  // panel outlives the toggle by one animation and is dropped after.
  const [advancedMounted, setAdvancedMounted] = useState(false);
  // Height of a throwaway spacer that stands in for the panel while it closes.
  // Collapsing the panel shortens the document, and once scrollTop passes the
  // new maximum the browser clamps it every frame — so from the bottom of the
  // page the close doubles as a scroll upward, at whatever speed the panel
  // happens to be shrinking. The spacer holds the document at its old height
  // through the collapse (scroll frozen, nothing above the panel moves), then
  // gives that height back on its own slower curve. It is only ever as tall as
  // the scroll that would actually have been clamped, so from anywhere but the
  // bottom of the page it stays at 0 and nothing changes.
  const [settleHeight, setSettleHeight] = useState(0);
  const settleRaf = useRef<number | null>(null);
  const advancedRef = useRef<HTMLDivElement>(null);

  const namingPattern = settings?.outputNaming ?? "{name}_{quality}_ffkit";

  // The active batch preset, resolved against the live list so a deleted preset
  // silently falls back to quality mode.
  const batchPreset = presets.find((p) => p.id === batchPresetId) ?? null;

  // A lone file gets the original single-file card + single-job flow ("old look").
  const singleFile = files.length === 1 ? files[0] : null;
  const singleQuality = singleFile
    ? (overrides[singleFile.path] ?? globalQuality)
    : globalQuality;

  // Resolve a file's destination: an explicit per-file override wins, otherwise
  // it's derived from the naming pattern / folder / quality. Deriving (instead
  // of storing) is the fix for the old single-file flow, where a re-derivation
  // effect silently clobbered a hand-picked path on any quality/folder change.
  const outputPathFor = (file: FileInfo, quality?: Quality) =>
    outputOverrides[file.path] ??
    defaultOutputPath(file.path, namingPattern, outputFolder, quality);

  const singleOutput = singleFile ? outputPathFor(singleFile, singleQuality) : "";

  // Seed the output folder from settings once it loads (only while untouched).
  const folderTouched = useRef(false);
  useEffect(() => {
    if (!folderTouched.current && settings?.outputFolder !== undefined) {
      setOutputFolder(settings.outputFolder);
    }
  }, [settings?.outputFolder]);

  // "Convert another": clear the media so the drop zone returns. Quality /
  // advanced settings are intentionally kept.
  const handleNewConversion = useCallback(() => {
    selection.reset();
    setBatchPresetId(null);
    setOutputOverrides({});
    setError(null);
  }, [selection.reset]);
  useImperativeHandle(ref, () => ({ reset: handleNewConversion }), [handleNewConversion]);

  // Mounting has to land in the SAME commit as the toggle: mounting a frame
  // later would leave the grid row already at 1fr, and the open would pop
  // instead of animating.
  function cancelSettle() {
    if (settleRaf.current !== null) {
      cancelAnimationFrame(settleRaf.current);
      settleRaf.current = null;
    }
  }
  useEffect(() => cancelSettle, []);

  function toggleAdvanced() {
    if (!showAdvanced) {
      cancelSettle();
      setSettleHeight(0);
      setAdvancedMounted(true);
      setShowAdvanced(true);
      return;
    }
    startSettle();
    setShowAdvanced(false);
  }

  /**
   * Runs alongside the collapse. Shortening the document pulls scrollTop down
   * with it once it passes the new maximum, so from the bottom of the page a
   * close doubles as a scroll — at whatever rate the panel happens to be
   * shrinking, which is not a rate anyone chose. The spacer holds the document
   * at its old height for the whole collapse so that clamp never fires, and
   * scrollTop is driven by hand instead. Driving it is what lets the two move
   * *together*: left to the clamp, the scroll can only ever be a side effect of
   * the panel's shrink.
   */
  function startSettle() {
    const panel = advancedRef.current;
    const scroller = scrollParent(panel);
    if (!panel || !scroller) return;

    const lost = panel.getBoundingClientRect().height;
    // Room already below the viewport costs no scroll; only the rest moves.
    const slack = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    const move = lost - slack;
    if (move <= 0) return; // not near the bottom — nothing to absorb.

    const from = scroller.scrollTop;
    const to = Math.max(0, from - move);
    // A few px over: sub-pixel layout against an integer scrollHeight would
    // otherwise leave the clamp a pixel to nibble mid-collapse.
    setSettleHeight(Math.ceil(move) + 4);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scroller.scrollTop = to;
      setSettleHeight(0);
      return;
    }

    const ms = settleDuration(move);
    const t0 = performance.now();
    const step = () => {
      const progress = Math.min(1, (performance.now() - t0) / ms);
      scroller.scrollTop = from + (to - from) * easeInOut(progress);
      if (progress < 1) {
        settleRaf.current = requestAnimationFrame(step);
        return;
      }
      settleRaf.current = null;
      // scrollTop has already arrived, so handing the height back costs no
      // clamp and moves nothing.
      setSettleHeight(0);
    };
    settleRaf.current = requestAnimationFrame(step);
  }

  useEffect(() => {
    if (showAdvanced || !advancedMounted) return;
    const id = window.setTimeout(() => setAdvancedMounted(false), ADVANCED_UNMOUNT_MS);
    return () => window.clearTimeout(id);
  }, [showAdvanced, advancedMounted]);

  // Stable add handler from the hook lets the drop subscription bind once.
  const dragging = useFileDrop({ onDrop: selection.addPaths });

  async function handleAddFiles() {
    const paths = await pickVideoFiles();
    if (paths.length > 0) await selection.addPaths(paths);
  }

  // "Click to change" on a single file: replace the selection rather than append.
  // The old file is gone, so drop its custom output along with it.
  async function handleChangeFile() {
    const paths = await pickVideoFiles();
    if (paths.length > 0) {
      setOutputOverrides({});
      await selection.replaceWith(paths);
    }
  }

  async function handleChangeOutputFolder() {
    const folder = await pickOutputFolder();
    if (folder) {
      folderTouched.current = true;
      setOutputFolder(folder);
    }
  }

  async function handleChangeSingleOutput() {
    if (!singleFile) return;
    const path = await pickOutputFile(singleOutput || undefined);
    if (path) {
      const target = singleFile.path;
      setOutputOverrides((prev) => ({ ...prev, [target]: path }));
    }
  }

  // Single-file convert keeps the original single-job experience (JobProgress).
  async function handleConvertSingle() {
    if (!singleFile) return;
    setError(null);
    setConverting(true);
    try {
      const jobId = await jobsService.start({
        inputPath: singleFile.path,
        outputPath: singleOutput,
        mode: "preset",
        quality: singleQuality,
        totalDurationMs:
          singleFile.duration != null ? Math.round(singleFile.duration * 1000) : undefined,
      });
      onJobStart(jobId, singleOutput, {
        size: singleFile.size,
        durationMs:
          singleFile.duration != null ? Math.round(singleFile.duration * 1000) : undefined,
      });
    } catch (e) {
      setError(String(e));
    } finally {
      setConverting(false);
    }
  }

  async function handleConvertAll() {
    if (files.length === 0) return;
    setError(null);
    setConverting(true);
    try {
      const durationOf = (f: FileInfo) =>
        f.duration != null ? Math.round(f.duration * 1000) : undefined;

      let specs: JobSpec[];
      let label: string | undefined;
      let qualities: (Quality | undefined)[];

      if (batchPreset) {
        // One saved preset run on every file: resolve once (asset placeholders →
        // on-disk paths) and reuse the raw command, swapping the output ext.
        const resolved = await applyPresetCtx(batchPreset.id);
        label = resolved.name;
        qualities = files.map(() => undefined);
        specs = files.map((f) => ({
          inputPath: f.path,
          // A preset forces its own container, so keep the user's chosen base
          // (override or derived) but swap the extension to the preset's.
          outputPath: replaceExtension(outputPathFor(f), resolved.ext),
          mode: "raw",
          rawTemplate: resolved.command,
          totalDurationMs: durationOf(f),
        }));
      } else {
        qualities = files.map((f) => overrides[f.path] ?? globalQuality);
        specs = files.map((f, i) => ({
          inputPath: f.path,
          outputPath: outputPathFor(f, qualities[i]),
          mode: "preset",
          quality: qualities[i],
          totalDurationMs: durationOf(f),
        }));
      }

      const ids = await jobsService.startBatch(specs);
      const items: BatchItem[] = ids.map((jobId, i) => ({
        jobId,
        file: files[i],
        quality: qualities[i],
        label,
        outputPath: specs[i].outputPath,
      }));
      onBatchStart(items);
    } catch (e) {
      setError(String(e));
    } finally {
      setConverting(false);
    }
  }

  // Both directions share these, so the chevron, the height and the fade stay
  // locked together. ease-out opens (leaves fast, settles in); ease-in-out
  // closes, so the panel departs gently instead of being yanked away on the
  // first frame — ease-out collapses at full speed from a standing start.
  const advancedMs = showAdvanced ? ADVANCED_OPEN_MS : ADVANCED_CLOSE_MS;
  const advancedEase = showAdvanced ? "ease-out" : "ease-in-out";
  const advancedDuration = { transitionDuration: `${advancedMs}ms` };

  const hasFiles = files.length > 0;
  const advancedFile = files[0] ?? null;
  const advancedOutput = advancedFile
    ? defaultOutputPath(advancedFile.path, namingPattern, outputFolder, globalQuality)
    : "";
  // Probe errors surface before any files exist; conversion errors only after.
  const shownError = selection.error ?? error;

  return (
    <div className="flex flex-col items-center gap-6 max-w-2xl mx-auto w-full pt-[18vh] pb-8">
      <HeroGreeting />

      <div className="w-full flex flex-col gap-3">
        {files.length === 0 ? (
          <FileDropZone
            onClick={handleAddFiles}
            dragging={dragging}
            loading={selection.loading}
            error={selection.error}
          />
        ) : singleFile ? (
          <>
            <FileCard
              file={singleFile}
              onClick={handleChangeFile}
              onConvert={handleConvertSingle}
              converting={converting}
              outputPath={singleOutput}
              onChangeOutput={handleChangeSingleOutput}
              quality={singleQuality}
            />
            <button
              onClick={handleAddFiles}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-border text-sm text-muted hover:text-fg hover:border-border-hover transition-colors"
            >
              <Plus className="w-4 h-4" />
              {t("batch.addClips")}
            </button>
          </>
        ) : (
          <FileList
            files={files}
            overrides={overrides}
            globalQuality={globalQuality}
            selected={selection.selected}
            outputFolder={outputFolder}
            namingPattern={namingPattern}
            loading={selection.loading}
            converting={converting}
            onAddFiles={handleAddFiles}
            onRemoveFile={selection.removeFile}
            onToggleSelect={selection.toggleSelect}
            onToggleSelectAll={selection.toggleSelectAll}
            onApplyQuality={selection.applyQuality}
            onChangeOutputFolder={handleChangeOutputFolder}
            onConvertAll={handleConvertAll}
            onRemoveSelected={selection.removeSelected}
          />
        )}

        {files.length > 1 && presets.length > 0 && (
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <span className="mr-1 text-xs text-muted">{t("preset.applyToAll")}</span>
            {presets.map((p) => (
              <button
                key={p.id}
                onClick={() =>
                  setBatchPresetId((id) => (id === p.id ? null : p.id))
                }
                className={cn(
                  "px-3 py-1.5 rounded-md border text-sm transition-colors",
                  batchPreset?.id === p.id
                    ? "border-transparent bg-surface-2 text-fg"
                    : "border-border text-subtle hover:text-fg hover:border-border-hover",
                )}
              >
                {p.name}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-[1fr_auto_1fr] items-center">
          <div />
          {/* In preset mode the quality buttons are dimmed; clicking one returns
              the batch to per-file quality. */}
          <div className={cn("transition-opacity", batchPreset && "opacity-40")}>
            <QualityButtons
              value={globalQuality}
              onChange={(q) => {
                setGlobalQuality(q);
                setBatchPresetId(null);
              }}
            />
          </div>
          <div className="flex justify-end">
            <button
              onClick={toggleAdvanced}
              aria-expanded={showAdvanced}
              className="flex items-center gap-1 px-4 py-2 text-sm text-muted hover:text-fg transition-colors"
            >
              {t("common.advanced")}
              <ChevronDown
                style={advancedDuration}
                className={cn(
                  "w-3.5 h-3.5 transition-transform motion-reduce:transition-none",
                  advancedEase,
                  showAdvanced && "rotate-180",
                )}
              />
            </button>
          </div>
        </div>

        {hasFiles && shownError && <p className="text-sm text-red-400">{shownError}</p>}
      </div>

      {/* Animating a grid row from 0fr to 1fr is the one way to transition to a
          height the content decides, with no measuring and no fixed max-height
          to outgrow. The wrapper is always in the tree so both directions have
          a starting value; -mt-6 cancels the gap this column sets while it
          is closed (the inner mt-6 gives that spacing back, inside the clip). */}
      <div
        ref={advancedRef}
        aria-hidden={!showAdvanced}
        style={advancedDuration}
        className={cn(
          "-mt-6 grid w-full transition-[grid-template-rows] motion-reduce:transition-none",
          advancedEase,
          showAdvanced ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div
            style={advancedDuration}
            className={cn(
              "mt-6 rounded-2xl bg-surface overflow-hidden transition-opacity motion-reduce:transition-none",
              advancedEase,
              // The fade rides the full collapse rather than finishing early:
              // content that blinks out and leaves an empty box to shut is a
              // good part of what made the close feel harsh.
              showAdvanced ? "opacity-100" : "opacity-0",
            )}
          >
            {advancedMounted && (
              <div className="px-5 py-4">
                {/* Advanced (raw) mode is single-file; it operates on the first
                    file in the list. Batching the raw path is a separate
                    follow-up. */}
                {files.length > 1 && (
                  <p className="mb-3 text-xs text-muted">
                    {t("batch.advancedSingleFile", { name: advancedFile?.name })}
                  </p>
                )}
                <AdvancedMode
                  inputFile={advancedFile}
                  outputPath={advancedOutput}
                  onJobStart={onJobStart}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* The height borrowed for the collapse (see startSettle). It is a static
          shim, never animated: the motion people see is scrollTop, driven on a
          curve we picked. -mt-6 cancels this column's gap so that at 0 it costs
          nothing, exactly like the panel above it. */}
      <div
        aria-hidden
        style={{ height: settleHeight }}
        className="-mt-6 w-full flex-shrink-0"
      />
    </div>
  );
});

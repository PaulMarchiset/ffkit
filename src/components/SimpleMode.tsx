import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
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
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1 px-4 py-2 text-sm text-muted hover:text-fg transition-colors"
            >
              {t("common.advanced")}
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {hasFiles && shownError && <p className="text-sm text-red-400">{shownError}</p>}
      </div>

      {showAdvanced && (
        <div className="w-full rounded-2xl bg-surface overflow-hidden">
          <div className="px-5 py-4">
            {/* Advanced (raw) mode is single-file; it operates on the first file
                in the list. Batching the raw path is a separate follow-up. */}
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
        </div>
      )}
    </div>
  );
});

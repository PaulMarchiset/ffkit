import { useEffect, useState } from "react";
import { FeatureButtons } from "./FeatureButtons";
import { PresetMenu } from "./PresetMenu";
import { CommandEditor } from "./CommandEditor";
import { ConfirmOverwritePanel } from "./ConfirmOverwritePanel";
import { PromptTemplatePanel } from "./PromptTemplatePanel";
import { jobsService } from "@/lib/services/jobsService";
import { usePresets } from "@/lib/presetsContext";
import type { FileInfo, JobInputMeta, NewPreset, Preset } from "@/lib/types";
import { useCommandState } from "@/lib/useCommandState";
import { usePromptTemplate } from "@/lib/usePromptTemplate";
import {
  defaultCommandTemplate,
  defaultPromptValues,
  defaultTemplateExt,
  FEATURE_TEMPLATES,
  inferContainerExt,
  resolveTemplateCommand,
  type CommandBuildContext,
  type FeatureTemplate,
} from "@/lib/ffmpeg-args";
import { basename, outputPathIssue, replaceExtension } from "@/lib/path";
import { useTranslation } from "react-i18next";
import { RefreshCw, Zap } from "lucide-react";

interface Props {
  inputFile: FileInfo | null;
  outputPath: string;
  onJobStart: (jobId: string, outputPath: string, input?: JobInputMeta) => void;
}

export function AdvancedMode({ inputFile, outputPath, onJobStart }: Props) {
  const { t } = useTranslation();
  const cmd = useCommandState(defaultCommandTemplate());
  const prompts = usePromptTemplate();
  // The selected saved preset — drives the dropdown checkmark/trigger and the
  // "Update preset" action. Deliberately NOT cleared when the user browses
  // categories or picks a template, so edits can still be saved back to it.
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  // The built-in feature the current command derives from: highlights the
  // template pill and is stored as a preset's `featureId` on save/update.
  const [featureId, setFeatureId] = useState<string | null>(null);
  // Output container extension for the active template. Seeded from the default
  // template (mp4, matching the default command) and updated on each selection;
  // the run output path's extension is derived from this so the file name
  // matches the format the command actually encodes.
  const [activeExt, setActiveExt] = useState(defaultTemplateExt());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    presets,
    save: savePresetCtx,
    update: updatePresetCtx,
    rename: renamePresetCtx,
    remove: removePresetCtx,
    apply: applyPresetCtx,
  } = usePresets();

  // Media facts templates may need to build their command (see
  // resolveTemplateCommand). `hasAudio` defaults to true with no file — the
  // common case — and the rebuild effect below corrects the command once a
  // real file is known.
  const buildCtx: CommandBuildContext = {
    duration: inputFile?.duration,
    hasAudio: inputFile ? inputFile.audioCodec != null : true,
  };

  function handleFeatureSelect(template: FeatureTemplate) {
    setFeatureId(template.id);
    setActiveExt(template.ext);
    if (template.prompts && template.prompts.length > 0) {
      // Seed defaults and reflect the fully substituted command immediately;
      // the parameter controls then drive the command live (no Apply step).
      const values = defaultPromptValues(template);
      prompts.start(template);
      cmd.requestApply(resolveTemplateCommand(template, values, buildCtx));
    } else {
      prompts.cancel();
      cmd.requestApply(template.command);
    }
  }

  function handleParamChange(key: string, value: string) {
    prompts.setValue(key, value);
    if (prompts.pending) {
      const next = { ...prompts.values, [key]: value };
      cmd.forceApply(resolveTemplateCommand(prompts.pending, next, buildCtx));
    }
  }

  // A builder-based command (cut) bakes media facts into its structure, so a
  // change of file — different audio presence or duration — must rebuild it.
  // Hand-edited commands are left alone: the user owns them at that point.
  useEffect(() => {
    const tpl = prompts.pending;
    if (!tpl?.build || cmd.isDirty) return;
    cmd.forceApply(tpl.build(prompts.values, buildCtx));
    // Only media facts retrigger the rebuild; value edits already rebuild via
    // handleParamChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputFile?.duration, inputFile?.audioCodec]);

  // Apply a saved preset: resolve its asset placeholders to on-disk paths, drop
  // the command into the editor, and leave structured (prompt) mode — it's a raw
  // command now. The chip highlights via `activePresetId`.
  async function handleApplyPreset(preset: Preset) {
    setError(null);
    try {
      const resolved = await applyPresetCtx(preset.id);
      prompts.cancel();
      setSelectedPresetId(preset.id);
      setFeatureId(resolved.featureId ?? null);
      setActiveExt(resolved.ext);
      cmd.requestApply(resolved.command);
    } catch (e) {
      setError(String(e));
    }
  }

  // Snapshot the current editor state as a preset payload. Bundles asset-valued
  // params (e.g. the watermark image) declared by the underlying feature,
  // skipping empty values and already-bundled placeholders.
  function buildPayload(name: string): NewPreset {
    const template = featureId
      ? FEATURE_TEMPLATES.find((t) => t.id === featureId)
      : undefined;
    const assets = (template?.assetKeys ?? [])
      .map((key) => ({ key, sourcePath: prompts.values[key] ?? "" }))
      .filter((a) => a.sourcePath.trim() !== "" && !a.sourcePath.startsWith("{asset:"));
    return {
      name,
      featureId: featureId ?? undefined,
      params: prompts.values,
      ext: activeExt,
      command: cmd.command,
      assets,
    };
  }

  async function handleSavePreset(name: string) {
    setError(null);
    try {
      const saved = await savePresetCtx(buildPayload(name));
      // The freshly-saved preset becomes the selection (so "Update" targets it).
      setSelectedPresetId(saved.id);
    } catch (e) {
      setError(String(e));
    }
  }

  // Overwrite an existing preset (its name is kept) with the current settings,
  // then re-baseline the editor so it reads as "saved".
  async function handleUpdatePreset(preset: Preset) {
    setError(null);
    try {
      await updatePresetCtx(preset.id, buildPayload(preset.name));
      cmd.forceApply(cmd.command);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleDeletePreset(id: string) {
    try {
      await removePresetCtx(id);
      if (selectedPresetId === id) setSelectedPresetId(null);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleRenamePreset(id: string, name: string) {
    try {
      await renamePresetCtx(id, name);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleRun() {
    if (!inputFile || !outputPath) return;
    setError(null);

    // Catch an output name ffmpeg can't open (missing extension, or a Windows
    // reserved character) up front, with a precise message instead of ffmpeg's
    // cryptic "Error opening output files: Invalid argument". finalOutput's
    // extension already follows the command (see the finalExt hoist above).
    const issue = outputPathIssue(finalOutput);
    if (issue) {
      setError(t(`output.${issue.key}`, { name: issue.name, char: issue.char }));
      return;
    }

    setRunning(true);
    try {
      // Progress tracks the OUTPUT's duration when the template can predict it
      // (trim/cut produce less than the input); otherwise the input's. Skipped
      // for hand-edited commands, whose prompt values may no longer match.
      const outputSecs =
        !cmd.isDirty && prompts.pending?.outputDurationSecs
          ? prompts.pending.outputDurationSecs(prompts.values, buildCtx)
          : undefined;
      const totalSecs = outputSecs ?? inputFile.duration;

      // The backend substitutes {input}/{output} and tokenizes the template
      // (see ffmpeg::raw_args). The frontend only forwards the template + paths.
      const jobId = await jobsService.start({
        inputPath: inputFile.path,
        outputPath: finalOutput,
        mode: "raw",
        rawTemplate: cmd.command,
        totalDurationMs:
          totalSecs != null ? Math.round(totalSecs * 1000) : undefined,
      });
      onJobStart(jobId, finalOutput, {
        size: inputFile.size,
        durationMs:
          inputFile.duration != null ? Math.round(inputFile.duration * 1000) : undefined,
      });
    } catch (e) {
      setError(String(e));
    } finally {
      setRunning(false);
    }
  }

  // Resolve the output path exactly as handleRun will, so the UI can both show
  // it and validate it live. When the command has been edited away from its
  // template, the container follows the command; otherwise the template's ext.
  const finalExt = (cmd.isDirty ? inferContainerExt(cmd.command) : null) ?? activeExt;
  const finalOutput = outputPath ? replaceExtension(outputPath, finalExt) : "";

  // The currently-applied saved preset (if any) — surfaces the "Update preset"
  // action next to the template pills so edits can be saved back in place.
  const activePreset = presets.find((p) => p.id === selectedPresetId) ?? null;

  return (
    <div className="flex flex-col gap-3">
      <FeatureButtons
        onSelect={handleFeatureSelect}
        activeId={featureId ?? undefined}
        rightSlot={
          <PresetMenu
            presets={presets}
            activeId={selectedPresetId ?? undefined}
            onApply={handleApplyPreset}
            onRename={handleRenamePreset}
            onDelete={handleDeletePreset}
            onSave={handleSavePreset}
            canSave={cmd.command.trim() !== ""}
          />
        }
        templateRightSlot={
          activePreset ? (
            <button
              onClick={() => handleUpdatePreset(activePreset)}
              className="inline-flex flex-shrink-0 items-center gap-1.5 h-8 px-2 rounded-[9px] text-sm text-accent hover:bg-surface-2 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t("preset.update")}
            </button>
          ) : undefined
        }
      />

      <ConfirmOverwritePanel
        visible={cmd.isPendingOverwrite}
        onReplace={cmd.confirmReplace}
        onCancel={cmd.cancelReplace}
      />

      <CommandEditor
        command={cmd.command}
        onChange={cmd.onCommandChange}
        onReset={cmd.resetToPreset}
        isDirty={cmd.isDirty}
      />

      <PromptTemplatePanel
        template={prompts.pending}
        values={prompts.values}
        onValueChange={handleParamChange}
        inputFile={inputFile}
      />

      {finalOutput && (
        <p className="text-xs text-muted truncate" title={finalOutput}>
          {t("output.willWrite")}: <span className="font-mono">{basename(finalOutput)}</span>
        </p>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        onClick={handleRun}
        disabled={!inputFile || !outputPath || running}
        className="mt-3 w-full flex items-center justify-center py-2 rounded-[10px] text-base font-medium text-white bg-accent hover:bg-accent/90 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
      ><Zap className="mr-2 mb-1 scale-85" />
        {running ? "Starting…" : "Run"}
      </button>
    </div>
  );
}

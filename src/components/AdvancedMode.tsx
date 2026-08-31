import { useEffect, useState } from "react";
import { FeatureButtons } from "./FeatureButtons";
import { PresetMenu } from "./PresetMenu";
import { CommandEditor } from "./CommandEditor";
import { ConfirmOverwritePanel } from "./ConfirmOverwritePanel";
import { PromptTemplatePanel } from "./PromptTemplatePanel";
import { jobsService } from "@/lib/services/jobsService";
import { cn } from "@/lib/cn";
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
import { outputPathIssue, replaceExtension } from "@/lib/path";
import { useTranslation } from "react-i18next";
import { Save, Zap } from "lucide-react";

// Run sizes itself from its padding (8px + a 24px line + the icon's 4px nudge
// + 6px = 42). The preset controls take that height verbatim so the action bar
// reads as one row of equal-weight controls rather than a big button flanked
// by two small ones.
const BAR_H = "h-[42px]";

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
  // The command as it stood the last time the active preset was applied, saved
  // or updated. The green "update" cue compares against THIS rather than
  // cmd.isDirty: isDirty is the editor's own undo baseline, and picking a
  // template or moving a parameter re-baselines it — so it went quiet even
  // though the command no longer matched what the preset stores. Held resolved
  // (asset placeholders already swapped for on-disk paths), like the editor.
  const [appliedPresetCommand, setAppliedPresetCommand] = useState<string | null>(null);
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
      setAppliedPresetCommand(resolved.command);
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
    // Snapshot before the await: what gets stored is the command as it is now.
    const snapshot = cmd.command;
    try {
      const saved = await savePresetCtx(buildPayload(name));
      // The freshly-saved preset becomes the selection (so "Update" targets it).
      setSelectedPresetId(saved.id);
      setAppliedPresetCommand(snapshot);
    } catch (e) {
      setError(String(e));
    }
  }

  // Overwrite an existing preset (its name is kept) with the current settings,
  // then re-baseline the editor so it reads as "saved".
  async function handleUpdatePreset(preset: Preset) {
    setError(null);
    const snapshot = cmd.command;
    try {
      await updatePresetCtx(preset.id, buildPayload(preset.name));
      setAppliedPresetCommand(snapshot);
      cmd.forceApply(cmd.command);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleDeletePreset(id: string) {
    try {
      await removePresetCtx(id);
      if (selectedPresetId === id) {
        setSelectedPresetId(null);
        setAppliedPresetCommand(null);
      }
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
  // action in the command action bar so edits can be saved back in place.
  const activePreset = presets.find((p) => p.id === selectedPresetId) ?? null;
  // There is something to save exactly when the editor has drifted from what
  // the active preset holds — typed edits, a different template, or a changed
  // parameter all count, and undoing them by hand quietly puts the cue away.
  const presetDirty =
    activePreset !== null &&
    appliedPresetCommand !== null &&
    cmd.command !== appliedPresetCommand;

  return (
    <div className="flex flex-col gap-3">
      <FeatureButtons onSelect={handleFeatureSelect} activeId={featureId ?? undefined} />

      {/* Parameters sit ABOVE the command: they feed it (values apply live, with
          no Apply step), and keeping the variable-height block up here leaves the
          command + Run pair anchored at the bottom instead of shunting Run down
          by the panel's height on every template change. */}
      <PromptTemplatePanel
        template={prompts.pending}
        values={prompts.values}
        onValueChange={handleParamChange}
        inputFile={inputFile}
      />

      {/* Stays glued to the editor below it — it asks about that command. */}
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

      {error && <p className="text-sm text-red-400">{error}</p>}

      {/* The command's own action bar, pulled up against the block it acts on.
          Loading a preset replaces that command and saving captures it, so both
          belong here rather than up on the category row — and the update
          button's dirty cue now sits beside the editor's own Reset. */}
      <div className="-mt-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <PresetMenu
            presets={presets}
            activeId={selectedPresetId ?? undefined}
            onApply={handleApplyPreset}
            onRename={handleRenamePreset}
            onDelete={handleDeletePreset}
            onSave={handleSavePreset}
            canSave={cmd.command.trim() !== ""}
            align="start"
            className={cn(BAR_H, "px-4")}
          />
          {activePreset && (
            <button
              onClick={() => handleUpdatePreset(activePreset)}
              title={t("preset.updateNamed", { name: activePreset.name })}
              aria-label={t("preset.updateNamed", { name: activePreset.name })}
              className={cn(
                "inline-flex w-[42px] flex-shrink-0 items-center justify-center rounded-lg border border-border-soft transition-colors hover:bg-elevate-2",
                BAR_H,
                // Green exactly while the editor holds something the stored
                // preset does not — the cue that there is something to save.
                presetDirty
                  ? "text-accent hover:text-accent"
                  : "text-muted hover:text-fg",
              )}
            >
              <Save className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Sized to its label, holding the right edge of the bar. */}
        <button
          onClick={handleRun}
          disabled={!inputFile || !outputPath || running}
          className="flex flex-shrink-0 items-center pt-2 pb-1.5 px-5 rounded-[10px] text-base font-medium text-white bg-accent hover:bg-accent/90 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
        ><Zap className="mr-2 mb-1 scale-85" />
          {running ? "Starting…" : "Run"}
        </button>
      </div>
    </div>
  );
}

import {
  applyPreset,
  deletePreset,
  listPresets,
  renamePreset,
  savePreset,
  updatePreset,
} from "@/lib/tauri";
import type { NewPreset, Preset, ResolvedPreset } from "@/lib/types";

/**
 * The IPC seam for custom user presets: listing, saving (with asset bundling),
 * deleting, and resolving a preset for use (asset placeholders → on-disk paths).
 * Components go through this service so the Tauri calls live in one place.
 */
export const presetsService = {
  list: (): Promise<Preset[]> => listPresets(),
  save: (preset: NewPreset): Promise<Preset> => savePreset(preset),
  update: (id: string, preset: NewPreset): Promise<Preset> => updatePreset(id, preset),
  rename: (id: string, name: string): Promise<void> => renamePreset(id, name),
  remove: (id: string): Promise<void> => deletePreset(id),
  apply: (id: string): Promise<ResolvedPreset> => applyPreset(id),
};

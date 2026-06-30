import { invoke } from "@tauri-apps/api/core";
import type { NewPreset, Preset, ResolvedPreset } from "@/lib/types";

/**
 * The IPC seam for custom user presets: listing, saving (with asset bundling),
 * deleting, and resolving a preset for use (asset placeholders → on-disk paths).
 * Components go through this service so the Tauri calls live in one place.
 */
export const presetsService = {
  list: (): Promise<Preset[]> => invoke("list_presets"),
  save: (preset: NewPreset): Promise<Preset> => invoke("save_preset", { preset }),
  update: (id: string, preset: NewPreset): Promise<Preset> =>
    invoke("update_preset", { id, preset }),
  rename: (id: string, name: string): Promise<void> =>
    invoke("rename_preset", { id, name }),
  remove: (id: string): Promise<void> => invoke("delete_preset", { id }),
  apply: (id: string): Promise<ResolvedPreset> => invoke("apply_preset", { id }),
};

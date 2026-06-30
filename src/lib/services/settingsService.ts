import { invoke } from "@tauri-apps/api/core";
import type { Settings } from "@/lib/types";

/**
 * The persistence seam for app settings. Everything that needs to read or
 * write settings goes through the SettingsContext, which in turn goes through
 * this service — so the actual IPC calls live in exactly one place.
 */
export const settingsService = {
  load: (): Promise<Settings> => invoke("get_settings"),
  save: (settings: Settings): Promise<void> => invoke("set_settings", { settings }),
};

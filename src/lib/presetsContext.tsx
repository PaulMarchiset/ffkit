import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { presetsService } from "@/lib/services/presetsService";
import type { NewPreset, Preset, ResolvedPreset } from "@/lib/types";

interface PresetsContextValue {
  presets: Preset[];
  save: (preset: NewPreset) => Promise<Preset>;
  update: (id: string, preset: NewPreset) => Promise<Preset>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  apply: (id: string) => Promise<ResolvedPreset>;
}

const PresetsContext = createContext<PresetsContextValue | null>(null);

/**
 * Single source of truth for custom presets, shared by Advanced mode (save +
 * apply), the Settings manager (rename + delete), and the batch view (apply to
 * all). Loads once on mount and keeps the list in sync as presets mutate.
 */
export function PresetsProvider({ children }: { children: ReactNode }) {
  const [presets, setPresets] = useState<Preset[]>([]);

  useEffect(() => {
    presetsService
      .list()
      .then((list) => setPresets(list ?? []))
      .catch(() => {
        // Presets are optional; a read failure just means none are shown.
      });
  }, []);

  const save = useCallback(async (preset: NewPreset) => {
    const saved = await presetsService.save(preset);
    setPresets((prev) => [...prev, saved]);
    return saved;
  }, []);

  const update = useCallback(async (id: string, preset: NewPreset) => {
    const updated = await presetsService.update(id, preset);
    setPresets((prev) => prev.map((p) => (p.id === id ? updated : p)));
    return updated;
  }, []);

  const rename = useCallback(async (id: string, name: string) => {
    await presetsService.rename(id, name);
    setPresets((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));
  }, []);

  const remove = useCallback(async (id: string) => {
    await presetsService.remove(id);
    setPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  // Resolution is read-only (asset placeholders → on-disk paths), so it doesn't
  // touch local state.
  const apply = useCallback((id: string) => presetsService.apply(id), []);

  const value = useMemo<PresetsContextValue>(
    () => ({ presets, save, update, rename, remove, apply }),
    [presets, save, update, rename, remove, apply],
  );

  return <PresetsContext.Provider value={value}>{children}</PresetsContext.Provider>;
}

export function usePresets(): PresetsContextValue {
  const ctx = useContext(PresetsContext);
  if (!ctx) throw new Error("usePresets must be used within a PresetsProvider");
  return ctx;
}

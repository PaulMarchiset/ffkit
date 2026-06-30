import { useCallback, useRef, useState } from "react";
import { filesService } from "@/lib/services/filesService";
import type { QualityChoice } from "@/components/FileList";
import type { FileInfo, Quality } from "@/lib/types";

export interface FileSelection {
  /** Probed files in insertion order (deduped by path). */
  files: FileInfo[];
  /** path → per-file quality override; absent = follow the global quality. */
  overrides: Record<string, Quality>;
  /** Currently checked paths (for bulk remove / quality apply). */
  selected: Set<string>;
  /** True while a probe (add / replace) is in flight. */
  loading: boolean;
  /** Last probe error, or null. Cleared by the next add/replace and by reset. */
  error: string | null;
  /** Probe and append paths, deduping against what's already collected. */
  addPaths: (paths: string[]) => Promise<void>;
  /** Probe and replace the whole collection (also clears overrides/selection). */
  replaceWith: (paths: string[]) => Promise<void>;
  removeFile: (path: string) => void;
  removeSelected: () => void;
  toggleSelect: (path: string) => void;
  toggleSelectAll: () => void;
  /** Apply a quality choice to every selected file ("default" clears it). */
  applyQuality: (choice: QualityChoice) => void;
  /** Clear the collection (files, overrides, selection, error). */
  reset: () => void;
}

const dedupe = (list: FileInfo[]): FileInfo[] => {
  const seen = new Set<string>();
  return list.filter((f) => (seen.has(f.path) ? false : (seen.add(f.path), true)));
};

/**
 * Owns the file-collection axis of the converter: the probed files, per-file
 * quality overrides, the selection set, and the probe in-flight/error state.
 * Output paths, global quality, and conversion orchestration deliberately stay
 * with the consumer — this hook is only about *which* files are in play.
 *
 * All callbacks are stable (empty dep arrays). The handful that need the live
 * `files` / `selected` read them through refs assigned during render, so a
 * stable callback never sees a value a tick behind (the trap with
 * `useEffect([files])`). That stability lets the drop subscription bind once.
 */
export function useFileSelection(): FileSelection {
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Quality>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filesRef = useRef(files);
  filesRef.current = files;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const addPaths = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const probed = await Promise.all(paths.map((p) => filesService.probe(p)));
      setFiles((prev) => dedupe([...prev, ...probed]));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const replaceWith = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const probed = await Promise.all(paths.map((p) => filesService.probe(p)));
      setFiles(dedupe(probed));
      setOverrides({});
      setSelected(new Set());
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const removeFile = useCallback((path: string) => {
    setFiles((prev) => prev.filter((f) => f.path !== path));
    setOverrides((prev) => {
      if (prev[path] == null) return prev;
      const next = { ...prev };
      delete next[path];
      return next;
    });
    setSelected((prev) => {
      if (!prev.has(path)) return prev;
      const next = new Set(prev);
      next.delete(path);
      return next;
    });
  }, []);

  const removeSelected = useCallback(() => {
    const sel = selectedRef.current;
    if (sel.size === 0) return;
    setFiles((prev) => prev.filter((f) => !sel.has(f.path)));
    setOverrides((prev) => {
      const next = { ...prev };
      for (const path of sel) delete next[path];
      return next;
    });
    setSelected(new Set());
    setError(null);
  }, []);

  const toggleSelect = useCallback((path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    const all = filesRef.current;
    setSelected((prev) =>
      prev.size === all.length ? new Set() : new Set(all.map((f) => f.path)),
    );
  }, []);

  const applyQuality = useCallback((choice: QualityChoice) => {
    const sel = selectedRef.current;
    setOverrides((prev) => {
      const next = { ...prev };
      for (const path of sel) {
        if (choice === "default") delete next[path];
        else next[path] = choice;
      }
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    setFiles([]);
    setOverrides({});
    setSelected(new Set());
    setError(null);
    setLoading(false);
  }, []);

  return {
    files,
    overrides,
    selected,
    loading,
    error,
    addPaths,
    replaceWith,
    removeFile,
    removeSelected,
    toggleSelect,
    toggleSelectAll,
    applyQuality,
    reset,
  };
}

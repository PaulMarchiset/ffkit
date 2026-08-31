import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bookmark, Check, ChevronDown, Pencil, Plus, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { summarizePreset } from "@/lib/presetSummary";
import type { Preset } from "@/lib/types";

const NAME_MAX = 20;
const PANEL_WIDTH = 288;

interface Props {
  presets: Preset[];
  /** Active feature/preset id (the matching preset shows a check + names the trigger). */
  activeId?: string;
  onApply: (preset: Preset) => void;
  onRename: (id: string, name: string) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  onSave: (name: string) => void | Promise<void>;
  /** Disable "Save current settings" (e.g. no command yet). */
  canSave: boolean;
  /** Which trigger edge the panel lines up with. Defaults to the right edge. */
  align?: "start" | "end";
  /** Extra trigger classes — merged last, so a caller can override the height
   *  to line the button up with the row it sits in. */
  className?: string;
}

interface Coords {
  left: number;
  maxH: number;
  top?: number;
  bottom?: number;
}

/** Dropdown of saved presets in the command action bar: apply, inline rename,
 *  delete, update, and save-current. Rendered in a portal so it can't be clipped
 *  by the Advanced panel and stays scrollable when there are many presets. */
export function PresetMenu({
  presets,
  activeId,
  onApply,
  onRename,
  onDelete,
  onSave,
  canSave,
  align = "end",
  className,
}: Props) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState("");

  const activePreset = presets.find((p) => p.id === activeId) ?? null;
  const summaryLabels = {
    noAudio: t("preset.summary.noAudio"),
    noVideo: t("preset.summary.noVideo"),
    watermark: t("preset.summary.watermark"),
    trim: t("preset.summary.trim"),
    cut: t("preset.summary.cut"),
    metadata: t("preset.summary.metadata"),
  };

  function close() {
    setOpen(false);
    setRenamingId(null);
    setSaving(false);
  }

  function reposition() {
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const margin = 8;
    // Line the panel up with the trigger edge it hangs from, then keep it in
    // the viewport — a start-aligned trigger sitting near the right edge (or a
    // end-aligned one in a narrow window) would otherwise overflow.
    const anchored = align === "start" ? r.left : r.right - PANEL_WIDTH;
    const left = Math.min(
      Math.max(margin, anchored),
      Math.max(margin, window.innerWidth - PANEL_WIDTH - margin),
    );
    const below = window.innerHeight - r.bottom - margin;
    const above = r.top - margin;
    // Flip upward when there isn't much room below and there's more room above.
    if (below < 280 && above > below) {
      setCoords({ left, bottom: window.innerHeight - r.top + 4, maxH: above });
    } else {
      setCoords({ left, top: r.bottom + 4, maxH: below });
    }
  }

  useEffect(() => {
    if (!open) return;
    reposition();
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    function onMove() {
      reposition();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function commitRename(id: string) {
    const v = renameValue.trim();
    if (v) await onRename(id, v);
    setRenamingId(null);
  }

  async function commitSave() {
    const v = saveName.trim();
    if (!v) return;
    await onSave(v);
    setSaveName("");
    setSaving(false);
  }

  return (
    <div ref={rootRef} className="relative flex-shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex items-center gap-2 h-8 pl-3 pr-2.5 rounded-lg border border-border-soft text-sm font-medium transition-colors hover:bg-elevate-2 hover:text-fg",
          open || activePreset ? "bg-elevate-2 text-fg" : "text-muted",
          className,
        )}
      >
        <Bookmark className="w-3.5 h-3.5" />
        <span className="max-w-40 truncate">{activePreset?.name ?? t("preset.menu")}</span>
        <ChevronDown
          className={cn("w-4 h-4 text-muted transition-transform", open && "rotate-180")}
        />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              position: "fixed",
              left: coords.left,
              top: coords.top,
              bottom: coords.bottom,
              width: PANEL_WIDTH,
              maxHeight: coords.maxH,
            }}
            className="z-50 flex flex-col overflow-hidden rounded-xl bg-surface p-1.5 shadow-lg shadow-black/40"
          >
            {presets.length > 0 && (
              <>
                <ul className="min-h-0 flex-1 overflow-y-auto">
                  {presets.map((p) => {
                    const isActive = activeId === p.id;
                    const renaming = renamingId === p.id;
                    return (
                      <li
                        key={p.id}
                        className={cn(
                          "group/row flex items-center gap-2 rounded-lg px-3 py-2.5 transition-colors",
                          isActive ? "bg-elevate-3" : "hover:bg-elevate-1",
                        )}
                      >
                        {renaming ? (
                          <input
                            autoFocus
                            maxLength={NAME_MAX}
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitRename(p.id);
                              if (e.key === "Escape") setRenamingId(null);
                            }}
                            className="flex-1 min-w-0 px-2 py-1 rounded-md bg-bg border border-border-soft text-sm text-fg focus:outline-none focus:border-border-hover"
                          />
                        ) : (
                          <button
                            onClick={() => {
                              onApply(p);
                              close();
                            }}
                            className="flex-1 min-w-0 text-left"
                          >
                            <span className="block truncate text-base text-fg">{p.name}</span>
                            <span className="mt-1 block truncate text-sm text-muted">
                              {summarizePreset(p, summaryLabels)}
                            </span>
                          </button>
                        )}

                        {renaming ? (
                          <div className="flex-shrink-0 flex items-center gap-1">
                            <IconButton title={t("preset.save")} onClick={() => commitRename(p.id)}>
                              <Check className="w-3.5 h-3.5 text-accent" />
                            </IconButton>
                            <IconButton title={t("common.cancel")} onClick={() => setRenamingId(null)}>
                              <X className="w-3.5 h-3.5" />
                            </IconButton>
                          </div>
                        ) : (
                          <div className="flex-shrink-0 hidden group-hover/row:flex items-center gap-1">
                            <IconButton
                              title={t("preset.rename")}
                              onClick={() => {
                                setRenamingId(p.id);
                                setRenameValue(p.name);
                              }}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </IconButton>
                            <IconButton title={t("preset.delete")} danger onClick={() => onDelete(p.id)}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </IconButton>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="mx-2 my-1 flex-shrink-0 border-t border-border-subtle" />
              </>
            )}

            <div className="flex-shrink-0">
              {saving ? (
                <div className="flex items-center gap-2 px-2 py-1">
                  <input
                    autoFocus
                    maxLength={NAME_MAX}
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitSave();
                      if (e.key === "Escape") setSaving(false);
                    }}
                    placeholder={t("preset.namePlaceholder")}
                    className="flex-1 min-w-0 px-2 py-1.5 rounded-md bg-bg border border-border-soft text-sm text-fg placeholder:text-subtle focus:outline-none focus:border-border-hover"
                  />
                  <IconButton title={t("preset.save")} onClick={commitSave} disabled={!saveName.trim()}>
                    <Check className="w-4 h-4 text-accent" />
                  </IconButton>
                </div>
              ) : (
                <button
                  onClick={() => setSaving(true)}
                  disabled={!canSave}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm text-accent hover:bg-elevate-1 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  {t("preset.saveCurrent")}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

interface IconButtonProps {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}

function IconButton({ title, onClick, disabled, danger, children }: IconButtonProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={cn(
        "p-1 rounded text-muted transition-colors hover:bg-elevate-3 disabled:opacity-40 disabled:cursor-not-allowed",
        danger ? "hover:text-red-400" : "hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

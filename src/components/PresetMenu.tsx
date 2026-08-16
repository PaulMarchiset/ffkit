import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bookmark, Check, ChevronDown, ChevronUp, Pencil, Plus, Trash2, X } from "lucide-react";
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
}

interface Coords {
  left: number;
  maxH: number;
  top?: number;
  bottom?: number;
}

/** Dropdown of saved presets next to the category tabs: apply, inline rename,
 *  delete, update, and save-current. Rendered in a portal so it can't be clipped
 *  by the Advanced panel and stays scrollable when there are many presets. */
export function PresetMenu({ presets, activeId, onApply, onRename, onDelete, onSave, canSave }: Props) {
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
    const left = Math.max(margin, r.right - PANEL_WIDTH);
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
          "inline-flex items-center gap-2 h-8 px-3.5 rounded-[9px] text-sm font-medium border transition-colors",
          open || activePreset
            ? "bg-surface-2 text-fg border-transparent"
            : "text-muted border-border-soft hover:text-fg hover:border-border-hover",
        )}
      >
        <Bookmark className="w-3.5 h-3.5 text-accent" />
        <span className="max-w-40 truncate">{activePreset?.name ?? t("preset.menu")}</span>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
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
            className="z-50 flex flex-col rounded-xl border border-border-soft bg-surface shadow-xl overflow-hidden"
          >
            {presets.length > 0 && (
              <>
                <div className="flex-shrink-0 px-3 pt-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted">
                  {t("preset.yourPresets")}
                </div>
                <ul className="min-h-0 flex-1 overflow-y-auto pt-1">
                  {presets.map((p) => {
                    const isActive = activeId === p.id;
                    const renaming = renamingId === p.id;
                    return (
                      <li
                        key={p.id}
                        className="group/row flex items-center gap-2 px-2.5 py-1.5 hover:bg-white/5"
                      >
                        <div className="w-4 flex-shrink-0">
                          {isActive && <Check className="w-4 h-4 text-accent" />}
                        </div>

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
                            <span className="block truncate text-sm text-fg">{p.name}</span>
                            <span className="block truncate text-xs text-muted">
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
                <div className="flex-shrink-0 border-t border-border-soft" />
              </>
            )}

            <div className="flex-shrink-0 p-1">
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
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-accent hover:bg-surface-2 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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
        "p-1 rounded text-muted transition-colors hover:bg-bg disabled:opacity-40 disabled:cursor-not-allowed",
        danger ? "hover:text-red-400" : "hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { PILL_BASE } from "./pill";

export interface SelectOption {
  value: string;
  label: string;
  /** Green capsule after the label — guidance, e.g. "Recommended". */
  badge?: string;
  /** Neutral capsule after the label — a technical tag rendered uppercase,
   *  e.g. the ffmpeg encoder name this option resolves to. */
  tag?: string;
  /** One-line explanation under the label. Options that have one switch the
   *  menu to the roomier two-line layout (see the row below). */
  description?: string;
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  options: SelectOption[];
}

export function Select({ value, onChange, options }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);
  // Any option with a description switches the whole menu to the two-line
  // layout, so rows stay a consistent height even when only some have one.
  const roomy = options.some((o) => o.description);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-between gap-2 min-w-36 pl-3 pr-2.5 py-2 text-sm rounded-lg border border-border-soft text-fg hover:bg-elevate-2 focus:border-accent/50 outline-none transition-colors cursor-pointer"
      >
        {/* Label + capsule share a baseline-aligned box (same reason as the
            menu rows below); the chevron stays centered on the button. */}
        <span className="flex items-baseline gap-2 min-w-0">
          <span className="truncate">{selected?.label ?? ""}</span>
          {/* Closed, the tag wins over the badge: "which encoder does this
              actually use" is the fact worth showing at a glance, while
              "Recommended" only helps while choosing (i.e. menu open). */}
          {selected?.tag ? (
            <Tag>{selected.tag}</Tag>
          ) : (
            selected?.badge && <Badge>{selected.badge}</Badge>
          )}
        </span>
        <ChevronDown
          className={cn(
            "w-4 h-4 text-muted transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={cn(
            "absolute right-0 z-30 mt-1 min-w-full rounded-xl bg-surface shadow-lg shadow-black/40",
            // Roomy menus share a floor width so the settings dropdowns read as
            // one family instead of hugging their longest option.
            roomy ? "min-w-92 p-1.5" : "p-1",
          )}
        >
          {options.map((o) => {
            const isSelected = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full flex-col items-start rounded-lg px-3 text-left whitespace-nowrap transition-colors",
                  roomy ? "gap-1 py-2.5" : "py-1.5",
                  // Selection is carried by the filled card alone — no check,
                  // no border.
                  isSelected
                    ? "bg-elevate-3 text-fg"
                    : "text-subtle hover:bg-elevate-1 hover:text-fg",
                )}
              >
                {/* items-baseline, not items-center: the capsules carry more
                    padding above their text than below (see PILL_BASE), so
                    centering the *boxes* leaves their text sitting lower than
                    the label. Baseline alignment lines the text up and lets
                    the capsule keep its asymmetric padding. */}
                <span className="flex items-baseline gap-2">
                  <span className={roomy ? "text-base" : "text-sm"}>{o.label}</span>
                  {o.badge && <Badge>{o.badge}</Badge>}
                  {o.tag && <Tag>{o.tag}</Tag>}
                </span>
                {o.description && (
                  <span className="text-sm text-muted">{o.description}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className={cn(PILL_BASE, "text-badge-fg bg-badge-bg")}>{children}</span>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className={cn(PILL_BASE, "uppercase tracking-[0.06em] text-muted bg-elevate-3")}>
      {children}
    </span>
  );
}

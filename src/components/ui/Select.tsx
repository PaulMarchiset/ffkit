import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SelectOption {
  value: string;
  label: string;
  /** Short accent-colored chip after the label (e.g. "recommended"). */
  badge?: string;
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
        className="flex items-center gap-2 pl-3 pr-2.5 py-2 text-sm rounded-lg border border-border-soft text-fg hover:bg-elevate-2 focus:border-accent/50 outline-none transition-colors cursor-pointer"
      >
        <span className="truncate">{selected?.label ?? ""}</span>
        {selected?.badge && <OptionBadge>{selected.badge}</OptionBadge>}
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
          className="absolute right-0 z-30 mt-1 min-w-full p-1 rounded-lg border border-border-soft bg-surface shadow-lg shadow-black/40"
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
                  "flex w-full items-center gap-2 pl-3 pr-8 py-1.5 rounded-md text-sm whitespace-nowrap transition-colors",
                  isSelected
                    ? "bg-elevate-4 text-fg"
                    : "text-subtle hover:bg-elevate-2 hover:text-fg",
                )}
              >
                {/* Leading check with a reserved slot (invisible when unselected)
                    so every option's label starts at the same x position. */}
                <Check
                  className={cn(
                    "w-3.5 h-3.5 flex-shrink-0 text-accent",
                    !isSelected && "invisible",
                  )}
                />
                {o.label}
                {o.badge && <OptionBadge>{o.badge}</OptionBadge>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function OptionBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex-shrink-0 flex items-center h-5 px-2 rounded-md text-xs leading-none text-accent bg-accent/10">
      {children}
    </span>
  );
}

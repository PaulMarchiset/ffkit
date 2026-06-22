import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { FEATURE_TEMPLATES, CATEGORIES, type Category, type FeatureTemplate } from "@/lib/ffmpeg-args";

interface Props {
  onSelect: (template: FeatureTemplate) => void;
  activeId?: string;
  /** Rendered opposite the category tabs (e.g. the saved-presets menu). */
  rightSlot?: ReactNode;
  /** Rendered opposite the template pills (e.g. the "Update preset" action). */
  templateRightSlot?: ReactNode;
}

export function FeatureButtons({ onSelect, activeId, rightSlot, templateRightSlot }: Props) {
  const { t } = useTranslation();
  const [activeCategory, setActiveCategory] = useState<Category>(CATEGORIES[0]);
  const filtered = FEATURE_TEMPLATES.filter((t) => t.category === activeCategory);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex gap-1.5 flex-wrap">
          {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={cn(
              "inline-flex items-center justify-center h-8 px-3.5 rounded-[9px] text-sm font-medium transition-colors",
              activeCategory === cat
                ? "bg-surface-2 text-fg"
                : "text-muted ring-1 ring-inset ring-border-soft hover:text-fg hover:ring-border-hover",
            )}
          >
            {t(`category.${cat}`)}
          </button>
        ))}
        </div>
        {rightSlot}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex gap-1 p-1 rounded-[10px] bg-surface-2 border border-border-soft light:border-transparent">
          {filtered.map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => onSelect(tpl)}
              className={cn(
                "inline-flex items-center justify-center h-7 px-3 rounded-[7px] text-sm transition-colors",
                activeId === tpl.id
                  ? "bg-elevate-4 text-fg"
                  : "text-muted hover:text-fg",
              )}
            >
              {t(`feature.${tpl.id}`)}
            </button>
          ))}
        </div>
        {templateRightSlot}
      </div>
    </div>
  );
}

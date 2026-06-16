import { ImageIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { pickImageFile } from "@/lib/dialogs";
import { basename } from "@/lib/path";

interface Props {
  /** Current overlay image path (empty until chosen). */
  watermark: string;
  /** Current overlay x:y expression. */
  position: string;
  /** Current size as a fraction of the video width (e.g. "0.12"). */
  size: string;
  onChange: (key: string, value: string) => void;
}

// Overlay placement → ffmpeg overlay x:y expression (W/H = main, w/h = overlay).
const POSITIONS = [
  { id: "top-left", expr: "10:10" },
  { id: "top-right", expr: "W-w-10:10" },
  { id: "center", expr: "(W-w)/2:(H-h)/2" },
  { id: "bottom-left", expr: "10:H-h-10" },
  { id: "bottom-right", expr: "W-w-10:H-h-10" },
] as const;

// Watermark width as a fraction of the video width — keeps it sensibly small
// whatever the source resolution.
const SIZES = [
  { id: "small", value: "0.08" },
  { id: "medium", value: "0.12" },
  { id: "large", value: "0.18" },
] as const;

export function WatermarkSelector({ watermark, position, size, onChange }: Props) {
  const { t } = useTranslation();

  async function choose() {
    const path = await pickImageFile();
    if (path) onChange("watermark", path);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">{t("watermark.image")}</span>
        <button
          onClick={choose}
          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border text-sm text-fg hover:border-border-hover hover:bg-surface-2 transition-colors"
        >
          <ImageIcon className="w-4 h-4 flex-shrink-0 text-muted" />
          <span className="truncate">
            {watermark ? basename(watermark) : t("watermark.choose")}
          </span>
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">{t("watermark.position")}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {POSITIONS.map((p) => (
            <button
              key={p.id}
              onClick={() => onChange("position", p.expr)}
              className={cn(
                "px-3 py-2 rounded-lg border text-sm transition-colors",
                position === p.expr
                  ? "border-transparent bg-surface-2 text-fg"
                  : "border-border text-subtle hover:text-fg hover:border-border-hover",
              )}
            >
              {t(`watermark.pos.${p.id}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">{t("watermark.size")}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {SIZES.map((s) => (
            <button
              key={s.id}
              onClick={() => onChange("size", s.value)}
              className={cn(
                "px-3 py-2 rounded-lg border text-sm transition-colors",
                size === s.value
                  ? "border-transparent bg-surface-2 text-fg"
                  : "border-border text-subtle hover:text-fg hover:border-border-hover",
              )}
            >
              {t(`watermark.sizes.${s.id}`)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

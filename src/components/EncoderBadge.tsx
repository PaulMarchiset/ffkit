import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { PILL_BASE } from "./ui/pill";
import { formatEncoderName } from "@/lib/encoderName";
import type { EncoderList } from "@/lib/types";

interface Props {
  loading: boolean;
  encoders: EncoderList | null;
}

export function EncoderBadge({ loading, encoders }: Props) {
  if (loading) {
    return <Loader2 className="w-3.5 h-3.5 animate-spin text-muted" />;
  }
  if (!encoders?.bestH264) return null;

  const best = encoders.available.find((e) => e.name === encoders.bestH264);
  const probed = best?.probed ?? true;
  const label = formatEncoderName(encoders.bestH264);
  // Decoding is also GPU-accelerated for this encoder (confirmed by a real
  // probe, not just theoretical support — see HwEncoder.decodeHwaccel).
  const fullPipeline = best?.decodeHwaccel ? " · full GPU pipeline (decode+encode)" : "";
  const tooltip = probed
    ? `${label} (probed OK)${fullPipeline}`
    : `${label} — kept based on detected hardware; probe failed: ${best?.warning ?? "unknown reason"}`;

  return (
    <span
      title={tooltip}
      className={cn(
        PILL_BASE,
        // 2px lift: PILL_BASE pads the capsule more at the top, so its text
        // needs raising to sit level with the wordmark. A margin would be inert
        // here — a baseline-aligned inline box ignores it — hence the offset.
        "relative -top-0.5 cursor-help",
        probed ? "text-badge-fg bg-badge-bg" : "text-amber-300 bg-amber-300/10",
      )}
    >
      {label}
      {!probed && " *"}
    </span>
  );
}

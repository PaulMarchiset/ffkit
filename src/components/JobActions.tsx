import { ArrowLeft, Layers, RotateCw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { JobViewStatus } from "@/lib/types";

interface Props {
  status: JobViewStatus;
  cancelling: boolean;
  onCancel: () => void;
  onBack: () => void;
  onConvertAnother: () => void;
  /** Return to the converter *keeping* the selected clips — offered on
   *  failed/cancelled runs so the user can fix and retry without re-picking. */
  onKeepBack?: () => void;
}

const BTN =
  "flex items-center gap-2.5 px-5 py-3 rounded-xl border border-border-soft text-sm text-muted hover:text-fg hover:bg-elevate-2 hover:border-border-strong transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

export function JobActions({
  status,
  cancelling,
  onCancel,
  onBack,
  onConvertAnother,
  onKeepBack,
}: Props) {
  const { t } = useTranslation();
  if (status === "running") {
    return (
      <div className="flex gap-3">
        {/* "Run in background" leaves the job running and returns to the
            converter; the dock keeps tracking it. */}
        <button onClick={onBack} className={BTN}>
          <Layers className="w-4 h-4" />
          {t("job.runInBackground")}
        </button>
        <button onClick={onCancel} disabled={cancelling} className={BTN}>
          <X className="w-4 h-4" />
          {t("common.cancel")}
        </button>
      </div>
    );
  }

  // Failed/cancelled: lead with "Back", which returns to the converter with the
  // clips still selected (unlike "Convert another", which clears them for a
  // fresh start). "Convert another" stays available as the secondary action.
  const canRetry = (status === "failed" || status === "cancelled") && onKeepBack;
  return (
    <div className="flex gap-3">
      {canRetry && (
        <button onClick={onKeepBack} className={BTN}>
          <ArrowLeft className="w-4 h-4" />
          {t("common.back")}
        </button>
      )}
      <button onClick={onConvertAnother} className={BTN}>
        <RotateCw className="w-4 h-4" />
        {t("job.convertAnother")}
      </button>
    </div>
  );
}

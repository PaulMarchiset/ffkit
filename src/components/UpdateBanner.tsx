import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUpdater } from "@/lib/updaterContext";
import { UpdateBrushArt } from "./icons/UpdateBrushArt";

/**
 * Slim, dismissible toast surfacing a pending update. Appears automatically
 * after the startup check finds one (see {@link UpdaterProvider}); install is a
 * single click. Install runs in `quiet` mode (no native installer window), so
 * this progress bar is the whole experience before the app relaunches.
 */
export function UpdateBanner() {
  const { t } = useTranslation();
  const { state, dismissed, install, dismiss } = useUpdater();

  const installing = state.kind === "installing";
  const visible =
    !dismissed && (state.kind === "available" || installing || state.kind === "error");
  if (!visible) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50 w-[320px] rounded-2xl bg-surface-2 p-4 shadow-xl shadow-black/40">
      {!installing && (
        // z-10 keeps the close button above the illustration it overlaps.
        <button
          onClick={dismiss}
          aria-label={t("update.later")}
          className="absolute right-3 top-4 z-10 rounded p-1 text-muted transition-colors hover:text-fg"
        >
          <X className="h-5 w-5" />
        </button>
      )}

      {state.kind === "available" && (
        // Overlapping layout: the illustration is pushed down (mt-3) so the close
        // button laps over its top edge, and the text block is pulled up (-mt-16)
        // into the illustration's empty lower area — the brush handle spills over
        // the lower-right while the title/subtitle fill the lower-left.
        <div className="flex flex-col">
          <UpdateBrushArt className=" h-auto w-full" />
          <div className="-mt-6 flex flex-col gap-4">
            <div>
              <p className="text-lg leading-tight text-fg">{t("update.title")}</p>
              <p className="mt-1 text-sm text-muted">
                {t("update.subtitle", { version: state.version })}
              </p>
            </div>
            <button
              onClick={install}
              className="w-full rounded-lg bg-accent py-2 text-sm text-white transition-colors hover:bg-accent/90"
            >
              {t("update.install")}
            </button>
          </div>
        </div>
      )}

      {installing && (
        <div className="pt-1">
          <p className="text-sm text-fg">
            {t("settings.updates.installing", {
              percent: Math.round(state.progress * 100),
            })}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-150"
              style={{ width: `${Math.round(state.progress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {state.kind === "error" && (
        <p className="pr-6 pt-1 text-sm text-red-500">{state.message}</p>
      )}
    </div>
  );
}

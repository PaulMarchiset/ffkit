/**
 * Shared geometry for the small capsules ("Recommended", "H.264_NVENC",
 * "Active", the header encoder chip).
 *
 * The padding is deliberately asymmetric: the text sits on a `leading-none`
 * line box, where the baseline leaves ~2x more slack under the glyphs than
 * above them. Even padding therefore reads bottom-heavy, so the extra top
 * padding is what makes the capsule look optically centered. Height stays
 * fixed at 22px (7 + 12px text + 3) — do not add an `h-*` class, it would
 * re-center the text and undo this.
 */
export const PILL_BASE =
  "flex-shrink-0 inline-flex items-center px-2 pt-[7px] pb-[3px] rounded-md text-xs leading-none";

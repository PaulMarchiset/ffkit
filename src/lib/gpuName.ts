import type { GpuInfo } from "./types";

/** Display spelling per vendor slug (the backend emits lowercase slugs — see
 *  `classify_gpu` in src-tauri/src/ffmpeg/gpu.rs). An adapter the backend
 *  couldn't classify falls through to no prefix at all: "UNKNOWN GeForce …"
 *  helps nobody. */
const VENDOR_LABELS: Record<string, string> = {
  nvidia: "NVIDIA",
  intel: "Intel",
  amd: "AMD",
  apple: "Apple",
};

/**
 * Human-readable GPU name: the OS-reported string minus trademark marks and
 * the redundant trailing "GPU", prefixed with the vendor only when the name
 * doesn't already carry it.
 *
 * Both shapes occur: Windows/WMI reports "NVIDIA GeForce RTX 5070 Laptop GPU"
 * with the brand baked in, while lspci hands back a bare "GeForce RTX 3060".
 * Prefixing unconditionally is what produced "NVIDIA NVIDIA GeForce …".
 */
export function formatGpuName(gpu: GpuInfo): string {
  const name = gpu.name
    .replace(/\((?:r|tm|c)\)/gi, " ")
    .replace(/[®™]/g, " ")
    .replace(/\s+GPU\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const vendor = VENDOR_LABELS[gpu.vendor.toLowerCase()];
  if (!vendor) return name;
  // Token match, not substring: "AMD" must not be considered present in a
  // hypothetical "…AMDGPU…", and the whitespace collapse above guarantees
  // single-space separation.
  const carriesVendor = name.toLowerCase().split(" ").includes(vendor.toLowerCase());
  return carriesVendor ? name : `${vendor} ${name}`;
}

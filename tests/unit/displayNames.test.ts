import { describe, it, expect } from "vitest";
import { formatGpuName } from "@/lib/gpuName";
import { formatEncoderName } from "@/lib/encoderName";
import type { GpuInfo } from "@/lib/types";

function gpu(vendor: string, name: string): GpuInfo {
  return {
    vendor,
    name,
    isIntegrated: false,
    isDiscrete: true,
    isActiveHint: false,
    score: 0,
  };
}

describe("formatGpuName", () => {
  it("does not repeat a brand the OS name already carries", () => {
    expect(formatGpuName(gpu("nvidia", "NVIDIA GeForce RTX 5070 Laptop GPU"))).toBe(
      "NVIDIA GeForce RTX 5070 Laptop",
    );
  });

  it("adds the brand when the name lacks it (lspci shape)", () => {
    expect(formatGpuName(gpu("nvidia", "GeForce RTX 3060"))).toBe("NVIDIA GeForce RTX 3060");
  });

  it("uses each vendor's own spelling, not uppercase", () => {
    expect(formatGpuName(gpu("intel", "Intel(R) UHD Graphics 770"))).toBe(
      "Intel UHD Graphics 770",
    );
    expect(formatGpuName(gpu("amd", "Radeon RX 7600"))).toBe("AMD Radeon RX 7600");
  });

  it("prefixes nothing for an unclassified adapter", () => {
    expect(formatGpuName(gpu("unknown", "Moore Threads MTT S80"))).toBe("Moore Threads MTT S80");
  });
});

describe("formatEncoderName", () => {
  it("spells the codec family the way the specs do", () => {
    expect(formatEncoderName("h264_nvenc")).toBe("H.264_NVENC");
    expect(formatEncoderName("hevc_qsv")).toBe("H.265_QSV");
  });

  it("leaves software encoder names alone beyond casing", () => {
    expect(formatEncoderName("libx264")).toBe("LIBX264");
  });
});

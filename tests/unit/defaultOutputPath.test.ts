import { describe, it, expect } from "vitest";
import { defaultOutputPath } from "@/lib/path";

const IN = "C:\\videos\\clip.mp4";

describe("defaultOutputPath", () => {
  it("puts the quality in the name with the new default pattern", () => {
    expect(defaultOutputPath(IN, "{name}_{quality}_ffkit", undefined, "medium")).toBe(
      "C:\\videos\\clip_medium_ffkit.mp4",
    );
    expect(defaultOutputPath(IN, "{name}_{quality}_ffkit", undefined, "low")).toBe(
      "C:\\videos\\clip_low_ffkit.mp4",
    );
  });

  it("drops {quality} and its separator when no quality is given (preset runs)", () => {
    expect(defaultOutputPath(IN, "{name}_{quality}_ffkit", undefined, undefined)).toBe(
      "C:\\videos\\clip_ffkit.mp4",
    );
  });

  it("preserves real double underscores inside the source name", () => {
    expect(
      defaultOutputPath("C:\\v\\my__clip.mp4", "{name}_{quality}_ffkit", undefined, "low"),
    ).toBe("C:\\v\\my__clip_low_ffkit.mp4");
  });

  it("honors a custom output folder", () => {
    expect(defaultOutputPath(IN, "{name}_ffkit", "D:\\out", "medium")).toBe(
      "D:\\out\\clip_ffkit.mp4",
    );
  });

  it("still supports the old quality-less pattern unchanged", () => {
    expect(defaultOutputPath(IN, "{name}_ffkit", undefined, "medium")).toBe(
      "C:\\videos\\clip_ffkit.mp4",
    );
  });
});

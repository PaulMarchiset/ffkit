import { describe, it, expect } from "vitest";
import { inferContainerExt, FEATURE_TEMPLATES } from "@/lib/ffmpeg-args";

describe("inferContainerExt", () => {
  it("infers mp4 from an H.264 command (the transpose 'Invalid argument' case)", () => {
    expect(
      inferContainerExt(
        'ffmpeg -i {input} -vf "transpose=2" -c:v libx264 -crf 23 -c:a aac {output}',
      ),
    ).toBe("mp4");
  });

  it("infers webm from VP9", () => {
    expect(
      inferContainerExt("ffmpeg -i {input} -c:v libvpx-vp9 -c:a libopus {output}"),
    ).toBe("webm");
  });

  it("infers gif", () => {
    expect(inferContainerExt("ffmpeg -i {input} -vf fps=10 -c:v gif {output}")).toBe("gif");
  });

  it("infers mp3 from an audio-only extract", () => {
    expect(
      inferContainerExt("ffmpeg -i {input} -vn -c:a libmp3lame -b:a 192k {output}"),
    ).toBe("mp3");
  });

  it("infers wav from PCM audio", () => {
    expect(inferContainerExt("ffmpeg -i {input} -vn -c:a pcm_s16le {output}")).toBe("wav");
  });

  it("prefers an explicit -f muxer over the codec guess", () => {
    expect(
      inferContainerExt("ffmpeg -i {input} -f matroska -c:v libx264 {output}"),
    ).toBe("mkv");
  });

  it("prefers the video container when both streams are encoded", () => {
    expect(
      inferContainerExt("ffmpeg -i {input} -c:v libx264 -c:a libmp3lame {output}"),
    ).toBe("mp4");
  });

  it("returns null when the container is ambiguous (streams copied)", () => {
    expect(inferContainerExt("ffmpeg -i {input} -c copy {output}")).toBeNull();
    expect(inferContainerExt("ffmpeg -i {input} -an -c:v copy {output}")).toBeNull();
    expect(inferContainerExt("ffmpeg -i {input} -vn -c:a copy {output}")).toBeNull();
    expect(inferContainerExt("ffmpeg -i {input} -map_metadata -1 -c copy {output}")).toBeNull();
  });

  // The guard that lets Advanced mode trust inference for edited commands: for
  // every built-in template, inference is either "unknown" (null → caller keeps
  // the template's ext) or a container that can actually hold its streams. It
  // must never confidently return an ext that would make ffmpeg reject the mux.
  it("never mis-infers a built-in template's container", () => {
    for (const t of FEATURE_TEMPLATES) {
      const inferred = inferContainerExt(t.command);
      if (inferred === null) continue;
      // mp4 and mov are interchangeable for H.264/AAC — accept either pairing.
      const interchangeable = (a: string, b: string) =>
        [a, b].every((e) => e === "mp4" || e === "mov");
      const ok = inferred === t.ext || interchangeable(inferred, t.ext);
      expect(ok, `template ${t.id}: inferred "${inferred}" vs declared "${t.ext}"`).toBe(true);
    }
  });
});

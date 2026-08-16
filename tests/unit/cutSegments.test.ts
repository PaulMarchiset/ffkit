import { describe, it, expect } from "vitest";
import {
  buildCutCommand,
  buildCutFilter,
  keptDurationSecs,
  keptSegments,
  normalizeCuts,
  parseCutRanges,
  serializeCutRanges,
} from "@/lib/cutSegments";
import { FEATURE_TEMPLATES, resolveTemplateCommand } from "@/lib/ffmpeg-args";

describe("parseCutRanges / serializeCutRanges", () => {
  it("round-trips a serialized list", () => {
    const parsed = parseCutRanges("00:00:10-00:00:20,00:01:00-00:02:30");
    expect(parsed).toEqual([
      { start: 10, end: 20 },
      { start: 60, end: 150 },
    ]);
    expect(serializeCutRanges(parsed)).toBe("00:00:10-00:00:20,00:01:00-00:02:30");
  });

  it("skips malformed or inverted entries instead of failing the list", () => {
    expect(
      parseCutRanges("garbage,00:00:20-00:00:10,00:00:05-00:00:08,-,"),
    ).toEqual([{ start: 5, end: 8 }]);
  });

  it("accepts short timecode forms (MM:SS, bare seconds)", () => {
    expect(parseCutRanges("1:30-95")).toEqual([{ start: 90, end: 95 }]);
  });
});

describe("normalizeCuts", () => {
  it("sorts, merges overlapping/touching ranges, and clamps to the media", () => {
    expect(
      normalizeCuts(
        [
          { start: 50, end: 70 },
          { start: 10, end: 30 },
          { start: 25, end: 40 },
          { start: -5, end: 5 },
          { start: 90, end: 500 },
        ],
        100,
      ),
    ).toEqual([
      { start: 0, end: 5 },
      { start: 10, end: 40 },
      { start: 50, end: 70 },
      { start: 90, end: 100 },
    ]);
  });
});

describe("keptSegments", () => {
  it("complements the cuts, bounded by the duration", () => {
    expect(keptSegments([{ start: 10, end: 20 }], 60)).toEqual([
      { start: 0, end: 10 },
      { start: 20, end: 60 },
    ]);
  });

  it("leaves the tail open-ended when the duration is unknown", () => {
    expect(keptSegments([{ start: 10, end: 20 }])).toEqual([
      { start: 0, end: 10 },
      { start: 20, end: Infinity },
    ]);
  });

  it("omits empty leading/trailing keeps (cut starts at 0 or reaches the end)", () => {
    expect(
      keptSegments(
        [
          { start: 0, end: 10 },
          { start: 50, end: 60 },
        ],
        60,
      ),
    ).toEqual([{ start: 10, end: 50 }]);
  });

  it("is empty when the cuts cover the whole file", () => {
    expect(keptSegments([{ start: 0, end: 60 }], 60)).toEqual([]);
  });
});

describe("keptDurationSecs", () => {
  it("sums the kept segments", () => {
    expect(
      keptDurationSecs(
        [
          { start: 10, end: 20 },
          { start: 40, end: 45 },
        ],
        60,
      ),
    ).toBe(45);
  });
});

describe("buildCutFilter / buildCutCommand", () => {
  it("builds one trim/atrim chain per kept segment plus the concat", () => {
    expect(
      buildCutFilter(
        [
          { start: 0, end: 10 },
          { start: 20, end: 60 },
        ],
        true,
      ),
    ).toBe(
      "[0:v]trim=start=0:end=10,setpts=PTS-STARTPTS[v0];" +
        "[0:a]atrim=start=0:end=10,asetpts=PTS-STARTPTS[a0];" +
        "[0:v]trim=start=20:end=60,setpts=PTS-STARTPTS[v1];" +
        "[0:a]atrim=start=20:end=60,asetpts=PTS-STARTPTS[a1];" +
        "[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]",
    );
  });

  it("omits audio chains and the [a] output for silent inputs", () => {
    expect(buildCutFilter([{ start: 0, end: 10 }], false)).toBe(
      "[0:v]trim=start=0:end=10,setpts=PTS-STARTPTS[v0];[v0]concat=n=1:v=1:a=0[v]",
    );
  });

  it("uses an open-ended trim for the unknown-duration tail", () => {
    const filter = buildCutFilter([{ start: 20, end: Infinity }], false);
    expect(filter).toContain("trim=start=20,");
    expect(filter).not.toContain("Infinity");
  });

  it("assembles a full command with maps and codecs", () => {
    const command = buildCutCommand([{ start: 10, end: 20 }], {
      duration: 60,
      hasAudio: true,
    });
    expect(command).toBe(
      'ffmpeg -i {input} -filter_complex "' +
        "[0:v]trim=start=0:end=10,setpts=PTS-STARTPTS[v0];" +
        "[0:a]atrim=start=0:end=10,asetpts=PTS-STARTPTS[a0];" +
        "[0:v]trim=start=20:end=60,setpts=PTS-STARTPTS[v1];" +
        "[0:a]atrim=start=20:end=60,asetpts=PTS-STARTPTS[a1];" +
        '[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]" ' +
        '-map "[v]" -map "[a]" -c:v libx264 -crf 23 -preset medium -c:a aac -b:a 128k {output}',
    );
  });

  it("falls back to keeping everything when the cuts cover the whole file", () => {
    const command = buildCutCommand([{ start: 0, end: 60 }], {
      duration: 60,
      hasAudio: false,
    });
    expect(command).toContain("trim=start=0,");
    expect(command).toContain("concat=n=1");
  });
});

describe("cut template wiring", () => {
  const cut = FEATURE_TEMPLATES.find((t) => t.id === "cut")!;

  it("exists in the Edit category with the cutSegments UI", () => {
    expect(cut).toBeDefined();
    expect(cut.category).toBe("Edit");
    expect(cut.promptUi).toBe("cutSegments");
  });

  it("its static command matches what build produces for the seed values", () => {
    // `command` is the representative default; it must not drift from `build`.
    expect(
      resolveTemplateCommand(
        cut,
        { segments: cut.prompts![0].placeholder },
        { hasAudio: true },
      ),
    ).toBe(cut.command);
  });

  it("reports the kept duration as the output duration", () => {
    expect(
      cut.outputDurationSecs!({ segments: "00:00:10-00:00:20" }, {
        duration: 60,
        hasAudio: true,
      }),
    ).toBe(50);
    expect(
      cut.outputDurationSecs!({ segments: "00:00:10-00:00:20" }, { hasAudio: true }),
    ).toBeUndefined();
  });

  it("trim reports end minus start as the output duration", () => {
    const trim = FEATURE_TEMPLATES.find((t) => t.id === "trim")!;
    expect(
      trim.outputDurationSecs!(
        { start: "00:00:10", end: "00:01:00" },
        { hasAudio: true },
      ),
    ).toBe(50);
  });
});

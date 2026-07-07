import { describe, it, expect } from "vitest";
import { outputPathIssue } from "@/lib/path";

describe("outputPathIssue", () => {
  it("passes a normal Windows output path", () => {
    expect(outputPathIssue("C:\\Users\\me\\Downloads\\clip_ffkit.mp4")).toBeNull();
  });

  it("passes names with spaces, accents, brackets and apostrophes", () => {
    expect(outputPathIssue("C:\\d\\my clip_ffkit.mp4")).toBeNull();
    expect(outputPathIssue("C:\\d\\vidéo_été_ffkit.mp4")).toBeNull();
    expect(outputPathIssue("C:\\d\\clip[1]_ffkit.mp4")).toBeNull();
    expect(outputPathIssue("C:\\d\\it's a clip_ffkit.mp4")).toBeNull();
  });

  it("does not mistake the drive-letter colon for an illegal char", () => {
    expect(outputPathIssue("C:\\clip_ffkit.mp4")).toBeNull();
  });

  it("flags a missing extension", () => {
    expect(outputPathIssue("C:\\d\\clip_ffkit")?.key).toBe("noExtension");
  });

  it("flags a Windows-reserved character and reports which one", () => {
    const issue = outputPathIssue("C:\\d\\clip?_ffkit.mp4");
    expect(issue?.key).toBe("illegalChar");
    expect(issue?.char).toBe("?");
  });

  it("does not flag reserved characters on POSIX paths (mac/linux)", () => {
    expect(outputPathIssue("/home/me/clip?_ffkit.mp4")).toBeNull();
  });
});

import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useFileSelection } from "@/lib/useFileSelection";
import { __tauriMock } from "@/test/mocks/tauri";
import type { FileInfo } from "@/lib/types";

// Make probe_file echo the requested path so we can assert on the collection.
function probeByPath() {
  __tauriMock.setInvokeResponse("probe_file", (args) => {
    const path = (args as { path: string }).path;
    return {
      path,
      name: path.split(/[\\/]/).pop() ?? path,
      size: 1000,
      duration: 10,
      width: 1920,
      height: 1080,
      videoCodec: "h264",
      audioCodec: "aac",
      bitrate: 1000,
      container: "mp4",
      fps: 30,
      pixFmt: "yuv420p",
      videoBitrate: 900,
      videoProfile: "High",
      audioChannels: 2,
      audioSampleRate: 48000,
      audioBitrate: 128,
    } satisfies FileInfo;
  });
}

const paths = (files: FileInfo[]) => files.map((f) => f.path);

describe("useFileSelection", () => {
  beforeEach(() => {
    __tauriMock.resetInvokeResponses();
    probeByPath();
  });

  it("probes and appends paths, deduping against the existing collection", async () => {
    const { result } = renderHook(() => useFileSelection());

    await act(async () => {
      await result.current.addPaths(["a.mp4", "b.mp4"]);
    });
    expect(paths(result.current.files)).toEqual(["a.mp4", "b.mp4"]);

    await act(async () => {
      await result.current.addPaths(["b.mp4", "c.mp4"]);
    });
    expect(paths(result.current.files)).toEqual(["a.mp4", "b.mp4", "c.mp4"]);
  });

  it("replaceWith swaps the whole collection and clears overrides/selection", async () => {
    const { result } = renderHook(() => useFileSelection());

    await act(async () => {
      await result.current.addPaths(["a.mp4", "b.mp4"]);
    });
    // Separate acts so a render commits the selection before applyQuality reads
    // it (applyQuality sees the live selection via a render-synced ref).
    act(() => result.current.toggleSelect("a.mp4"));
    act(() => result.current.applyQuality("low"));
    expect(result.current.selected.has("a.mp4")).toBe(true);
    expect(result.current.overrides["a.mp4"]).toBe("low");

    await act(async () => {
      await result.current.replaceWith(["x.mp4"]);
    });
    expect(paths(result.current.files)).toEqual(["x.mp4"]);
    expect(result.current.selected.size).toBe(0);
    expect(result.current.overrides).toEqual({});
  });

  it("captures a probe failure in error without throwing", async () => {
    __tauriMock.setInvokeResponse("probe_file", () => {
      throw new Error("Invalid file: not a recognized media format");
    });
    const { result } = renderHook(() => useFileSelection());

    await act(async () => {
      await result.current.addPaths(["bad.mp4"]);
    });
    expect(result.current.error).toContain("Invalid file");
    expect(result.current.files).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it("applyQuality writes overrides for the selection; 'default' clears them", async () => {
    const { result } = renderHook(() => useFileSelection());
    await act(async () => {
      await result.current.addPaths(["a.mp4", "b.mp4"]);
    });

    act(() => {
      result.current.toggleSelectAll();
    });
    expect(result.current.selected.size).toBe(2);

    act(() => {
      result.current.applyQuality("lossless");
    });
    expect(result.current.overrides).toEqual({ "a.mp4": "lossless", "b.mp4": "lossless" });

    act(() => {
      result.current.applyQuality("default");
    });
    expect(result.current.overrides).toEqual({});
  });

  it("toggleSelectAll selects all then clears, using the live file list", async () => {
    const { result } = renderHook(() => useFileSelection());
    await act(async () => {
      await result.current.addPaths(["a.mp4", "b.mp4", "c.mp4"]);
    });

    act(() => result.current.toggleSelectAll());
    expect(result.current.selected.size).toBe(3);

    act(() => result.current.toggleSelectAll());
    expect(result.current.selected.size).toBe(0);
  });

  it("removeFile and removeSelected prune files, overrides, and selection", async () => {
    const { result } = renderHook(() => useFileSelection());
    await act(async () => {
      await result.current.addPaths(["a.mp4", "b.mp4", "c.mp4"]);
    });
    act(() => {
      result.current.toggleSelect("a.mp4");
      result.current.toggleSelect("b.mp4");
    });
    act(() => result.current.applyQuality("low"));
    expect(result.current.overrides).toEqual({ "a.mp4": "low", "b.mp4": "low" });

    act(() => result.current.removeFile("c.mp4"));
    expect(paths(result.current.files)).toEqual(["a.mp4", "b.mp4"]);

    act(() => result.current.removeSelected());
    expect(result.current.files).toEqual([]);
    expect(result.current.overrides).toEqual({});
    expect(result.current.selected.size).toBe(0);
  });

  it("reset clears the whole collection", async () => {
    const { result } = renderHook(() => useFileSelection());
    await act(async () => {
      await result.current.addPaths(["a.mp4"]);
    });
    act(() => result.current.toggleSelect("a.mp4"));
    act(() => result.current.applyQuality("low"));

    act(() => result.current.reset());
    await waitFor(() => expect(result.current.files).toEqual([]));
    expect(result.current.overrides).toEqual({});
    expect(result.current.selected.size).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it("keeps callback identities stable across renders", async () => {
    const { result, rerender } = renderHook(() => useFileSelection());
    const first = {
      addPaths: result.current.addPaths,
      toggleSelectAll: result.current.toggleSelectAll,
      applyQuality: result.current.applyQuality,
      reset: result.current.reset,
    };

    await act(async () => {
      await result.current.addPaths(["a.mp4"]);
    });
    rerender();

    expect(result.current.addPaths).toBe(first.addPaths);
    expect(result.current.toggleSelectAll).toBe(first.toggleSelectAll);
    expect(result.current.applyQuality).toBe(first.applyQuality);
    expect(result.current.reset).toBe(first.reset);
  });
});

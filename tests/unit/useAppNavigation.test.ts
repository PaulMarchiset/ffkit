import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAppNavigation } from "@/lib/useAppNavigation";
import type { BatchItem, FileInfo } from "@/lib/types";

function fileInfo(path: string): FileInfo {
  return {
    path,
    name: path.split(/[\\/]/).pop() ?? path,
    size: 1000,
    duration: 10,
  };
}

function batchItems(...jobIds: string[]): BatchItem[] {
  return jobIds.map((jobId, i) => ({
    jobId,
    file: fileInfo(`/tmp/clip${i}.mov`),
    quality: "medium",
    outputPath: `/tmp/out${i}.mp4`,
  }));
}

function setup() {
  const resetConverter = vi.fn();
  const hook = renderHook(() => useAppNavigation(resetConverter));
  return { ...hook, resetConverter };
}

describe("useAppNavigation", () => {
  it("starts on the converter with no batch", () => {
    const { result } = setup();
    expect(result.current.screen).toEqual({ kind: "converter" });
    expect(result.current.activeBatch).toBeNull();
  });

  it("navigates converter → batch → job via the show handlers", () => {
    const { result } = setup();

    act(() => result.current.showBatchProgress(batchItems("b1", "b2")));
    expect(result.current.screen.kind).toBe("batch");

    act(() => result.current.showJobProgress("j1", "/tmp/out.mp4", { size: 1 }));
    expect(result.current.screen).toEqual({
      kind: "job",
      job: { id: "j1", outputPath: "/tmp/out.mp4", input: { size: 1 } },
    });
  });

  it("keeps a backgrounded batch reopenable after leaving a single-job view", () => {
    // Regression: returnToConverter used to null the batch when leaving ANY
    // view, so backgrounding a batch, then opening and leaving a single job,
    // made the still-running batch screen unreachable from the dock.
    const { result } = setup();

    act(() => result.current.showBatchProgress(batchItems("b1", "b2")));
    act(() => result.current.returnToConverter()); // "Run in background"
    expect(result.current.activeBatch).not.toBeNull();

    act(() => result.current.showJobProgress("j1", "/tmp/out.mp4"));
    act(() => result.current.returnToConverter()); // leave the single job
    expect(result.current.activeBatch).not.toBeNull();

    act(() => result.current.handleDockSelect("b2", "/tmp/out1.mp4"));
    expect(result.current.screen.kind).toBe("batch");
  });

  it("keeps a backgrounded batch after leaving a job view keeping clips", () => {
    // Regression: returnKeepingClips had the same batch-clobbering flaw.
    const { result } = setup();

    act(() => result.current.showBatchProgress(batchItems("b1")));
    act(() => result.current.returnToConverter());
    act(() => result.current.showJobProgress("j1", "/tmp/out.mp4"));
    act(() => result.current.returnKeepingClips());

    expect(result.current.activeBatch).not.toBeNull();
    act(() => result.current.handleDockSelect("b1", "/tmp/out0.mp4"));
    expect(result.current.screen.kind).toBe("batch");
  });

  it("dock select on a non-batch job opens the single-job view", () => {
    const { result } = setup();

    act(() => result.current.showBatchProgress(batchItems("b1")));
    act(() => result.current.handleDockSelect("other", "/tmp/o.mp4"));

    expect(result.current.screen).toEqual({
      kind: "job",
      job: { id: "other", outputPath: "/tmp/o.mp4", input: undefined },
    });
  });

  it("closing the batch screen drops the batch for good", () => {
    const { result } = setup();

    act(() => result.current.showBatchProgress(batchItems("b1")));
    act(() => result.current.closeBatch()); // "Convert another"

    expect(result.current.activeBatch).toBeNull();
    expect(result.current.screen.kind).toBe("converter");

    // A later dock click on the old id falls back to the single-job view.
    act(() => result.current.handleDockSelect("b1", "/tmp/out0.mp4"));
    expect(result.current.screen.kind).toBe("job");
  });

  it("closeBatchKeepingClips drops the batch but does not reset the converter", () => {
    const { result, resetConverter } = setup();

    act(() => result.current.showBatchProgress(batchItems("b1")));
    act(() => result.current.closeBatchKeepingClips());

    expect(result.current.activeBatch).toBeNull();
    expect(result.current.screen.kind).toBe("converter");
    expect(resetConverter).not.toHaveBeenCalled();
  });

  it("resets the converter exactly on the fresh-drop-zone exits", () => {
    const { result, resetConverter } = setup();

    act(() => result.current.showJobProgress("j1", "/tmp/out.mp4"));
    act(() => result.current.returnKeepingClips());
    expect(resetConverter).not.toHaveBeenCalled();

    act(() => result.current.showJobProgress("j1", "/tmp/out.mp4"));
    act(() => result.current.returnToConverter());
    expect(resetConverter).toHaveBeenCalledTimes(1);

    act(() => result.current.showBatchProgress(batchItems("b1")));
    act(() => result.current.closeBatch());
    expect(resetConverter).toHaveBeenCalledTimes(2);
  });
});

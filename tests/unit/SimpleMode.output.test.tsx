import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, act, within, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { SimpleMode } from "@/components/SimpleMode";
import { SettingsProvider } from "@/lib/settingsContext";
import { PresetsProvider } from "@/lib/presetsContext";
import { __tauriMock } from "@/test/mocks/tauri";
import type { FileInfo } from "@/lib/types";

// One microtask tick: lets the drop subscription register and the async probe
// (filesService.probe) settle into state.
function flush() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

// Make probe_file echo the requested path so distinct drops yield distinct files.
function probeEchoesPath() {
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

function renderSimpleMode() {
  const ui: ReactNode = (
    <SettingsProvider>
      <PresetsProvider>
        <SimpleMode onBatchStart={() => {}} onJobStart={() => {}} />
      </PresetsProvider>
    </SettingsProvider>
  );
  return render(ui);
}

async function drop(paths: string[]) {
  await act(async () => {
    window.__tauriMock!.triggerDragDrop({ type: "drop", paths });
    await flush();
  });
}

const A = "C:\\v\\A.mp4";
const B = "C:\\v\\B.mp4";
const CUSTOM = "D:\\custom\\my-output.mp4";

describe("SimpleMode output override", () => {
  beforeEach(() => {
    __tauriMock.resetInvokeResponses();
    __tauriMock.setInvokeResponse("list_presets", () => []);
    __tauriMock.setDialogSaveResult(null);
    probeEchoesPath();
  });

  it("derives the single-file output from the naming pattern by default", async () => {
    renderSimpleMode();
    await act(async () => {
      await flush();
    });
    await drop([A]);

    // {name}_ffkit pattern, source folder, .mp4 container.
    expect(await screen.findByText("C:\\v\\A_ffkit.mp4")).toBeInTheDocument();
  });

  it("keeps a hand-picked output across quality changes and a 1->2->1 round trip", async () => {
    renderSimpleMode();
    await act(async () => {
      await flush();
    });

    // 1 file, derived output.
    await drop([A]);
    expect(await screen.findByText("C:\\v\\A_ffkit.mp4")).toBeInTheDocument();

    // Pick a custom output via the save dialog.
    __tauriMock.setDialogSaveResult(CUSTOM);
    await act(async () => {
      fireEvent.click(screen.getByTitle("Change output path"));
      await flush();
    });
    expect(screen.getByText(CUSTOM)).toBeInTheDocument();

    // Changing quality must NOT clobber the custom path (the old re-derivation
    // effect did exactly that).
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Low" }));
      await flush();
    });
    expect(screen.getByText(CUSTOM)).toBeInTheDocument();

    // Add a second file: now in batch view, the single card (and its custom
    // output line) is gone.
    await drop([B]);
    expect(screen.getByText("B.mp4")).toBeInTheDocument();
    expect(screen.queryByText(CUSTOM)).not.toBeInTheDocument();

    // Remove the second file -> back to a single file.
    const bRow = screen.getByText("B.mp4").closest("li")!;
    await act(async () => {
      fireEvent.click(within(bRow).getByRole("button", { name: "Remove from list" }));
      await flush();
    });

    // The override survived the round trip (the previous bug lost it here).
    await waitFor(() => expect(screen.getByText(CUSTOM)).toBeInTheDocument());
  });
});

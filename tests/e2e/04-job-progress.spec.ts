import { test, expect } from "@playwright/test";
import {
  openApp,
  startMockJob,
  emitJobProgress,
  emitJobDone,
  emitJobLog,
} from "./helpers";

test.describe("JobProgress", () => {
  // The store registers a job from list_jobs() rather than trusting the first
  // progress event for an unknown id (jobsContext refreshes instead). Seed the
  // mock so "mock-job-id" is known at mount and live progress events apply.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __tauriMockPreConfig: unknown }).__tauriMockPreConfig = {
        invokeResponses: {
          list_jobs: () => [
            {
              id: "mock-job-id",
              // Distinct from the dropped sample.mp4 so its (briefly visible)
              // dock row doesn't collide with the file card before the progress
              // view opens and hides the active job from the dock.
              inputPath: "C:\\videos\\queued.mp4",
              outputPath: "C:\\videos\\sample_ffkit.mp4",
              state: "running",
              progress: 0,
              speed: 0,
              etaSecs: 0,
              outputSize: 0,
            },
          ],
        },
      };
    });
  });

  test("running mid-job", async ({ page }) => {
    await openApp(page);
    await startMockJob(page);
    await emitJobProgress(page, {
      percentage: 47.3,
      speed: 2.5,
      etaSecs: 32,
      totalSize: 18_500_000,
      fps: 60,
    });
    // The meter rounds to a whole percent (47.3 -> "47%").
    await expect(page.locator("text=47%")).toBeVisible();
    await expect(page).toHaveScreenshot("job--running.png");
  });

  test("running with log open", async ({ page }) => {
    await openApp(page);
    await startMockJob(page);
    await emitJobProgress(page, { percentage: 12.0, fps: 30, etaSecs: 90 });
    await emitJobLog(page, "[libx264 @ 0x55] using cpu capabilities: MMX2 SSE2Fast");
    await emitJobLog(page, "[libx264 @ 0x55] profile High, level 4.0");
    await emitJobLog(page, "frame=  120 fps= 30 q=23.0 size=    1024kB");
    await page.locator('button:has-text("ffmpeg log")').click();
    await expect(page.locator("text=profile High")).toBeVisible();
    await expect(page).toHaveScreenshot("job--running-log-open.png");
  });

  test("success", async ({ page }) => {
    await openApp(page);
    await startMockJob(page);
    await emitJobProgress(page, { percentage: 99.0, fps: 50 });
    await emitJobDone(page, { success: true });
    await expect(page.locator("text=Done.")).toBeVisible();
    await expect(page).toHaveScreenshot("job--success.png");
  });

  test("cancelled", async ({ page }) => {
    await openApp(page);
    await startMockJob(page);
    await emitJobProgress(page, { percentage: 30.0 });
    await emitJobDone(page, { success: false, cancelled: true });
    await expect(page.locator("text=Cancelled.")).toBeVisible();
    await expect(page).toHaveScreenshot("job--cancelled.png");
  });

  test("failed", async ({ page }) => {
    await openApp(page);
    await startMockJob(page);
    await emitJobProgress(page, { percentage: 15.0 });
    await emitJobDone(page, {
      success: false,
      cancelled: false,
      error: "Error: codec libxyz not found",
    });
    await expect(page.locator("text=Failed.")).toBeVisible();
    await expect(page).toHaveScreenshot("job--failed.png");
  });
});

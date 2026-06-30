import { test, expect } from "@playwright/test";
import { openApp } from "./helpers";

async function openSettings(page: import("@playwright/test").Page) {
  await openApp(page);
  await page.locator('button:has-text("Settings")').first().click();
  // Settings auto-saves now (no Save button); anchor on a panel-only label.
  await expect(page.locator("text=Default output folder")).toBeVisible();
}

test.describe("Settings", () => {
  test("default loaded", async ({ page }) => {
    await openSettings(page);
    await expect(page).toHaveScreenshot("settings--default.png");
  });

  test("output folder set", async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __tauriMockPreConfig: unknown }).__tauriMockPreConfig = {
        invokeResponses: {
          get_settings: () => ({
            outputFolder: "C:\\Users\\me\\Videos\\converted",
            outputNaming: "{name}_ffkit",
            defaultQuality: "lossless",
            hardwareAccel: "auto",
            updateChannel: "stable",
            concurrentJobs: 2,
            notifyOnDone: true,
            openFolderOnDone: true,
            // Pin the newer fields so the shot is deterministic (without theme
            // the app falls back to prefers-color-scheme, which varies by host).
            animateGreeting: true,
            theme: "dark",
            language: "system",
          }),
        },
      };
    });
    await openSettings(page);
    await expect(page.locator("text=C:\\Users\\me\\Videos\\converted")).toBeVisible();
    await expect(page).toHaveScreenshot("settings--folder-set.png");
  });

  test("toggle flipped (notifyOnDone off)", async ({ page }) => {
    await openSettings(page);
    // Target the Notify-when-done toggle by its row (the first switch on the
    // page is now "Animate greeting", added in the redesign).
    await page
      .getByText("Notify when done", { exact: true })
      .locator("xpath=../following-sibling::div")
      .getByRole("switch")
      .click();
    await expect(page).toHaveScreenshot("settings--toggle-flipped.png");
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { expect, test } from "@playwright/test";

test("page loads with the export harness and WebCodecs present", async ({ page }) => {
  await page.goto("/?sample=synthetic");
  await expect(page.locator("canvas").first()).toBeVisible();
  const harness = await page.evaluate(() => ({
    mc: typeof (window as unknown as { __mc?: { exportFile?: unknown } }).__mc?.exportFile,
    encoder: typeof VideoEncoder,
  }));
  expect(harness).toEqual({ mc: "function", encoder: "function" });
});

test("font gate: the bundled canvas faces are loaded before the stage draws", async ({ page }) => {
  await page.goto("/?sample=synthetic");
  await expect
    .poll(() =>
      page.evaluate(() => [
        document.fonts.check('700 20px "Archivo Narrow"'),
        document.fonts.check('500 20px "Archivo"'),
        document.fonts.check('400 20px "Archivo"'),
        document.fonts.check('400 20px "IBM Plex Mono"'),
        document.fonts.check('700 20px "Archivo Narrow"', "₹1,23,456"),
      ]),
    )
    .toEqual([true, true, true, true, true]);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

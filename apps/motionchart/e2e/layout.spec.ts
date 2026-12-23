// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S9 output: the value-gutter rule in pixels for every aspect, safe guides that never reach a frame, and an export whose
// size follows the aspect preset.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const FRAMES = Array.from({ length: 60 }, (_, i) => i * 30); // one per second of the 60 s sample

for (const [w, h] of [
  [1920, 1080],
  [1080, 1920],
  [1080, 1080],
] as const) {
  test(`${w}×${h}: nothing passes title-safe inside the bars box on 60 frames, and values do reach the control strip`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/?sample=synthetic");
    const audit = await page.evaluate(([a, b, f]) => window.__mc.gutterAudit(a, b, f), [
      w,
      h,
      FRAMES,
    ] as const);
    const beyond = audit.filter((r) => r.beyondSafe > 0);
    const reached = audit.filter((r) => r.control > 0).length;
    console.log(
      `GUTTER ${w}x${h} frames=${audit.length} beyondSafe>0=${beyond.length} controlReached=${reached}`,
    );
    expect(beyond).toEqual([]);
    expect(reached).toBeGreaterThan(0);
  });
}

test("safe guides: CSS over the stage at 3.5 % and 5 % of the frame; the canvas pixels are identical with them on or off", async ({
  page,
}) => {
  await page.goto("/?sample=synthetic");
  await expect(page.getByTestId("source-sub")).toHaveText("20 rows · parsed clean");
  for (const aspect of ["16:9", "9:16", "1:1"]) {
    await page.getByRole("radio", { name: aspect, exact: true }).check();
    const box = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const wrap = r(".stage-wrap");
      const t = r('[data-testid="guide-title"]');
      const a = r('[data-testid="guide-action"]');
      return {
        title: [(t.left - wrap.left) / wrap.width, (t.top - wrap.top) / wrap.height],
        action: [(a.left - wrap.left) / wrap.width, (a.top - wrap.top) / wrap.height],
      };
    });
    for (const v of box.title) expect(v).toBeCloseTo(0.05, 2);
    for (const v of box.action) expect(v).toBeCloseTo(0.035, 2);
  }
  const sha = () =>
    page.evaluate(async () => {
      const c = document.querySelector("canvas.stage") as HTMLCanvasElement;
      const px = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      const d = await crypto.subtle.digest("SHA-256", px);
      return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
    });
  const on = await sha();
  await page.getByLabel("Safe guides").uncheck();
  await expect(page.getByTestId("guide-title")).toHaveCount(0);
  expect(await sha()).toBe(on);
});

test("9:16 export: the file is 1080 × 1920 and the stage matches", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/?sample=synthetic");
  await expect(page.getByTestId("source-sub")).toHaveText("20 rows · parsed clean");
  await page.getByRole("radio", { name: "9:16", exact: true }).check();
  await expect(page.locator("canvas.stage")).toHaveAttribute("width", "1080");
  await expect(page.locator("canvas.stage")).toHaveAttribute("height", "1920");
  await page.getByLabel("Duration, s").fill("10");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expect(dialog.getByText("1080 × 1920")).toBeVisible();
  const dl = page.waitForEvent("download", { timeout: 150_000 });
  await dialog.getByRole("button", { name: "Render" }).click();
  const bytes = readFileSync((await (await dl).path())!);
  const d = await page.evaluate(
    ([b64]) => window.__mc.decodeSamples(b64!, "video/webm", 5, [[10, 10]]),
    [bytes.toString("base64")],
  );
  console.log(`ASPECT_EXPORT ${d.width}x${d.height} duration=${d.duration}`);
  expect([d.width, d.height]).toEqual([1080, 1920]);
});

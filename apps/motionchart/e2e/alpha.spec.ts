// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Alpha integrity, pixel layer (04 §3, D-028; S5): transparent frames carry no pixel of the ground
// colour at full alpha, no checkerboard or signal-yellow pixel; the preview's checkerboard is a CSS
// backdrop, so the preview canvas's own pixels carry none of it either.
import { expect, test } from "@playwright/test";

const FRAMES = [0, 604, 625, 900, 1141, 1799];

test("transparent export frames: zero ground, checker or signal pixels", async ({ page }) => {
  await page.goto("/?sample=synthetic");
  const audit = await page.evaluate(async (frames) => {
    const out: Record<number, Record<string, number>> = {};
    for (const n of frames) {
      const url = await window.__mc.framePng(n, 30, "transparent");
      const bmp = await createImageBitmap(await (await fetch(url)).blob(), {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      const c = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d")!;
      c.drawImage(bmp, 0, 0);
      const px = c.getImageData(0, 0, bmp.width, bmp.height).data;
      const k = { transparent: 0, partial: 0, opaqueGround: 0, checker: 0, signal: 0 };
      for (let i = 0; i < px.length; i += 4) {
        const [r, g, b, a] = [px[i]!, px[i + 1]!, px[i + 2]!, px[i + 3]!];
        if (a === 0) k.transparent++;
        else if (a < 255) k.partial++;
        if (a === 255 && r === 11 && g === 11 && b === 14) k.opaqueGround++;
        // A baked checkerboard or signal fill would be opaque; anti-aliased edges of the dual-tone
        // watermark blend to these greys at partial alpha by coincidence (first run: 31 px, a 160–178).
        if (
          a === 255 &&
          ((r === 120 && g === 120 && b === 120) || (r === 158 && g === 158 && b === 158))
        )
          k.checker++;
        if (
          a === 255 &&
          ((r === 242 && g === 183 && b === 5) || (r === 217 && g === 164 && b === 4))
        )
          k.signal++;
      }
      out[n] = k;
    }
    return out;
  }, FRAMES);
  console.log(`ALPHA_AUDIT=${JSON.stringify(audit)}`);
  for (const n of FRAMES) {
    expect(audit[n]!.transparent, `frame ${n} has transparency`).toBeGreaterThan(1_000_000);
    expect([audit[n]!.opaqueGround, audit[n]!.checker, audit[n]!.signal], `frame ${n}`).toEqual([
      0, 0, 0,
    ]);
  }
});

test("the checkerboard is a CSS backdrop: the preview canvas's pixels never contain it", async ({
  page,
}) => {
  await page.goto("/?sample=synthetic");
  await page.getByLabel("Transparent").check();
  await expect(page.locator("canvas")).toHaveAttribute("data-backdrop", "checker");
  const read = () =>
    page.evaluate(() => {
      const cv = document.querySelector("canvas")!;
      const px = cv.getContext("2d")!.getImageData(0, 0, cv.width, cv.height).data;
      let checker = 0;
      let transparent = 0;
      let opaque = 0;
      for (let i = 0; i < px.length; i += 4) {
        const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
        if (a === 0) transparent++;
        if (a === 255) opaque++;
        if (
          a === 255 &&
          ((r === 120 && g === 120 && b === 120) || (r === 158 && g === 158 && b === 158))
        )
          checker++;
      }
      return { checker, transparent, opaque };
    });
  // Wait for a real transparent-mode draw: bars present (opaque px) AND most of the frame clear.
  // A blank canvas (fonts not yet loaded) or a stale solid-ground draw must not count as a pass.
  await expect
    .poll(async () => {
      const c = await read();
      return c.opaque > 100_000 && c.transparent > 1_000_000;
    })
    .toBe(true);
  expect((await read()).checker).toBe(0);
});

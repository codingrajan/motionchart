// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Golden-frame suite, pixel layer (04 §3, S2): per (fps, point, ground) the export loop's pixels
// equal the preview path's pixels, and both equal the checked-in golden for this platform and
// Chromium major. A new Chromium major has no golden: the run fails and names the file to review;
// UPDATE_GOLDEN=1 writes it (a session reviews the diff and commits it with its run file).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test.setTimeout(300_000);

test("golden frames — preview == export == golden (pixels)", async ({ page, browser }) => {
  const major = browser.version().split(".")[0];
  const file = resolve(import.meta.dirname, `golden/${process.platform}-chromium-${major}.json`);
  await page.goto("/?sample=synthetic");
  const hashes = await page.evaluate(() => window.__mc.goldenHashes());

  expect(Object.keys(hashes)).toHaveLength(42); // 16:9 × 3 grounds + 9:16 and 1:1 × 2 grounds (S9), × 2 fps × 3 points
  for (const [key, h] of Object.entries(hashes)) {
    expect.soft(h.preview, `${key}: preview path differs from export loop`).toBe(h.export);
  }

  const actual = Object.fromEntries(Object.entries(hashes).map(([k, h]) => [k, h.export]));
  if (process.env.UPDATE_GOLDEN === "1") {
    writeFileSync(
      file,
      `${JSON.stringify({ chromium: browser.version(), platform: process.platform, frames: actual }, null, 2)}\n`,
    );
  }
  expect(existsSync(file), `no golden for ${process.platform} Chromium ${major}: ${file}`).toBe(
    true,
  );
  const golden = JSON.parse(readFileSync(file, "utf8")) as { frames: Record<string, string> };
  for (const key of Object.keys(actual)) {
    expect.soft(actual[key], `${key} vs golden`).toBe(golden.frames[key]);
  }
  expect(Object.keys(golden.frames).sort()).toEqual(Object.keys(actual).sort());
});

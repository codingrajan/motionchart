// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S11 line reveal, pixel layer (04 §3): per (fixture, fps, point, ground) the export loop's pixels equal the preview path's,
// and both equal the checked-in golden for this platform and Chromium major. The file is separate from the bar race's, which
// stays byte-identical (the S11 isolation guard). UPDATE_GOLDEN=1 writes it; a session reviews the diff.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test.setTimeout(300_000);

test("line reveal golden frames — preview == export == golden (pixels)", async ({
  page,
  browser,
}) => {
  const major = browser.version().split(".")[0];
  const file = resolve(
    import.meta.dirname,
    `golden/line-reveal-${process.platform}-chromium-${major}.json`,
  );
  await page.goto("/?sample=synthetic");
  const hashes = await page.evaluate(() => window.__mc.lineGoldenHashes());

  expect(Object.keys(hashes)).toHaveLength(36); // 2 fixtures × 2 fps × 3 points × 3 grounds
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

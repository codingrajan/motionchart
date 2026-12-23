// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S4 output: messy.csv maps by script, through the parse worker in the real browser, timed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("messy.csv maps through the worker to 4 series × 3 months, timed", async ({ page }) => {
  const text = readFileSync(
    resolve(import.meta.dirname, "../../../fixtures/motionchart/messy.csv"),
    "utf8",
  );
  await page.goto("/?sample=synthetic");
  const out = await page.evaluate(async (t) => {
    const t0 = performance.now();
    const r = await window.__mc.parseCsv(t);
    return { r, ms: performance.now() - t0 };
  }, text);
  if (!out.r.ok) throw new Error(out.r.message);
  expect(out.r.data.periods).toEqual(["Jan 2024", "Feb 2024", "Mar 2024"]);
  expect(out.r.data.series.map((s) => s.name)).toEqual([
    "Mumbai",
    "Pune",
    "Delhi, NCR",
    "Bengaluru",
  ]);
  expect(out.r.issues.filter((i) => i.kind === "gap")).toHaveLength(1);
  expect(out.ms).toBeLessThan(120_000);
  console.log(`MESSY_MAP_MS=${out.ms.toFixed(1)}`);
});

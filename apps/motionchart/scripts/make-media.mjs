// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Exports the sample charts as MP4 through the real editor, in an installed Google Chrome, then makes the site's own
// video, poster and link-preview image from them. Needs ffmpeg and a preview server.
//   pnpm build && pnpm exec vite preview --port 4733 &   then   node scripts/make-media.mjs <outDir> [baseURL]
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const out = process.argv[2];
const base = process.argv[3] ?? "http://127.0.0.1:4733";
if (!out) throw new Error("usage: node scripts/make-media.mjs <outDir> [baseURL]");
mkdirSync(out, { recursive: true });
const site = resolve(import.meta.dirname, "../public/samples");
mkdirSync(site, { recursive: true });
const JOBS = [
  ["gdp", "16:9", "economies-wide"],
  ["gdp", "1:1", "economies-square"],
  ["population", "1:1", "population-square"],
  ["life", "16:9", "life-expectancy-wide"],
];

const browser = await chromium.launch({ channel: "chrome" });
async function make([sample, aspect, name]) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await ctx.newPage();
  await page.goto(`${base}/?sample=${sample}`);
  await page.getByRole("radio", { name: aspect, exact: true }).check();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("radio", { name: /^MP4/, checked: true }).waitFor();
  await dialog.getByRole("combobox").selectOption("high");
  const dl = page.waitForEvent("download", { timeout: 120_000 });
  await dialog.getByRole("button", { name: "Render" }).click();
  await (await dl).saveAs(join(out, `${name}.mp4`));
  console.log(`${name}.mp4`);
  await ctx.close();
}
// two at a time: the encoder is shared
for (let i = 0; i < JOBS.length; i += 2) await Promise.all(JOBS.slice(i, i + 2).map(make));
await browser.close();

const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const sq = join(out, "economies-square.mp4");
ff(
  "-i",
  sq,
  "-vf",
  "scale=720:720:flags=lanczos",
  "-c:v",
  "libx264",
  "-crf",
  "24",
  "-preset",
  "slow",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  "-an",
  join(site, "economies.mp4"),
);
ff(
  "-ss",
  "29.5",
  "-i",
  sq,
  "-frames:v",
  "1",
  "-vf",
  "scale=720:720:flags=lanczos",
  "-q:v",
  "4",
  join(site, "economies.jpg"),
);
ff(
  "-ss",
  "29.5",
  "-i",
  join(out, "economies-wide.mp4"),
  "-frames:v",
  "1",
  "-vf",
  "scale=-2:630:flags=lanczos,pad=1200:630:(ow-iw)/2:0:color=0x0B0B0E",
  join(site, "share.png"),
);

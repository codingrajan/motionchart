// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Real H.264 exports in an installed Google Chrome, one per frame rate, written to a folder for ffprobe.
//   pnpm build && pnpm exec vite preview --port 4733 &   then   node scripts/verify-mp4.mjs <outDir> [baseURL]
// Playwright's own Chromium has no H.264 encoder on most hosts, so this uses channel "chrome".
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = process.argv[2];
const base = process.argv[3] ?? "http://127.0.0.1:4733";
if (!out) throw new Error("usage: node scripts/verify-mp4.mjs <outDir> [baseURL]");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
await page.goto(base);
for (const [id, fps] of [
  ["23.976", 24000 / 1001],
  ["24", 24],
  ["25", 25],
  ["29.97", 30000 / 1001],
  ["30", 30],
  ["50", 50],
  ["60", 60],
]) {
  const r = await page.evaluate(
    (o) => window.__mc.exportClip(o).catch((e) => ({ error: String(e) })),
    { format: "mp4", seconds: 4, fps, ground: "#0B0B0E", bitrate: 8_000_000 },
  );
  if (r.error) {
    console.log(`${id} FAILED ${r.error}`);
    process.exitCode = 1;
    continue;
  }
  writeFileSync(join(out, `${id}.mp4`), Buffer.from(r.b64, "base64"));
  console.log(`${id} ${r.codec} frames=${r.frames} encodeMs=${r.encodeMs}`);
}
await browser.close();

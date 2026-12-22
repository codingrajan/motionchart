// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Headless S1 export: build the page, serve it, drive window.__mc in Chromium (Playwright's cached
// build), save the WebM (+ PNG frames when alpha is refused) and the probe/playback JSON into
// docs/motionchart/evidence/m1/. Checks only; the session writes the evidence prose.
//   node scripts/export-m1.mjs            (from apps/motionchart)
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build, preview } from "vite";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(app, "../../docs/motionchart/evidence/m1");
const PORT = 4731;
const FRAMES = [0, 900, 1799];

await build({ root: app, logLevel: "warn" });
const server = await preview({ root: app, preview: { port: PORT, strictPort: true } });
const base = `http://localhost:${PORT}/`;

// Probe alpha:'keep' on every Chromium build in the Playwright cache, not only the default.
const cache = join(homedir(), "Library/Caches/ms-playwright");
const builds = existsSync(cache)
  ? readdirSync(cache)
      .filter((d) => /^chromium-\d+$/.test(d))
      .map((d) => ({
        build: d,
        exe: join(
          cache,
          d,
          "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        ),
      }))
      .filter((b) => existsSync(b.exe))
  : [];

const probes = [];
for (const b of [{ build: "playwright-default", exe: undefined }, ...builds]) {
  const browser = await chromium.launch(b.exe ? { executablePath: b.exe } : {});
  const page = await browser.newPage();
  await page.goto(base);
  await page.waitForFunction(() => window.__mc);
  probes.push({
    build: b.build,
    version: browser.version(),
    ...(await page.evaluate(() => window.__mc.probe())),
  });
  await browser.close();
}
writeFileSync(join(out, "encoder-probe.json"), `${JSON.stringify(probes, null, 2)}\n`);
const alphaOk = probes[0].alphaKeep.supported === true;
console.log(`PROBE alpha-keep supported=${probes[0].alphaKeep.supported} (${probes[0].version})`);

const browser = await chromium.launch();
const page = await browser.newPage({ acceptDownloads: true });
page.setDefaultTimeout(30 * 60 * 1000);
await page.goto(base);
await page.waitForFunction(() => window.__mc);

async function saving(fn, filename) {
  const [dl, meta] = await Promise.all([page.waitForEvent("download"), fn()]);
  await dl.saveAs(join(out, filename));
  return meta;
}

const webmName = alphaOk ? "bar-race-60s-vp9-alpha.webm" : "bar-race-60s-vp9-opaque.webm";
const exported = await saving(
  () => page.evaluate((o) => window.__mc.exportFile(o), { alpha: alphaOk, filename: webmName }),
  webmName,
);
console.log(
  `EXPORT ${webmName} bytes=${exported.bytes} frames=${exported.frames} encodeMs=${exported.encodeMs}`,
);

const pngs = [];
if (!alphaOk) {
  for (const n of FRAMES) {
    const name = `bar-race_${String(n + 1).padStart(4, "0")}.png`;
    pngs.push(
      await saving(() => page.evaluate(([f, nm]) => window.__mc.pngFrame(f, nm), [n, name]), name),
    );
    console.log(`PNG ${name} frame=${n}`);
  }
}

// Chromium playback: serve the saved file through a route and load it in a <video>.
const bytes = readFileSync(join(out, webmName));
await page.route("**/__evidence.webm", (r) =>
  r.fulfill({ status: 200, contentType: "video/webm", body: bytes }),
);
const playback = await page.evaluate(
  () =>
    new Promise((res) => {
      const v = document.createElement("video");
      v.muted = true;
      v.onloadedmetadata = () =>
        res({
          loaded: true,
          duration: v.duration,
          videoWidth: v.videoWidth,
          videoHeight: v.videoHeight,
        });
      v.onerror = () => res({ loaded: false, error: v.error?.message });
      v.src = "/__evidence.webm";
    }),
);
console.log(`PLAYBACK ${JSON.stringify(playback)}`);
writeFileSync(
  join(out, "export-run.json"),
  `${JSON.stringify({ chromium: browser.version(), exported, pngs, playback }, null, 2)}\n`,
);
await browser.close();
await server.close();

// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S3 evidence: renders named frames through window.__mc.framePng and writes PNGs. Checks only.
//   MC_CHROMIUM=/opt/pw-browsers/chromium node scripts/shots-s3.mjs <outdir>
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build, preview } from "vite";

const out = resolve(process.argv[2]);
const root = resolve(import.meta.dirname, "..");
await build({ root, logLevel: "warn" });
const server = await preview({
  root,
  preview: { port: 4745, strictPort: true, host: "127.0.0.1" },
});
const exe = process.env.MC_CHROMIUM;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage();
await page.goto("http://127.0.0.1:4745/");
const shots = [
  [0, "#0B0B0E"],
  [604, "#0B0B0E"],
  [625, "#0B0B0E"],
  [900, "#0B0B0E"],
  [1141, "#0B0B0E"],
  [1799, "#0B0B0E"],
  [625, "transparent"],
  [900, "transparent"],
  [1141, "transparent"],
  [0, "#F5F4F0"],
  [604, "#F5F4F0"],
  [900, "#F5F4F0"],
  [1141, "#F5F4F0"],
];
for (const [n, ground] of shots) {
  const url = await page.evaluate(([n, g]) => window.__mc.framePng(n, 30, g), [n, ground]);
  const tag = ground === "transparent" ? "alpha" : ground === "#F5F4F0" ? "light" : "dark";
  const name = `frame${String(n).padStart(4, "0")}-${tag}.png`;
  writeFileSync(resolve(out, name), Buffer.from(url.split(",")[1], "base64"));
  console.log(name);
}
// Transparent frames composited over white and over the AE checker (#787878/#9E9E9E, 32 px).
for (const n of [625, 900, 1141]) {
  for (const plate of ["white", "checker"]) {
    const url = await page.evaluate(
      async ([n, plate]) => {
        const src = await window.__mc.framePng(n, 30, "transparent");
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = new OffscreenCanvas(1920, 1080);
        const x = c.getContext("2d");
        if (plate === "white") {
          x.fillStyle = "#FFFFFF";
          x.fillRect(0, 0, 1920, 1080);
        } else {
          for (let yy = 0; yy < 1080; yy += 32)
            for (let xx = 0; xx < 1920; xx += 32) {
              x.fillStyle = (xx + yy) % 64 === 0 ? "#9E9E9E" : "#787878";
              x.fillRect(xx, yy, 32, 32);
            }
        }
        x.drawImage(img, 0, 0);
        const b = new Uint8Array(
          await (await c.convertToBlob({ type: "image/png" })).arrayBuffer(),
        );
        let s = "";
        for (const v of b) s += String.fromCharCode(v);
        return `data:image/png;base64,${btoa(s)}`;
      },
      [n, plate],
    );
    const name = `frame${String(n).padStart(4, "0")}-alpha-over-${plate}.png`;
    writeFileSync(resolve(out, name), Buffer.from(url.split(",")[1], "base64"));
    console.log(name);
  }
}
// Transparent exports with the options a bright plate needs, over white (S5b role-3 round 2, finding A).
for (const [n, opts, tag] of [
  [900, [true, undefined], "alpha-ticker-on-over-white"],
  [900, [undefined, "light"], "alpha-light-variant-over-white"],
]) {
  const url = await page.evaluate(
    async ([n, opts]) => {
      const src = await window.__mc.framePng(n, 30, "transparent", opts[0], opts[1]);
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = new OffscreenCanvas(1920, 1080);
      const x = c.getContext("2d");
      x.fillStyle = "#FFFFFF";
      x.fillRect(0, 0, 1920, 1080);
      x.drawImage(img, 0, 0);
      const b = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
      let s = "";
      for (const v of b) s += String.fromCharCode(v);
      return `data:image/png;base64,${btoa(s)}`;
    },
    [n, opts],
  );
  const name = `frame${String(n).padStart(4, "0")}-${tag}.png`;
  writeFileSync(resolve(out, name), Buffer.from(url.split(",")[1], "base64"));
  console.log(name);
}
await browser.close();
server.httpServer.close();

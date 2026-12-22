// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// check-dist shown red before it counts (MC-D-015 condition 9): a clean fixture dist passes, and each seeded defect —
// a UI face aliased to a canvas family, a fifth UI file, an external font URL in built CSS, a missing licence text —
// turns it red. The fixture is built from the pinned node_modules files, so this runs before `pnpm build`.
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import CANVAS_PINS from "../src/engine/fonts.sha256.json";
import UI_PINS from "../src/ui/ui-fonts.sha256.json";

const app = resolve(import.meta.dirname, "..");
const dirs: string[] = [];

function face(family: string, weight: number, file: string) {
  return `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(/assets/${file}) format("woff2");unicode-range:U+0000-00FF}`;
}

function fixture(
  o: { alias?: string; extraUi?: boolean; externalUrl?: boolean; dropMit?: boolean } = {},
) {
  const d = mkdtempSync(join(tmpdir(), "mc-dist-"));
  dirs.push(d);
  mkdirSync(join(d, "assets"));
  for (const rel of [...Object.keys(CANVAS_PINS), ...Object.keys(UI_PINS)])
    copyFileSync(join(app, "node_modules", rel), join(d, "assets", basename(rel)));
  const extra = "@fontsource/instrument-sans/files/instrument-sans-latin-500-normal.woff2";
  if (o.extraUi) copyFileSync(join(app, "node_modules", extra), join(d, "assets", basename(extra)));
  const css = Object.keys(UI_PINS).map((rel, i) =>
    face(
      i === 0 && o.alias ? o.alias : "MC UI Sans",
      rel.includes("-600-") ? 600 : 400,
      basename(rel),
    ),
  );
  if (o.externalUrl)
    css.push(
      face("MC UI Sans", 500, "x.woff2").replace("/assets/x.woff2", "https://example.com/x.woff2"),
    );
  writeFileSync(join(d, "assets", "index.css"), css.join("\n"));
  writeFileSync(join(d, "assets", "index.js"), "export {};\n");
  cpSync(join(app, "public/licenses"), join(d, "licenses"), { recursive: true });
  if (o.dropMit) rmSync(join(d, "licenses/mp4-muxer-MIT.txt"));
  return d;
}

const run = (d: string) =>
  spawnSync(process.execPath, [join(app, "scripts/check-dist.mjs"), d], { encoding: "utf8" });

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("check-dist", () => {
  it("a clean fixture dist passes: 10 canvas + 4 UI woff2, MC UI Sans only, licences present", () => {
    const r = run(fixture());
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("canvas set 10 woff2");
    expect(r.stdout).toContain("ui set 4 woff2");
  });
  it("red: a UI face aliased to the canvas family", () => {
    const r = run(fixture({ alias: "Instrument Sans" }));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('declares canvas family "Instrument Sans"');
  });
  it("red: a fifth UI file (not pinned)", () => {
    const r = run(fixture({ extraUi: true }));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("not byte-identical to a pinned font");
  });
  it("red: an external font URL in built CSS", () => {
    const r = run(fixture({ externalUrl: true }));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("absolute url() in built CSS: https://example.com/x.woff2");
  });
  it("red: a muxer MIT text missing from dist", () => {
    const r = run(fixture({ dropMit: true }));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("missing licenses/mp4-muxer-MIT.txt");
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// MC-D-015 (roles 6 + 7, S8): the UI face is Instrument Sans 400/600 under its own alias, pinned like the canvas faces,
// never in the boot gate, never named by a canvas font string.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CANVAS_FACES } from "../engine/fonts";
import CANVAS_PINS from "../engine/fonts.sha256.json";
import UI_PINS from "./ui-fonts.sha256.json";

const app = resolve(import.meta.dirname, "../..");
const css = readFileSync(join(app, "src/ui/ui-fonts.css"), "utf8");
const faces = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => m[1]!);

describe("UI face (MC UI Sans)", () => {
  it("the four UI files match their pinned sha256 and the package is exactly 5.3.0", () => {
    expect(Object.keys(UI_PINS)).toHaveLength(4);
    for (const [rel, want] of Object.entries(UI_PINS)) {
      const got = createHash("sha256")
        .update(readFileSync(join(app, "node_modules", rel)))
        .digest("hex");
      expect(got, rel).toBe(want);
    }
    const pkg = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
    expect(pkg.dependencies["@fontsource/instrument-sans"]).toBe("5.3.0");
  });

  it("every @font-face is MC UI Sans, swap, ranged, and points at a pinned file (400/600 UI, 700 = the canvas file)", () => {
    expect(faces).toHaveLength(6);
    const files = new Set<string>();
    for (const f of faces) {
      expect(f).toMatch(/font-family:\s*"MC UI Sans";/);
      expect(f).toMatch(/font-display:\s*swap;/);
      expect(f).toMatch(/unicode-range:\s*U\+/);
      const src = /url\("([^"]+)"\)/.exec(f)![1]!;
      expect(src).not.toMatch(/^[a-z]+:|^\/\//); // same-origin module path, never a host
      files.add(src);
    }
    const ui = [...files].filter((f) => !f.includes("-700-"));
    const reused = [...files].filter((f) => f.includes("-700-"));
    expect(ui.sort()).toEqual(Object.keys(UI_PINS).sort());
    for (const f of reused) expect(Object.keys(CANVAS_PINS)).toContain(f);
  });

  it("the boot gate is exactly the ten canvas files and names no UI alias", () => {
    const gated = CANVAS_FACES.flatMap((f) => f.sources.map((s) => s.file));
    expect(gated.sort()).toEqual(Object.keys(CANVAS_PINS).sort());
    expect(CANVAS_FACES.map((f) => f.family)).not.toContain("MC UI Sans");
  });

  it("no canvas font string references the UI alias", () => {
    const dir = join(app, "src/engine");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts")))
      expect(readFileSync(join(dir, f), "utf8"), f).not.toContain("MC UI Sans");
  });
});

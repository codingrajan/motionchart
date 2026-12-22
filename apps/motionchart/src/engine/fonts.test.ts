// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CANVAS_FACES, FontGateError, fontGate } from "./fonts";
import PINNED_FONT_SHA256 from "./fonts.sha256.json";

type Face = { family: string; status: string; load(): Promise<Face> };

function fakeEnv(fail?: string) {
  const added: Face[] = [];
  class FakeFontFace implements Face {
    status = "unloaded";
    constructor(
      public family: string,
      public source: string,
      public descriptors: FontFaceDescriptors,
    ) {}
    async load() {
      if (this.source.includes(fail ?? "\u0000")) {
        this.status = "error";
        throw new Error(`network error for ${this.source}`);
      }
      this.status = "loaded";
      return this;
    }
  }
  const fonts = {
    add: (f: Face) => added.push(f),
    check: (font: string) =>
      added.some((f) => f.status === "loaded" && font.includes(`"${f.family}"`)),
    ready: Promise.resolve(),
  };
  return { added, fonts, FontFaceCtor: FakeFontFace };
}

describe("font gate (D-018: fonts gate frame 0)", () => {
  it("names the 03 canvas faces drawn by the bar race, latin + latin-ext", () => {
    expect(CANVAS_FACES.map((f) => `${f.family} ${f.weight}`)).toEqual([
      "Archivo Narrow 700",
      "Archivo 500",
      "Archivo 400",
      "IBM Plex Mono 400",
      "Instrument Sans 700",
    ]);
    for (const f of CANVAS_FACES)
      expect(f.sources.map((s) => s.subset)).toEqual(["latin", "latin-ext"]);
  });

  it("resolves only after every face loaded and document.fonts.check passes", async () => {
    const env = fakeEnv();
    await fontGate(env.fonts as never, env.FontFaceCtor as never);
    expect(env.added.filter((f) => f.status === "loaded")).toHaveLength(10);
  });

  it("rejects with FontGateError naming the face when one fails to load", async () => {
    const env = fakeEnv("archivo-narrow-latin-ext");
    await expect(fontGate(env.fonts as never, env.FontFaceCtor as never)).rejects.toThrow(
      FontGateError,
    );
    await expect(fontGate(env.fonts as never, env.FontFaceCtor as never)).rejects.toThrow(
      /Archivo Narrow/,
    );
  });
});

describe("font files are pinned (roles 6 + 7, MC-D-004): an upgrade must be a reviewed golden update", () => {
  // sha256 of the woff2 bytes in @fontsource 5.3.0, recorded when S3 pinned them.
  const PINNED: Record<string, string> = PINNED_FONT_SHA256;
  it("every face file matches its recorded sha256", () => {
    const got: Record<string, string> = {};
    for (const f of CANVAS_FACES) {
      for (const s of f.sources) {
        const rel = s.file;
        got[rel] = createHash("sha256")
          .update(readFileSync(resolve(__dirname, "../../node_modules", rel)))
          .digest("hex");
      }
    }
    expect(got).toEqual(PINNED);
  });
  it("the font packages are pinned to an exact version", () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, "../../package.json"), "utf8"));
    for (const name of [
      "@fontsource/archivo",
      "@fontsource/archivo-narrow",
      "@fontsource/ibm-plex-mono",
    ]) {
      expect(pkg.dependencies[name]).toBe("5.3.0");
    }
  });
});

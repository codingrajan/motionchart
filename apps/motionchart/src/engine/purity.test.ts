// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// D-018: the engine is pure. Clock and unseeded randomness never appear in engine source; use the
// seeded PRNG (prng.ts) where variation is a feature. Scans text, so a comment naming them fails too.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const dir = __dirname;
const BANNED = [/Date\.now/, /Math\.random/, /performance\.now/, /new Date\(/];

describe("engine purity", () => {
  const files = readdirSync(dir).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f));
  it("scans the engine sources", () => {
    expect(files).toContain("timeline.ts");
    expect(files).toContain("render.ts");
  });
  for (const f of files) {
    it(`${f} has no clock or unseeded randomness`, () => {
      const src = readFileSync(resolve(dir, f), "utf8");
      expect(BANNED.filter((re) => re.test(src)).map(String)).toEqual([]);
    });
  }
});

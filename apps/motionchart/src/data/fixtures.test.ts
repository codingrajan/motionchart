// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Tie-out and shape checks for fixtures/motionchart (S0). The bar-race CSV must equal what the
// generator derives from BAR_RACE_FIXTURE; the messy CSV must keep every defect S4's parser is
// specified against — a "cleaned" fixture would let S4 pass without handling them.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE, barRaceToCsv } from "./barRace";

const dir = resolve(__dirname, "../../../../fixtures/motionchart");
const read = (f: string) => readFileSync(resolve(dir, f), "utf8");

describe("fixtures/motionchart", () => {
  it("bar-race.csv ties out to BAR_RACE_FIXTURE", () => {
    expect(read("bar-race.csv")).toBe(barRaceToCsv(BAR_RACE_FIXTURE));
  });

  it("bar-race.csv is wide: a header of period plus ten series, then twenty rows", () => {
    const lines = read("bar-race.csv").trimEnd().split("\n");
    expect(lines[0]!.split(",")).toHaveLength(11);
    expect(lines).toHaveLength(21);
  });

  describe("messy.csv keeps every defect S4 must handle", () => {
    const raw = read("messy.csv");
    const rows = raw.replace(/^﻿/, "").split(/\r?\n/);

    it("starts with a UTF-8 BOM and uses CRLF line endings", () => {
      expect(raw.charCodeAt(0)).toBe(0xfeff);
      expect(raw).toContain("\r\n");
    });
    it("carries ₹ values in Indian digit grouping", () => {
      expect(raw).toMatch(/₹\s?\d{1,2},\d{2},\d{3}/);
    });
    it("mixes at least three date formats", () => {
      const iso = /\b\d{4}-\d{2}-\d{2}\b/.test(raw);
      const dmy = /\b\d{2}\/\d{2}\/\d{4}\b/.test(raw);
      const mon = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/.test(raw);
      expect([iso, dmy, mon]).toEqual([true, true, true]);
    });
    it("has a quoted field containing a comma", () => {
      expect(raw).toMatch(/"[^"\n]*,[^"\n]*"/);
    });
    it("has a blank row and a missing cell", () => {
      expect(rows.some((r) => r.trim() === "")).toBe(true);
      expect(rows.some((r) => /,,|,\s*$/.test(r) && r.trim() !== "")).toBe(true);
    });
  });

  it("README labels both files SYNTHETIC", () => {
    const readme = read("README.md");
    for (const f of ["bar-race.csv", "messy.csv"]) {
      expect(readme).toMatch(new RegExp(`${f.replace(".", "\\.")}[^\\n]*SYNTHETIC`));
    }
  });
});

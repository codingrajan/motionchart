// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { tabularLayout } from "./tabular";

// Proportional fake: "1" is narrow, "0" wide, punctuation narrower still.
const W: Record<string, number> = {
  "0": 10,
  "1": 6,
  "2": 9,
  "3": 9,
  "4": 10,
  "5": 9,
  "6": 9,
  "7": 8,
  "8": 10,
  "9": 9,
  ".": 4,
  ",": 4,
  "₹": 11,
};
const measure = (s: string) => [...s].reduce((a, c) => a + (W[c] ?? 12), 0);

describe("tabularLayout (canvas has no font-variant-numeric)", () => {
  it("every digit occupies one cell = the widest digit advance", () => {
    const l = tabularLayout("111", measure);
    expect(l.width).toBe(30);
    expect(tabularLayout("000", measure).width).toBe(30);
  });
  it("centres a narrow digit in its cell", () => {
    const l = tabularLayout("1", measure);
    expect(l.glyphs).toEqual([{ ch: "1", x: 2 }]);
  });
  it("non-digits keep their own advance", () => {
    const l = tabularLayout("₹1,0.5", measure);
    expect(l.glyphs.map((g) => g.x)).toEqual([0, 13, 21, 25, 35, 39.5]);
    expect(l.width).toBe(11 + 10 + 4 + 10 + 4 + 10);
  });
  it("values of equal digit count have equal width, so a rolling value never jitters", () => {
    expect(tabularLayout("118.4", measure).width).toBe(tabularLayout("905.0", measure).width);
  });
});

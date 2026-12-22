// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { contrast, ledger, luminance } from "./contrast";

describe("WCAG 2 contrast", () => {
  it("reference values", () => {
    expect(contrast("#FFFFFF", "#000000")).toBeCloseTo(21, 6);
    expect(contrast("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
    expect(luminance("#FFFFFF")).toBeCloseTo(1, 9);
    expect(contrast("#123456", "#123456")).toBe(1);
  });
  it("is symmetric", () => {
    expect(contrast("#84D2FF", "#0B0B0E")).toBe(contrast("#0B0B0E", "#84D2FF"));
  });
});

describe("palette ledger", () => {
  const p = [
    { name: "a", hex: "#FFFFFF" },
    { name: "b", hex: "#000000" },
    { name: "c", hex: "#FEFEFE" },
  ];
  it("reports every pair and the worst one, and every member vs the ground", () => {
    const l = ledger(p, "#000000");
    expect(l.pairs).toHaveLength(3);
    expect(l.worstPair.names).toEqual(["a", "c"]);
    expect(l.worstPair.ratio).toBeCloseTo(1.01, 2);
    expect(l.worstGround.name).toBe("b");
    expect(l.worstGround.ratio).toBe(1);
  });
});

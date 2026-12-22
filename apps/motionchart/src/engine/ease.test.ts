// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { parseEase } from "./ease";

describe("parseEase", () => {
  it("none is linear", () => {
    for (const p of [0, 0.1, 0.5, 0.9, 1]) expect(parseEase("none")(p)).toBe(p);
  });

  it.each([1, 2, 3, 4])("power%i.inOut runs 0 to 1, rises throughout and mirrors at 0.5", (n) => {
    const ease = parseEase(`power${n}.inOut`);
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
    expect(ease(0.25)).toBeCloseTo(0.5 ** (n + 2), 12);
    let prev = 0;
    for (let i = 1; i <= 1000; i++) {
      const v = ease(i / 1000);
      expect(v).toBeGreaterThan(prev);
      expect(v + ease(1 - i / 1000)).toBeCloseTo(1, 12);
      prev = v;
    }
  });

  it("refuses a name it does not know", () => {
    expect(() => parseEase("bounce.out")).toThrow(/unknown ease/);
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { frameCount, frameTime, frameTimestampUs } from "./frames";

describe("frame math", () => {
  it("60 s at 30 fps is 1800 frames", () => {
    expect(frameCount(60, 30)).toBe(1800);
  });

  it("frame n sits at t = n / fps (frame 900 at 30 fps is 30 s)", () => {
    expect(frameTime(900, 30)).toBe(30);
    expect(frameTime(0, 30)).toBe(0);
  });

  it("timestamps are integer microseconds, rounded, monotonic", () => {
    expect(frameTimestampUs(1, 30)).toBe(33333);
    expect(frameTimestampUs(2, 30)).toBe(66667);
    expect(frameTimestampUs(1799, 30)).toBe(59966667);
    for (let n = 1; n < 1800; n++) {
      expect(frameTimestampUs(n, 30)).toBeGreaterThan(frameTimestampUs(n - 1, 30));
    }
  });

  it("frame count rounds a non-integer product and refuses a non-positive fps", () => {
    expect(frameCount(10, 23.976)).toBe(240);
    expect(() => frameCount(10, 0)).toThrow();
  });
});

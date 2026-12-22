// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { GOLDEN_FPS, goldenPoints } from "./goldenPoints";

describe("golden points", () => {
  it("covers 23.976 (24000/1001) and 30 fps", () => {
    expect(GOLDEN_FPS).toEqual([24000 / 1001, 30]);
  });
  it("t0 is frame 0, mid is floor(total/2), end is the last frame", () => {
    expect(goldenPoints(60, 30)).toEqual({ t0: 0, mid: 900, end: 1799 });
    expect(goldenPoints(60, 24000 / 1001)).toEqual({ t0: 0, mid: 719, end: 1438 });
  });
});

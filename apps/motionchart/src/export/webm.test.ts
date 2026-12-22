// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { muxerVideoOptions } from "./webm";

describe("muxerVideoOptions", () => {
  it("declares V_VP9 with size, frame rate and the alpha flag", () => {
    expect(muxerVideoOptions({ width: 1920, height: 1080, fps: 30, alpha: true })).toEqual({
      codec: "V_VP9",
      width: 1920,
      height: 1080,
      frameRate: 30,
      alpha: true,
    });
  });
  it("does not declare alpha on an opaque file", () => {
    expect(muxerVideoOptions({ width: 1920, height: 1080, fps: 30, alpha: false }).alpha).toBe(
      false,
    );
  });
});

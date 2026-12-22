// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { buildEncoderConfig, vp9CodecString } from "./encoder";

describe("vp9CodecString (level derived from resolution x fps)", () => {
  it("1080p30 is level 4.0", () => {
    expect(vp9CodecString(1920, 1080, 30)).toBe("vp09.00.40.08");
  });
  it("1080p60 is level 4.1", () => {
    expect(vp9CodecString(1920, 1080, 60)).toBe("vp09.00.41.08");
  });
  it("2160p30 is level 5.0", () => {
    expect(vp9CodecString(3840, 2160, 30)).toBe("vp09.00.50.08");
  });
  it("720p30 is level 3.1", () => {
    expect(vp9CodecString(1280, 720, 30)).toBe("vp09.00.31.08");
  });
});

describe("buildEncoderConfig", () => {
  it("asks for alpha keep when transparent, discard when opaque", () => {
    const base = { width: 1920, height: 1080, fps: 30, bitrate: 2_000_000 };
    expect(buildEncoderConfig({ ...base, alpha: true }).alpha).toBe("keep");
    expect(buildEncoderConfig({ ...base, alpha: false }).alpha).toBe("discard");
  });
  it("carries size, framerate, bitrate and the derived codec", () => {
    const c = buildEncoderConfig({
      width: 1920,
      height: 1080,
      fps: 30,
      bitrate: 2_000_000,
      alpha: true,
    });
    expect(c).toMatchObject({
      codec: "vp09.00.40.08",
      width: 1920,
      height: 1080,
      framerate: 30,
      bitrate: 2_000_000,
    });
  });
});

describe("quality → bitrate and size estimate (04 §4: the quality control drives both; PNG is lossless, inert)", () => {
  it("bits per pixel per frame: draft 0.03, standard 0.1, high 0.2 — 1080p30 standard ≈ 6.2 Mbps", async () => {
    const { bitrateFor } = await import("./encoder");
    expect(bitrateFor("standard", 1920, 1080, 30)).toBe(6_220_800);
    expect(bitrateFor("draft", 1920, 1080, 30)).toBe(1_866_240);
    expect(bitrateFor("high", 3840, 2160, 30)).toBe(49_766_400);
  });
  it("the video size estimate is the VBR ceiling: bitrate × duration / 8", async () => {
    const { videoSizeCeiling } = await import("./encoder");
    expect(videoSizeCeiling(6_220_800, 60)).toBe(46_656_000);
  });
});

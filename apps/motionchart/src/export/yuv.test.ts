// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { i420ToRgb, rgbaToI420 } from "./yuv";

// One 2×2 block of a single colour → [Y, U, V] of its first pixel. Expected values worked by hand from
// BT.709 (Kr .2126, Kb .0722): Y' = Kr R' + Kg G' + Kb B'; Cb = (B'−Y')/1.8556; Cr = (R'−Y')/1.5748.
function yuvOf(rgb: [number, number, number], range: "full" | "limited") {
  const px = new Uint8ClampedArray(16);
  for (let i = 0; i < 4; i++) px.set([...rgb, 255], i * 4);
  const out = rgbaToI420(px, 2, 2, range);
  return [out[0], out[4], out[5]];
}

describe("rgbaToI420 — BT.709", () => {
  it("full range: white 255/128/128, black 0/128/128, red 54/99/255", () => {
    expect(yuvOf([255, 255, 255], "full")).toEqual([255, 128, 128]);
    expect(yuvOf([0, 0, 0], "full")).toEqual([0, 128, 128]);
    expect(yuvOf([255, 0, 0], "full")).toEqual([54, 99, 255]);
  });
  it("limited range: white 235/128/128, black 16/128/128, red 63/102/240", () => {
    expect(yuvOf([255, 255, 255], "limited")).toEqual([235, 128, 128]);
    expect(yuvOf([0, 0, 0], "limited")).toEqual([16, 128, 128]);
    expect(yuvOf([255, 0, 0], "limited")).toEqual([63, 102, 240]);
  });
  it("is BT.709, not BT.601: pure green's luma is 182 (709), not 150 (601)", () => {
    expect(yuvOf([0, 255, 0], "full")[0]).toBe(182);
  });
  it("chroma is the 2×2 average (4:2:0): two red + two blue → Cb 177, Cr 186 (full range)", () => {
    // red Cb −0.114572, blue Cb +0.5 → mean 0.192714 → 128 + 255·0.192714 = 177.1
    // red Cr +0.5, blue Cr −0.045847 → mean 0.227076 → 128 + 255·0.227076 = 185.9
    const px = new Uint8ClampedArray(16);
    px.set([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255]);
    const out = rgbaToI420(px, 2, 2, "full");
    expect(out.length).toBe(6);
    expect([out[4], out[5]]).toEqual([177, 186]);
  });
  it("round-trips the palette and the grounds within ±2 per channel (8-bit rounding)", () => {
    for (const range of ["full", "limited"] as const) {
      for (const hex of [
        "#0B0B0E",
        "#F5F4F0",
        "#FBB7A8",
        "#39DFBE",
        "#6551D9",
        "#C12373",
        "#380C98",
        "#ED4E34",
      ]) {
        const n = Number.parseInt(hex.slice(1), 16);
        const rgb: [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        const px = new Uint8ClampedArray(16);
        for (let i = 0; i < 4; i++) px.set([...rgb, 255], i * 4);
        const back = i420ToRgb(rgbaToI420(px, 2, 2, range), 2, 2, range, 0, 0);
        back.forEach((c, i) =>
          expect(Math.abs(c - rgb[i]!), `${range} ${hex} ch${i}`).toBeLessThanOrEqual(2),
        );
      }
    }
  });
  it("rejects odd dimensions (4:2:0 needs even width and height)", () => {
    expect(() => rgbaToI420(new Uint8ClampedArray(12), 3, 1, "full")).toThrow(RangeError);
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { findElement, patchSegmentDuration, readFloat, readUint } from "./ebml";

// A hand-built WebM skeleton: EBML header, Segment { Info { TimestampScale, Duration }, Tracks {
// TrackEntry { Video { Colour { Matrix, Transfer, Primaries, Range } } } } }.
function el(id: number[], body: Uint8Array): Uint8Array {
  const size = body.length;
  const sz = size < 127 ? [0x80 | size] : [0x40 | (size >> 8), size & 255];
  return new Uint8Array([...id, ...sz, ...body]);
}
const cat = (...xs: Uint8Array[]) => new Uint8Array(xs.flatMap((x) => [...x]));
const u = (n: number) => new Uint8Array([n]);
function f64(v: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v);
  return b;
}
const colour = el(
  [0x55, 0xb0],
  cat(
    el([0x55, 0xb1], u(1)),
    el([0x55, 0xba], u(13)),
    el([0x55, 0xbb], u(1)),
    el([0x55, 0xb9], u(2)),
  ),
);
const file = cat(
  el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], new TextEncoder().encode("webm"))),
  el(
    [0x18, 0x53, 0x80, 0x67],
    cat(
      el(
        [0x15, 0x49, 0xa9, 0x66],
        cat(
          el([0x2a, 0xd7, 0xb1], new Uint8Array([0x0f, 0x42, 0x40])),
          el([0x44, 0x89], f64(59966)),
        ),
      ),
      el([0x16, 0x54, 0xae, 0x6b], el([0xae], el([0xe0], colour))),
    ),
  ),
);

describe("EBML reader", () => {
  it("finds nested elements by ID path and reads uints and floats", () => {
    const dur = findElement(file, [0x18538067, 0x1549a966, 0x4489])!;
    expect(readFloat(file, dur)).toBe(59966);
    const scale = findElement(file, [0x18538067, 0x1549a966, 0x2ad7b1])!;
    expect(readUint(file, scale)).toBe(1_000_000);
    const path = [0x18538067, 0x1654ae6b, 0xae, 0xe0, 0x55b0];
    expect(
      [0x55b1, 0x55ba, 0x55bb, 0x55b9].map((id) =>
        readUint(file, findElement(file, [...path, id])!),
      ),
    ).toEqual([1, 13, 1, 2]);
  });
  it("returns null for a missing element", () => {
    expect(findElement(file, [0x18538067, 0x1c53bb6b])).toBeNull();
  });
});

describe("patchSegmentDuration (S1 carry-over: the last frame's duration was dropped)", () => {
  it("rewrites Segment/Info/Duration in place, same length", () => {
    const copy = file.slice();
    patchSegmentDuration(copy, 60000);
    expect(copy.length).toBe(file.length);
    expect(readFloat(copy, findElement(copy, [0x18538067, 0x1549a966, 0x4489])!)).toBe(60000);
  });
});

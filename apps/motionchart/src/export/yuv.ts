// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// RGBA (canvas, sRGB-encoded) → I420 by the BT.709 matrix at a declared range (S6, D-028). The encoder is
// handed frames already in the colour space the container will declare, so the tags describe the data:
// VP9 full range, H.264 limited range. Chroma is the 2×2 mean (4:2:0, centred siting).
export type Range = "full" | "limited";

const KR = 0.2126;
const KB = 0.0722;
const KG = 1 - KR - KB;
const CB = 2 * (1 - KB); // 1.8556
const CR = 2 * (1 - KR); // 1.5748

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

// Fixed-point (×2^16) lookup tables per range: one table lookup per channel per pixel instead of float math.
// Luma tables are pre-scaled by the range; chroma accumulates unscaled Cb/Cr sums per 2×2 block.
const SHIFT = 16;
const ONE = 1 << SHIFT;
const tables = new Map<Range, Int32Array[]>();

function tablesFor(range: Range): Int32Array[] {
  let t = tables.get(range);
  if (t) return t;
  const [yScale, , cScale] = range === "full" ? [255, 0, 255] : [219, 16, 224];
  const mk = (f: (v: number) => number) =>
    Int32Array.from({ length: 256 }, (_, i) => Math.round(f(i / 255) * ONE));
  t = [
    mk((v) => yScale * KR * v),
    mk((v) => yScale * KG * v),
    mk((v) => yScale * KB * v),
    mk((v) => (cScale * -KR * v) / CB),
    mk((v) => (cScale * -KG * v) / CB),
    mk((v) => (cScale * (1 - KB) * v) / CB),
    mk((v) => (cScale * (1 - KR) * v) / CR),
    mk((v) => (cScale * -KG * v) / CR),
    mk((v) => (cScale * -KB * v) / CR),
  ];
  tables.set(range, t);
  return t;
}

const clampFx = (v: number) => {
  const r = (v + (ONE >> 1)) >> SHIFT;
  return r < 0 ? 0 : r > 255 ? 255 : r;
};

export function rgbaToI420(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  range: Range,
): Uint8Array {
  if (width % 2 || height % 2)
    throw new RangeError(`4:2:0 needs even dimensions, got ${width}×${height}`);
  const [yR, yG, yB, uR, uG, uB, vR, vG, vB] = tablesFor(range) as [
    Int32Array,
    Int32Array,
    Int32Array,
    Int32Array,
    Int32Array,
    Int32Array,
    Int32Array,
    Int32Array,
    Int32Array,
  ];
  const yOff = (range === "full" ? 0 : 16) * ONE;
  const cOff = 128 * ONE;
  const out = new Uint8Array((width * height * 3) / 2);
  const uBase = width * height;
  const vBase = uBase + (width * height) / 4;
  const cw = width / 2;
  const row = width * 4;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const p0 = y * row + x * 4;
      const p1 = p0 + 4;
      const p2 = p0 + row;
      const p3 = p2 + 4;
      const r0 = rgba[p0]!;
      const g0 = rgba[p0 + 1]!;
      const b0 = rgba[p0 + 2]!;
      const r1 = rgba[p1]!;
      const g1 = rgba[p1 + 1]!;
      const b1 = rgba[p1 + 2]!;
      const r2 = rgba[p2]!;
      const g2 = rgba[p2 + 1]!;
      const b2 = rgba[p2 + 2]!;
      const r3 = rgba[p3]!;
      const g3 = rgba[p3 + 1]!;
      const b3 = rgba[p3 + 2]!;
      const i0 = y * width + x;
      out[i0] = clampFx(yOff + yR[r0]! + yG[g0]! + yB[b0]!);
      out[i0 + 1] = clampFx(yOff + yR[r1]! + yG[g1]! + yB[b1]!);
      out[i0 + width] = clampFx(yOff + yR[r2]! + yG[g2]! + yB[b2]!);
      out[i0 + width + 1] = clampFx(yOff + yR[r3]! + yG[g3]! + yB[b3]!);
      const c = (y >> 1) * cw + (x >> 1);
      const u =
        uR[r0]! +
        uG[g0]! +
        uB[b0]! +
        uR[r1]! +
        uG[g1]! +
        uB[b1]! +
        uR[r2]! +
        uG[g2]! +
        uB[b2]! +
        uR[r3]! +
        uG[g3]! +
        uB[b3]!;
      const v =
        vR[r0]! +
        vG[g0]! +
        vB[b0]! +
        vR[r1]! +
        vG[g1]! +
        vB[b1]! +
        vR[r2]! +
        vG[g2]! +
        vB[b2]! +
        vR[r3]! +
        vG[g3]! +
        vB[b3]!;
      out[uBase + c] = clampFx(cOff + (u >> 2));
      out[vBase + c] = clampFx(cOff + (v >> 2));
    }
  }
  return out;
}

// Inverse, for tests and the decode-back check: the RGB of pixel (x, y).
export function i420ToRgb(
  yuv: Uint8Array,
  width: number,
  height: number,
  range: Range,
  x: number,
  y: number,
): [number, number, number] {
  const [yScale, yOff, cScale] = range === "full" ? [255, 0, 255] : [219, 16, 224];
  const uOff = width * height;
  const vOff = uOff + (width * height) / 4;
  const c = (y >> 1) * (width / 2) + (x >> 1);
  const luma = (yuv[y * width + x]! - yOff) / yScale;
  const cb = (yuv[uOff + c]! - 128) / cScale;
  const cr = (yuv[vOff + c]! - 128) / cScale;
  const r = luma + CR * cr;
  const b = luma + CB * cb;
  const g = (luma - KR * r - KB * b) / KG;
  return [clamp(r * 255), clamp(g * 255), clamp(b * 255)];
}

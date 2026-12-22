// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Seeded PRNG for any engine variation (D-018: no unseeded randomness). mulberry32 — 32-bit state,
// returns floats in [0, 1). The seed lives in the project cfg so a render is reproducible.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

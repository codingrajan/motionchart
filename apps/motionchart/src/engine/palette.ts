// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Default categorical palette for the dark ground, bound to series names (03 §5, MC-D-004 Q2): ten
// distinct hues in two lightness tiers. Luminance, not hue, is what separates two touching bars
// (and what survives 4:2:0 and small screens), so the assignment puts series that sit next to each
// other most often in opposite tiers: a max-cut over the dataset's on-screen adjacency, solved
// exhaustively and tie-broken lexicographically so the same data always gets the same colours.
export const DARK_GROUND = "#0B0B0E";
// Built in OKLCH (S5b, MC-D-010/011): ten hues 36° apart, interleaved between the tiers (A at 32°+72k, B at
// 68°+72k), each at ~92–95% of its in-gamut chroma, lightness solved to the tier's WCAG luminance. Same-tier pairs
// are ≥ 0.08 apart in OKLab (ΔE_OK) on both grounds — tested. MC-E-002 ruling (2026-09-27, P3): grey is reserved for
// an Others bucket and is not one of the ten; the tier-A slot in the yellow family (104°) is a chromatic tint, held
// ≥ 0.08 OKLab from the editor's signal yellow #F2B705 (dark: chroma 0.087 = 50 % of in-gamut, ΔE_OK 0.089 to the
// signal, 0.101 to its nearest tier-mate; light: 90 %, 0.206 / 0.131).
// Tier A order: peach 32°, straw 104°, aqua 176°, blue 248°, lilac 320°
export const LIGHT: readonly string[] = ["#FBB7A8", "#CFCA86", "#39DFBE", "#9BCBFB", "#EEB3FB"];
// Tier B order: ochre 68°, green 140°, teal 212°, violet 284°, magenta 356°
export const DEEP: readonly string[] = ["#925B10", "#28780F", "#127181", "#6551D9", "#C12373"];

// Light ground (S5b): the same ten hue families, re-derived for #F5F4F0 — a mid tier (L ≈ 0.24) and an
// ink tier (L ≈ 0.034), every member ≥ 3:1 against the ground and every mid/ink pair ≥ 3:1 (computed).
export const LIGHT_GROUND = "#F5F4F0";
// same families and order as LIGHT
export const MID: readonly string[] = ["#ED4E34", "#918824", "#239680", "#228ADD", "#C15CD7"];
// same families and order as DEEP
export const INK: readonly string[] = ["#4C2D04", "#103D04", "#053942", "#380C98", "#67073A"];

export type Variant = "dark" | "light";
// A slot binds a series to a hue family (0–4 tier A, 5–9 tier B) independent of the ground; a user
// colour is carried as its hex. colorFor resolves a slot for the ground being drawn.
export type Slot = number | string;

const TIERS: Record<Variant, readonly [readonly string[], readonly string[]]> = {
  dark: [LIGHT, DEEP],
  light: [MID, INK],
};

// The reserved grey (MC-E-002 P3): only an Others bucket wears it (S11 line reveal). ≥ 3:1 on its ground — tested.
export const OTHERS_SLOT = -1;
export const OTHERS_GREY: Record<Variant, string> = { dark: "#8E939B", light: "#7B8089" };

export function colorFor(slot: Slot, variant: Variant): string {
  if (typeof slot === "string") return slot;
  if (slot === OTHERS_SLOT) return OTHERS_GREY[variant];
  const [a, b] = TIERS[variant];
  const k = slot % 5;
  return slot % 10 < 5 ? a[k]! : b[k]!;
}

const EXHAUSTIVE_MAX = 14;

export function assignPalette(
  user: readonly (string | undefined)[],
  adjacency: number[][],
): string[] {
  return assignSlots(user, adjacency).map((s) => colorFor(s, "dark"));
}

export function assignSlots(user: readonly (string | undefined)[], adjacency: number[][]): Slot[] {
  const free = user.flatMap((c, i) => (c ? [] : [i]));
  const m = free.length;
  const nLight = Math.ceil(m / 2);
  const weight = (a: number, b: number) => adjacency[free[a]!]![free[b]!]!;

  let best = -1;
  let bestMask = 0;
  if (m <= EXHAUSTIVE_MAX) {
    for (let mask = 0; mask < 1 << m; mask++) {
      if (popcount(mask) !== nLight) continue;
      let cut = 0;
      for (let a = 0; a < m; a++) {
        for (let b = a + 1; b < m; b++) {
          if (((mask >> a) & 1) !== ((mask >> b) & 1)) cut += weight(a, b);
        }
      }
      if (cut > best) {
        best = cut;
        bestMask = mask;
      }
    }
  } else {
    // Large casts: alternate tiers by on-screen weight (only six rows are ever visible).
    order(
      free.map((_, a) => a),
      m,
      weight,
    ).forEach((a, k) => {
      if (k % 2 === 0) bestMask |= 1 << a;
    });
  }

  const out: Slot[] = user.map((c) => c ?? "");
  const byWeight = order(
    free.map((_, a) => a),
    m,
    weight,
  );
  let l = 0;
  let d = 0;
  for (const a of byWeight) {
    const tierA = ((bestMask >> a) & 1) === 1;
    // beyond ten series the families repeat (only six rows are ever on screen)
    out[free[a]!] = tierA
      ? (l++ % 5) + Math.floor((l - 1) / 5) * 10
      : 5 + (d++ % 5) + Math.floor((d - 1) / 5) * 10;
  }
  return out;
}

function popcount(x: number): number {
  let c = 0;
  for (let v = x; v; v &= v - 1) c++;
  return c;
}

// Most on-screen first, ties to the earlier series.
function order(ids: number[], m: number, weight: (a: number, b: number) => number): number[] {
  const total = (a: number) => {
    let s = 0;
    for (let b = 0; b < m; b++) if (b !== a) s += weight(a, b);
    return s;
  };
  return [...ids].sort((a, b) => total(b) - total(a) || a - b);
}

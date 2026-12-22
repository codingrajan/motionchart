// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { contrast, oklabDistance } from "./contrast";
import {
  DARK_GROUND,
  DEEP,
  INK,
  LIGHT,
  LIGHT_GROUND,
  MID,
  OTHERS_GREY,
  OTHERS_SLOT,
  assignPalette,
  assignSlots,
  colorFor,
} from "./palette";

const zeros = (n: number) => Array.from({ length: n }, () => new Array<number>(n).fill(0));

describe("default dark-ground palette (MC-D-004)", () => {
  it("ten distinct members: five light, five deep", () => {
    expect(new Set([...LIGHT, ...DEEP]).size).toBe(10);
  });
  it("every member clears 3:1 against the dark ground", () => {
    for (const hex of [...LIGHT, ...DEEP])
      expect(contrast(hex, DARK_GROUND)).toBeGreaterThanOrEqual(3);
  });
  it("every light/deep pair clears 3:1 — the pairs the assignment puts next to each other", () => {
    for (const l of LIGHT) for (const d of DEEP) expect(contrast(l, d)).toBeGreaterThanOrEqual(3);
  });
  it("carries no signal-yellow (the editor's accent never enters the canvas, 03 §2)", () => {
    for (const hex of [...LIGHT, ...DEEP])
      expect(hex.toUpperCase()).not.toMatch(/^#F2B705|^#D9A404/);
  });
});

describe("assignPalette", () => {
  it("puts frequently adjacent series in opposite tiers", () => {
    // chain 0-1-2-3: the best cut alternates.
    const w = zeros(4);
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [2, 3],
    ]) {
      w[a]![b] = 10;
      w[b]![a] = 10;
    }
    const c = assignPalette([undefined, undefined, undefined, undefined], w);
    const tier = c.map((hex) => (LIGHT.includes(hex) ? "L" : "D"));
    expect(tier[0]).not.toBe(tier[1]);
    expect(tier[1]).not.toBe(tier[2]);
    expect(tier[2]).not.toBe(tier[3]);
  });
  it("a user colour always wins and is left out of the solve", () => {
    const c = assignPalette(["#123456", undefined], zeros(2));
    expect(c[0]).toBe("#123456");
    expect([...LIGHT, ...DEEP]).toContain(c[1]);
  });
  it("is deterministic and gives each series a distinct colour up to ten", () => {
    const w = zeros(10).map((row, i) => row.map((_, j) => (i === j ? 0 : (i * 7 + j * 3) % 5)));
    const sym = w.map((row, i) => row.map((_, j) => w[Math.min(i, j)]![Math.max(i, j)]!));
    const a = assignPalette(new Array(10).fill(undefined), sym);
    expect(assignPalette(new Array(10).fill(undefined), sym)).toEqual(a);
    expect(new Set(a).size).toBe(10);
  });
});

describe("light-ground default palette (S5b, D-025/D-042)", () => {
  it("ten distinct members: five mid, five ink; none shared with the dark set", () => {
    expect(new Set([...MID, ...INK]).size).toBe(10);
    for (const h of [...MID, ...INK]) expect([...LIGHT, ...DEEP]).not.toContain(h);
  });
  it("every member clears 3:1 against the light ground", () => {
    for (const hex of [...MID, ...INK])
      expect(contrast(hex, LIGHT_GROUND)).toBeGreaterThanOrEqual(3);
  });
  it("every mid/ink pair clears 3:1 — the pairs the assignment puts next to each other", () => {
    for (const m of MID) for (const i of INK) expect(contrast(m, i)).toBeGreaterThanOrEqual(3);
  });
});

describe("slots bind a series to a hue family across grounds", () => {
  it("the same slot is the same family in both variants (index k in tier A / tier B)", () => {
    const w = [
      [0, 5],
      [5, 0],
    ];
    const slots = assignSlots([undefined, undefined], w);
    const dark = slots.map((s) => colorFor(s, "dark"));
    const light = slots.map((s) => colorFor(s, "light"));
    expect(dark).toEqual(assignPalette([undefined, undefined], w));
    expect(light.map((h) => (MID.includes(h) ? "A" : "B"))).toEqual(
      dark.map((h) => (LIGHT.includes(h) ? "A" : "B")),
    );
  });
  it("a user colour is used as is on either ground", () => {
    const slots = assignSlots(["#123456"], [[0]]);
    expect([colorFor(slots[0]!, "dark"), colorFor(slots[0]!, "light")]).toEqual([
      "#123456",
      "#123456",
    ]);
  });
});

// OKLab (Ottosson) from sRGB hex — the spacing probe measures perceptual distance, not HSV hue, which
// says little about dark, low-chroma inks (S5b role-3 round 2).
function oklab(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => lin(v / 255)) as [
    number,
    number,
    number,
  ];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const dE = (a: string, b: string) => {
  const [p, q] = [oklab(a), oklab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

describe("same-tier members are perceptually apart (ΔE_OK ≥ 0.08; S5b role-3 round 2)", () => {
  for (const [name, tier] of [
    ["dark tier A", LIGHT],
    ["dark tier B", DEEP],
    ["light tier A", MID],
    ["light tier B", INK],
  ] as const) {
    it(`${name}: every pair ≥ 0.08 apart in OKLab`, () => {
      let min = Number.POSITIVE_INFINITY;
      for (let i = 0; i < tier.length; i++)
        for (let j = i + 1; j < tier.length; j++) min = Math.min(min, dE(tier[i]!, tier[j]!));
      expect(min).toBeGreaterThanOrEqual(0.08);
    });
  }
});

// MC-E-002 ruling (P3): grey is reserved for an Others bucket — none of the ten is achromatic — and the yellow-family
// tint clears the editor's signal yellow by the same floor as a tier-mate, on both grounds.
describe("no grey member; the signal yellow is kept clear (MC-E-002 P3)", () => {
  for (const [name, set] of [
    ["dark", [...LIGHT, ...DEEP]],
    ["light", [...MID, ...INK]],
  ] as const) {
    it(`${name}: every member has OKLab chroma ≥ 0.03 and is ≥ 0.08 from #F2B705`, () => {
      for (const h of set) {
        const [, a, b] = oklab(h);
        expect(Math.hypot(a, b), h).toBeGreaterThanOrEqual(0.03);
        expect(dE(h, "#F2B705"), h).toBeGreaterThanOrEqual(0.08);
      }
    });
  }
});

// S11 (MC-D-019): the reserved grey is the Others bucket's, ≥ 3:1 on its ground and ≥ 0.08 OKLab from every member.
describe("Others grey (S11 line reveal)", () => {
  for (const [variant, ground, tiers] of [
    ["dark", DARK_GROUND, [...LIGHT, ...DEEP]],
    ["light", LIGHT_GROUND, [...MID, ...INK]],
  ] as const) {
    it(`${variant}: ≥ 3:1 on ${ground}, and apart from all ten`, () => {
      const grey = colorFor(OTHERS_SLOT, variant);
      expect(grey).toBe(OTHERS_GREY[variant]);
      expect(contrast(grey, ground)).toBeGreaterThanOrEqual(3);
      for (const c of tiers) expect(oklabDistance(grey, c)).toBeGreaterThanOrEqual(0.08);
    });
  }
});

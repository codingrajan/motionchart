// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// WCAG 2.x relative luminance and contrast — the arithmetic behind the palette ledger (D-025/D-028:
// every pair and every member vs the shipped ground is computed, and the worst is reported).
function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface Swatch {
  name: string;
  hex: string;
}

export interface Ledger {
  pairs: { names: [string, string]; ratio: number }[];
  worstPair: { names: [string, string]; ratio: number };
  ground: { name: string; ratio: number }[];
  worstGround: { name: string; ratio: number };
}

export function ledger(palette: readonly Swatch[], groundHex: string): Ledger {
  const pairs: Ledger["pairs"] = [];
  palette.forEach((a, i) => {
    for (const b of palette.slice(i + 1)) {
      pairs.push({ names: [a.name, b.name], ratio: contrast(a.hex, b.hex) });
    }
  });
  const ground = palette.map((s) => ({ name: s.name, ratio: contrast(s.hex, groundHex) }));
  const min = <T extends { ratio: number }>(xs: T[]) =>
    xs.reduce((m, x) => (x.ratio < m.ratio ? x : m));
  return { pairs, worstPair: min(pairs), ground, worstGround: min(ground) };
}

// OKLab (Ottosson) distance between two sRGB hex colours — the unit of the amended §5 same-tier rule (MC-E-002 ruling).
export function oklabDistance(a: string, b: string): number {
  const lab = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16);
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => lin(v / 255)) as [
      number,
      number,
      number,
    ];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
}

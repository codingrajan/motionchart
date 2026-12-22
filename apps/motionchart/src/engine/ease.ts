// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// The only curves the engine uses: "none" (linear) and symmetric power easing. powerN.inOut is a polynomial of degree N + 1,
// mirrored around the midpoint. Pure and deterministic, so preview and export agree frame for frame.
const NAME = /^power([1-4])\.inOut$/;

export function parseEase(name: string): (p: number) => number {
  if (name === "none") return (p) => p;
  const m = NAME.exec(name);
  if (!m) throw new Error(`unknown ease "${name}" (expected none, power1.inOut … power4.inOut)`);
  const degree = Number(m[1]) + 1;
  return (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    return p < 0.5 ? (p * 2) ** degree / 2 : 1 - ((1 - p) * 2) ** degree / 2;
  };
}

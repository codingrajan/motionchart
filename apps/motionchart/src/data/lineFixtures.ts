// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import type { BarRaceData } from "./barRace";

// SYNTHETIC fixture for the S11 line reveal (role 3's "real data converges", MC-D-019). It has 8 series over 13 periods.
// Five series wobble inside ±6 % of 100 and cross each other repeatedly. The three smallest sit near 33 each, so Others
// sums to about 100 and lands inside the same bunch — the case in which labels stack and swap. The values come from a
// closed-form formula and mean nothing.
const PERIODS = Array.from({ length: 13 }, (_, p) => String(2013 + p));

export const LINE_BUNCHED_FIXTURE: BarRaceData = {
  title: "Synthetic converging lines",
  subtitle: "arbitrary units · 2013–2025 · synthetic data",
  source: "SYNTHETIC · MOTIONCHART S11 FIXTURE",
  periods: PERIODS,
  series: Array.from({ length: 8 }, (_, s) => ({
    name: `Series ${String.fromCharCode(65 + s)}`,
    values: PERIODS.map((_, p) => {
      const base = s < 5 ? 100 + 0.4 * p : 33 + 0.12 * p;
      const amp = s < 5 ? 1 : 0.33;
      const v =
        base + amp * (3.2 * Math.sin(0.5 * p + 1.3 * s) + 1.2 * Math.sin(1.1 * p + 0.6 * s));
      return Math.round(v * 10) / 10;
    }),
  })),
};

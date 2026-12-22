// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Series registry (04 §2): series name → colour, kept across re-pastes so a series keeps its colour
// when data is edited, rows are added, or other series come and go (the palette solver otherwise
// re-assigns from adjacency every time — MC-D-004 Q2's tripwire). Names removed from the data stay
// registered, so re-adding one restores its colour. Rename handling is S14's.
import type { BarRaceData } from "./barRace";

export type Registry = Readonly<Record<string, string>>;

export function pinColors(data: BarRaceData, reg: Registry): BarRaceData {
  return {
    ...data,
    series: data.series.map((s) => ({ ...s, color: s.color ?? reg[s.name.trim()] })),
  };
}

export function recordColors(
  reg: Registry,
  names: readonly string[],
  colors: readonly string[],
): Registry {
  const next: Record<string, string> = { ...reg };
  names.forEach((n, i) => {
    next[n.trim()] ??= colors[i]!;
  });
  return next;
}

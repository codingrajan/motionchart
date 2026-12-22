// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE } from "./barRace";

describe("synthetic bar-race fixture", () => {
  it("is 10 series x 20 periods of positive finite values", () => {
    expect(BAR_RACE_FIXTURE.series).toHaveLength(10);
    expect(BAR_RACE_FIXTURE.periods).toHaveLength(20);
    for (const s of BAR_RACE_FIXTURE.series) {
      expect(s.values).toHaveLength(20);
      for (const v of s.values) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThan(0);
      }
    }
  });

  it("is labelled synthetic", () => {
    expect(BAR_RACE_FIXTURE.title.toLowerCase()).toContain("synthetic");
  });

  it("contains overtakes (the leader changes at least twice)", () => {
    const leaders = BAR_RACE_FIXTURE.periods.map((_, p) => {
      let best = 0;
      BAR_RACE_FIXTURE.series.forEach((s, i) => {
        if (s.values[p]! > BAR_RACE_FIXTURE.series[best]!.values[p]!) best = i;
      });
      return best;
    });
    const changes = leaders.filter((l, i) => i > 0 && l !== leaders[i - 1]).length;
    expect(changes).toBeGreaterThanOrEqual(2);
  });
});

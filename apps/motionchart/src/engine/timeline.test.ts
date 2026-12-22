// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE } from "../data/barRace";
import { DEFAULT_CFG, buildTimeline, swapDuration } from "./timeline";

const data = BAR_RACE_FIXTURE;
const cfg = DEFAULT_CFG;

describe("buildTimeline", () => {
  it("has the configured duration (60 s)", () => {
    expect(buildTimeline(data, cfg).duration).toBe(60);
  });

  it("is pure: two builds from the same input give the same frame state at every sampled t", () => {
    const a = buildTimeline(data, cfg);
    const b = buildTimeline(data, cfg);
    for (const t of [0, 0.5, 1.5, 7.25, 30, 44.9, 59.5, 60]) {
      expect(a.seek(t)).toEqual(b.seek(t));
    }
  });

  it("seek is order-independent: jumping backwards gives the same state as a fresh seek", () => {
    const a = buildTimeline(data, cfg);
    a.seek(55);
    a.seek(40);
    const back = a.seek(12.3);
    const fresh = buildTimeline(data, cfg).seek(12.3);
    expect(back).toEqual(fresh);
    a.seek(50);
    expect(a.seek(0.5)).toEqual(buildTimeline(data, cfg).seek(0.5));
  });

  it("seek returns a snapshot, not a live reference", () => {
    const tl = buildTimeline(data, cfg);
    const s0 = tl.seek(0);
    const copy = structuredClone(s0);
    tl.seek(45);
    expect(s0).toEqual(copy);
  });

  it("holds the first period at t=0 and the last at t=duration", () => {
    const tl = buildTimeline(data, cfg);
    const first = tl.seek(0);
    const last = tl.seek(60);
    first.bars.forEach((b, i) => {
      expect(b.value).toBeCloseTo(data.series[i]!.values[0]!, 6);
    });
    last.bars.forEach((b, i) => {
      expect(b.value).toBeCloseTo(data.series[i]!.values[19]!, 6);
    });
    expect(first.period).toBe(0);
    expect(last.period).toBe(19);
  });

  it("in the start and end holds ranks are the integer permutation of that period's values", () => {
    const tl = buildTimeline(data, cfg);
    for (const [t, p] of [
      [0.2, 0],
      [59.8, 19],
    ] as const) {
      const s = tl.seek(t);
      const ranks = s.bars.map((b) => b.rank);
      expect([...ranks].sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
      const byRank = [...s.bars].sort((x, y) => x.rank - y.rank);
      for (let i = 1; i < byRank.length; i++) {
        expect(data.series[byRank[i - 1]!.index]!.values[p]!).toBeGreaterThanOrEqual(
          data.series[byRank[i]!.index]!.values[p]!,
        );
      }
    }
  });

  it("between boundaries values interpolate strictly inside the endpoints", () => {
    const tl = buildTimeline(data, cfg);
    const t = (tl.periodTime(3) + tl.periodTime(4)) / 2;
    const s = tl.seek(t);
    s.bars.forEach((b, i) => {
      const lo = Math.min(data.series[i]!.values[3]!, data.series[i]!.values[4]!);
      const hi = Math.max(data.series[i]!.values[3]!, data.series[i]!.values[4]!);
      expect(b.value).toBeGreaterThanOrEqual(lo);
      expect(b.value).toBeLessThanOrEqual(hi);
    });
    expect(s.period).toBeGreaterThan(3);
    expect(s.period).toBeLessThan(4);
  });

  it("rank order follows value order at every sampled instant (swaps are centred on crossings)", () => {
    const tl = buildTimeline(data, cfg);
    const dropped = new Set(tl.droppedCrossings.map((c) => `${c.a}-${c.b}`));
    let checked = 0;
    for (let t = 0; t <= 60; t += 0.05) {
      const s = tl.seek(t);
      for (const a of s.bars) {
        for (const b of s.bars) {
          if (a.index >= b.index || dropped.has(`${a.index}-${b.index}`)) continue;
          if (Math.abs(a.value - b.value) < 1e-9) continue;
          expect(Math.sign(a.rank - b.rank), `t=${t.toFixed(2)} ${a.name}/${b.name}`).toBe(
            -Math.sign(a.value - b.value),
          );
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(40_000);
  });

  it("ranks always sum to 0+1+…+(n−1): positions are a continuous permutation", () => {
    const tl = buildTimeline(data, cfg);
    for (let t = 0; t <= 60; t += 0.137) {
      const sum = tl.seek(t).bars.reduce((a, b) => a + b.rank, 0);
      expect(sum).toBeCloseTo(45, 9);
    }
  });

  it("an isolated swap takes exactly the swap duration, centred on the crossing", () => {
    const two = {
      title: "synthetic",
      periods: ["a", "b"],
      series: [
        { name: "up", values: [0, 10] },
        { name: "down", values: [10, 0] },
      ],
    };
    const c = { ...cfg, duration: 10, holdStart: 1, holdEnd: 1 };
    const tl = buildTimeline(two, c);
    const tc = 5; // linear-symmetric: the curves cross halfway through the one transition
    const r = (t: number) => tl.seek(t).bars[0]!.rank;
    expect(r(tc - c.swap / 2 - 1e-6)).toBe(1);
    expect(r(tc)).toBeCloseTo(0.5, 9);
    expect(r(tc + c.swap / 2 + 1e-6)).toBe(0);
    expect(r(tc - c.swap / 4)).toBeGreaterThan(0.5);
    expect(r(tc - c.swap / 4)).toBeLessThan(1);
  });

  it("a crossing that reverses within the swap duration is dropped (hysteresis, no flutter)", () => {
    // b dips just under a across the middle boundary: two crossings ≈0.02 s apart.
    const flutter = {
      title: "synthetic",
      periods: ["a", "b", "c"],
      series: [
        { name: "a", values: [10, 10, 10] },
        { name: "b", values: [10.5, 9.99, 10.5] },
      ],
    };
    const c = { ...cfg, duration: 3.02, holdStart: 1, holdEnd: 1, valueEase: "none" };
    const tl = buildTimeline(flutter, c);
    for (let t = 0; t <= 3.02; t += 0.01) expect(tl.seek(t).bars[1]!.rank).toBe(0);
    expect(tl.droppedCrossings).toHaveLength(2);
  });

  it("the swap duration is clamped to half the period interval but never under the 400 ms floor", () => {
    expect(swapDuration({ ...cfg, swap: 0.75 }, 3)).toBe(0.75);
    expect(swapDuration({ ...cfg, swap: 0.75 }, 1)).toBe(0.5);
    expect(swapDuration({ ...cfg, swap: 0.75 }, 0.5)).toBe(0.4);
  });

  it("the value scale never lets a bar outrun it and never jumps between frames", () => {
    const tl = buildTimeline(data, cfg);
    let prev = tl.seek(0).scaleMax;
    for (let n = 0; n < 1800; n++) {
      const s = tl.seek(n / 30);
      const leader = Math.max(...s.bars.map((b) => b.value));
      expect(s.scaleMax).toBeGreaterThanOrEqual(leader - 1e-9);
      expect(Math.abs(s.scaleMax - prev) / prev).toBeLessThan(0.02);
      prev = s.scaleMax;
    }
  });

  it("the value scale leads the leader: mid-race the leader's bar is visibly short of the scale", () => {
    const tl = buildTimeline(data, cfg);
    const s = tl.seek(30);
    const leader = Math.max(...s.bars.map((b) => b.value));
    expect(leader / s.scaleMax).toBeLessThan(0.995);
    expect(leader / s.scaleMax).toBeGreaterThan(0.85);
  });

  it("the period label floors a frame-quantised period (the final frame reads the last period)", () => {
    const tl = buildTimeline(data, cfg);
    expect(tl.seek(1799 / 30).periodLabel).toBe("2025");
    expect(tl.seek(tl.periodTime(4) - 0.01).periodLabel).toBe("2009");
    expect(tl.seek(tl.periodTime(4)).periodLabel).toBe("2010");
  });

  it("display precision follows the data (the fixture carries one decimal)", () => {
    expect(buildTimeline(data, cfg).decimals).toBe(1);
    const ints = {
      ...data,
      series: data.series.map((s) => ({ ...s, values: s.values.map(Math.round) })),
    };
    expect(buildTimeline(ints, cfg).decimals).toBe(0);
  });

  it("timeline source uses neither Date.now nor Math.random", () => {
    const src = readFileSync(new URL("./timeline.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/Date\.now|Math\.random|performance\.now/);
  });
});

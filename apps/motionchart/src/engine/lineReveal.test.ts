// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S11 line reveal: the pure build + seek (D-018), to specs/line-reveal.md (MC-D-019).
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE, DOUBLE_CROSS_FIXTURE } from "../data/barRace";
import { LINE_BUNCHED_FIXTURE } from "../data/lineFixtures";
import { frameTime } from "./frames";
import {
  LINE_CFG,
  OTHERS_SLOT,
  buildLineReveal,
  cubicAt,
  monotoneSlopes,
  niceDomain,
} from "./lineReveal";
import { colorFor } from "./palette";
import { DEFAULT_CFG, buildTimeline } from "./timeline";

const slotsOf = (data: typeof BAR_RACE_FIXTURE) => buildTimeline(data, DEFAULT_CFG).slots;
const build = (data = LINE_BUNCHED_FIXTURE, cfg = LINE_CFG) =>
  buildLineReveal(data, cfg, slotsOf(data));

describe("monotone cubic (Fritsch–Carlson)", () => {
  const ys = [10, 20, 20, 5, 30, 31, 12];
  const ms = monotoneSlopes(ys);
  it("passes through every data point", () => {
    for (const [k, y] of ys.entries()) expect(cubicAt(ys, ms, k)).toBeCloseTo(y, 12);
  });
  it("never leaves the range of the two points it joins (no overshoot, no reversal)", () => {
    for (let k = 0; k < ys.length - 1; k++) {
      const lo = Math.min(ys[k]!, ys[k + 1]!);
      const hi = Math.max(ys[k]!, ys[k + 1]!);
      let prev = ys[k]!;
      for (let j = 1; j <= 100; j++) {
        const y = cubicAt(ys, ms, k + j / 100);
        expect(y).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(y).toBeLessThanOrEqual(hi + 1e-9);
        // monotone between the two points in the direction they go
        expect(Math.sign(y - prev) * Math.sign(ys[k + 1]! - ys[k]!)).toBeGreaterThanOrEqual(0);
        prev = y;
      }
    }
  });
  it("is flat across a flat pair", () => {
    for (let j = 0; j <= 10; j++) expect(cubicAt(ys, ms, 1 + j / 10)).toBeCloseTo(20, 12);
  });
});

describe("progress: linear, eased ramps at each end, closed form", () => {
  const lr = build();
  const K = LINE_BUNCHED_FIXTURE.periods.length - 1;
  it("holds 0 through the head hold and K through the tail hold", () => {
    expect(lr.progress(0)).toBe(0);
    expect(lr.progress(LINE_CFG.holdStart)).toBe(0);
    expect(lr.progress(lr.revealEnd)).toBe(K);
    expect(lr.progress(lr.duration)).toBe(K);
    expect(lr.duration - lr.revealEnd).toBeGreaterThanOrEqual(2.5);
  });
  it("is non-decreasing, starts and ends at zero velocity, and is constant-rate between the ramps", () => {
    const h = 1e-4;
    const v = (t: number) => (lr.progress(t + h) - lr.progress(t - h)) / (2 * h);
    for (let t = 0; t < lr.duration; t += 0.01) {
      expect(lr.progress(t + 0.01)).toBeGreaterThanOrEqual(lr.progress(t));
    }
    expect(v(LINE_CFG.holdStart + 1e-3)).toBeLessThan(0.05 * v(lr.duration / 2));
    expect(v(lr.revealEnd - 1e-3)).toBeLessThan(0.05 * v(lr.duration / 2));
    const a = LINE_CFG.holdStart + LINE_CFG.ramp + 0.01;
    const b = lr.revealEnd - LINE_CFG.ramp - 0.01;
    for (let t = a; t < b; t += 0.1) expect(v(t)).toBeCloseTo(v(a), 6);
  });
  it("the three presets' ramps are 0.6 / 0.35 / 1.0 s", async () => {
    const { LINE_RAMPS } = await import("./lineReveal");
    expect(LINE_RAMPS).toEqual({ broadcast: 0.6, snappy: 0.35, documentary: 1.0 });
  });
  it("periodTime inverts progress, and periodFrame is the first frame at or past each period", () => {
    for (let k = 0; k <= K; k++) {
      expect(lr.progress(lr.periodTime(k))).toBeCloseTo(k, 9);
      for (const fps of [23.976, 25, 30, 60]) {
        const n = lr.periodFrame(k, fps);
        expect(lr.progress(frameTime(n, fps))).toBeGreaterThanOrEqual(k - 1e-9);
        if (n > 0) expect(lr.progress(frameTime(n - 1, fps))).toBeLessThan(k);
      }
    }
  });
});

describe("series: at most 6 drawn, Others summed, colours bound by name", () => {
  it("≤ 6 series: all drawn, no Others, ascending final value (top drawn last)", () => {
    const lr = build(DOUBLE_CROSS_FIXTURE);
    expect(lr.series.map((s) => s.name)).toEqual([
      "Series F",
      "Series E",
      "Series D",
      "Series B",
      "Series A",
      "Series C",
    ]);
    expect(lr.series.every((s) => s.others === 0)).toBe(true);
  });
  it("> 6 series: the top 5 by final value, then Others (n) as their sum, drawn first", () => {
    const lr = build();
    expect(lr.series).toHaveLength(6);
    const others = lr.series[0]!;
    expect(others.name).toBe("Others (3)");
    expect(others.others).toBe(3);
    expect(others.slot).toBe(OTHERS_SLOT);
    const rest = LINE_BUNCHED_FIXTURE.series.filter(
      (s) => !lr.series.some((d) => d.name === s.name),
    );
    expect(rest).toHaveLength(3);
    for (let p = 0; p < LINE_BUNCHED_FIXTURE.periods.length; p++) {
      expect(others.values[p]).toBeCloseTo(
        rest.reduce((a, s) => a + s.values[p]!, 0),
        9,
      );
    }
    const finals = lr.series.slice(1).map((s) => s.values.at(-1)!);
    expect(finals).toEqual([...finals].sort((a, b) => a - b));
  });
  it("each drawn series keeps the colour the bar race gives its name, on both grounds; Others is grey", () => {
    const slots = slotsOf(BAR_RACE_FIXTURE);
    const lr = buildLineReveal(BAR_RACE_FIXTURE, LINE_CFG, slots);
    for (const variant of ["dark", "light"] as const) {
      const colors = lr.colorsFor(variant);
      for (const [k, s] of lr.series.entries()) {
        if (s.others) {
          expect(colors[k]).toBe(colorFor(OTHERS_SLOT, variant));
          continue;
        }
        const i = BAR_RACE_FIXTURE.series.findIndex((x) => x.name === s.name);
        expect(colors[k]).toBe(colorFor(slots[i]!, variant));
      }
    }
  });
});

describe("y domain is set by the named series, never by Others (S11 taste consult, MC-D-021)", () => {
  it("s1: Others (5) sums past every drawn series and runs off-scale; the domain fits the five named lines", () => {
    const lr = buildLineReveal(BAR_RACE_FIXTURE, LINE_CFG, slotsOf(BAR_RACE_FIXTURE));
    const named = lr.series.filter((s) => !s.others).flatMap((s) => s.values);
    const others = lr.series.find((s) => s.others)!.values;
    expect(lr.domain.lo).toBeLessThanOrEqual(Math.min(...named));
    expect(lr.domain.hi).toBeGreaterThanOrEqual(Math.max(...named));
    expect(Math.max(...others)).toBeGreaterThan(lr.domain.hi);
  });
  it("without Others the domain covers every drawn value", () => {
    const lr = buildLineReveal(DOUBLE_CROSS_FIXTURE, LINE_CFG, slotsOf(DOUBLE_CROSS_FIXTURE));
    const all = lr.series.flatMap((s) => s.values);
    expect(lr.domain.lo).toBeLessThanOrEqual(Math.min(...all));
    expect(lr.domain.hi).toBeGreaterThanOrEqual(Math.max(...all));
  });
});

describe("y domain: fixed, nice, zero by formula", () => {
  it("includes zero when min ≥ 0 and min ≤ 0.3 × max, and not otherwise", () => {
    expect(niceDomain(20, 100).lo).toBe(0);
    expect(niceDomain(40, 100).lo).toBeGreaterThan(0);
    expect(niceDomain(40, 100).zero).toBe(false);
  });
  it("marks a zero line when the data crosses zero", () => {
    const d = niceDomain(-12, 40);
    expect(d.zero).toBe(true);
    expect(d.lo).toBeLessThan(0);
    expect(d.hi).toBeGreaterThanOrEqual(40);
  });
  it("hairlines sit on nice steps inside the domain — two to four of them", () => {
    for (const [lo, hi] of [
      [93.1, 108.4],
      [0, 1],
      [-5, 5],
      [1234, 98765],
    ] as const) {
      const d = niceDomain(lo, hi);
      expect(d.lo).toBeLessThanOrEqual(lo);
      expect(d.hi).toBeGreaterThanOrEqual(hi);
      expect(d.ticks.length).toBeGreaterThanOrEqual(2);
      expect(d.ticks.length).toBeLessThanOrEqual(4);
      for (const t of d.ticks) {
        expect(t).toBeGreaterThan(d.lo);
        expect(t).toBeLessThanOrEqual(d.hi);
        expect(Math.abs(t / d.step - Math.round(t / d.step))).toBeLessThan(1e-9);
      }
    }
  });
});

describe("seek: pure, values land on the data, rank model", () => {
  const lr = build();
  const K = LINE_BUNCHED_FIXTURE.periods.length - 1;
  it("is pure: the same t gives the same state whatever was seeked before", () => {
    const a = JSON.stringify(lr.seek(7.3));
    lr.seek(1);
    lr.seek(19);
    expect(JSON.stringify(lr.seek(7.3))).toBe(a);
  });
  it("the dot rides the cubic; the rolling value is linear and exactly the data at each period frame", () => {
    for (let k = 0; k <= K; k++) {
      for (const fps of [23.976, 30, 60]) {
        const f = lr.seek(frameTime(lr.periodFrame(k, fps), fps));
        for (const [j, l] of f.lines.entries()) expect(l.value).toBe(lr.series[j]!.values[k]);
      }
    }
    const f = lr.seek(9.1);
    for (const [j, l] of f.lines.entries()) {
      const s = lr.series[j]!;
      expect(l.y).toBeCloseTo(cubicAt(s.values, monotoneSlopes(s.values), f.p), 9);
      const k = Math.min(Math.floor(f.p), K - 1);
      const [a, b] = [s.values[k]!, s.values[k + 1]!];
      expect(l.value).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-9);
      expect(l.value).toBeLessThanOrEqual(Math.max(a, b) + 1e-9);
    }
  });
  it("the bunched fixture has ≥ 8 kept crossings among the drawn lines (law 6)", () => {
    console.log(
      `LINE_CROSSINGS kept=${lr.crossings.length} dropped=${lr.droppedCrossings.length} ${lr.crossings
        .map((c) => `${c.a}/${c.b}@${c.t.toFixed(3)}`)
        .join(" ")}`,
    );
    expect(lr.crossings.length).toBeGreaterThanOrEqual(8);
  });
  it("rank is a permutation when nothing swaps, and agrees with the printed values' order outside swaps", () => {
    // a swap runs for `swap` seconds centred on its crossing, clamped to finish by the end of the reveal
    const swapping = (t: number) =>
      lr.crossings.some((c) => {
        const start = Math.min(
          Math.max(c.t - LINE_CFG.swap / 2, LINE_CFG.holdStart),
          lr.revealEnd - LINE_CFG.swap,
        );
        return t > start - 1e-6 && t < start + LINE_CFG.swap + 1e-6;
      });
    let checked = 0;
    for (let t = 0; t <= lr.duration; t += 1 / 30) {
      if (swapping(t)) continue;
      const f = lr.seek(t);
      const ranks = f.lines.map((l) => l.rank);
      expect([...ranks].sort((a, b) => a - b)).toEqual(ranks.map((_, i) => i));
      // larger printed value ⇒ smaller rank, except pairs whose crossings hysteresis dropped (gap < 1 % of the range)
      for (const la of f.lines) {
        for (const lb of f.lines) {
          if (la.value - lb.value > 0.01 * (lr.domain.hi - lr.domain.lo))
            expect(la.rank).toBeLessThan(lb.rank);
        }
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
  });
  it("hysteresis: a pair that never parts by 1 % of the range between two crossings swaps neither", () => {
    const data = {
      title: "hysteresis",
      periods: ["1", "2", "3", "4", "5", "6"],
      series: [
        { name: "Flat", values: [50, 50, 50, 50, 50, 50] },
        { name: "Wobble", values: [49.8, 50.3, 49.8, 49.8, 49.8, 49.8] },
        { name: "Top", values: [100, 100, 100, 100, 100, 100] },
        { name: "Floor", values: [0, 0, 0, 0, 0, 0] },
      ],
    };
    const h = buildLineReveal(data, LINE_CFG, slotsOf(data));
    expect(h.droppedCrossings).toHaveLength(2);
    expect(h.crossings).toHaveLength(0);
    const wobble = h.series.findIndex((s) => s.name === "Wobble");
    for (let t = 0; t <= h.duration; t += 0.1) {
      expect(h.seek(t).lines[wobble]!.rank).toBe(2); // below Flat throughout
    }
  });
  it("hysteresis: two crossings inside one swap duration are both dropped, however far the lines part", () => {
    const data = {
      title: "fast",
      periods: ["1", "2", "3", "4"],
      series: [
        { name: "Flat", values: [50, 50, 50, 50] },
        { name: "Spike", values: [40, 80, 40, 40] },
      ],
    };
    // 4 s clip, 0.5 s reveal per period: the spike is above Flat for well under 0.4 s
    const cfg = { ...LINE_CFG, duration: 4, holdStart: 1, holdEnd: 2.5, ramp: 0.1 };
    const h = buildLineReveal(data, cfg, slotsOf(data));
    expect(h.droppedCrossings).toHaveLength(2);
    expect(h.droppedCrossings[1]!.t - h.droppedCrossings[0]!.t).toBeLessThan(cfg.swap);
  });
  it("is motion-free through the tail hold", () => {
    const end = JSON.stringify({ ...lr.seek(lr.revealEnd), t: 0 });
    for (let t = lr.revealEnd; t <= lr.duration; t += 0.05) {
      expect(JSON.stringify({ ...lr.seek(t), t: 0 })).toBe(end);
    }
  });
});

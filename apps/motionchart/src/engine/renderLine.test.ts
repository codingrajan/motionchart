// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S11 line reveal: every-frame probes on the pure layout (specs/line-reveal.md §7, MC-D-019). Each probe has a seeded red
// (evidence/s11/mutations.md). The layout is measured with the recording context's stand-in metrics (0.55 em a
// character), so the probes are platform-independent; the pixel layer is e2e/golden.spec.ts.
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE, type BarRaceData, DOUBLE_CROSS_FIXTURE } from "../data/barRace";
import { LINE_BUNCHED_FIXTURE } from "../data/lineFixtures";
import { frameCount, frameTime } from "./frames";
import { LINE_CFG, MAX_LINES, buildLineReveal, cubicAt, monotoneSlopes } from "./lineReveal";
import { LABEL_CLEAR, type LineLayout, lineLayout, stubMeasure } from "./renderLine";
import { DEFAULT_CFG, buildTimeline } from "./timeline";

const W = 1920;
const H = 1080;
const u = 1; // px per px @1080 at 1080p
const FPS = 30;

const CASES: [string, BarRaceData][] = [
  ["bunched", LINE_BUNCHED_FIXTURE],
  ["s1-10-series", BAR_RACE_FIXTURE],
  ["double-cross", DOUBLE_CROSS_FIXTURE],
];

function frames(data: BarRaceData) {
  const lr = buildLineReveal(data, LINE_CFG, buildTimeline(data, DEFAULT_CFG).slots);
  const out: { n: number; lay: LineLayout; order: number[] }[] = [];
  for (let n = 0; n < frameCount(lr.duration, FPS); n++) {
    const f = lr.seek(frameTime(n, FPS));
    const lay = lineLayout(lr, f, W, H, stubMeasure);
    const order = [...f.lines].sort((a, b) => a.rank - b.rank).map((l) => l.index);
    out.push({ n, lay, order });
  }
  return { lr, out };
}

describe.each(CASES)("line reveal probes — %s @30", (_name, data) => {
  const { lr, out } = frames(data);

  it("(1) the drawn path never shortens: the tip's x is non-decreasing", () => {
    for (let k = 1; k < out.length; k++) {
      expect(out[k]!.lay.tipX).toBeGreaterThanOrEqual(out[k - 1]!.lay.tipX);
    }
  });

  it("(2) each dot sits at its path's tip, on the cubic", () => {
    for (const { lay } of out) {
      for (const d of lay.dots) {
        const s = lr.series[d.index]!;
        const path = lay.paths[d.index]!;
        expect(d.x).toBeCloseTo(path.end[0], 6);
        // an off-scale Others is marked at the plot edge it left through (MC-D-021)
        const clamp = (y: number) => Math.min(Math.max(y, lay.plotY0), lay.plotY1);
        expect(d.y).toBeCloseTo(clamp(path.end[1]), 6);
        expect(d.y).toBeCloseTo(
          clamp(lay.Y(cubicAt(s.values, monotoneSlopes(s.values), lay.p))),
          6,
        );
        expect(d.offscale).toBe(path.end[1] < lay.plotY0 ? -1 : path.end[1] > lay.plotY1 ? 1 : 0);
        if (!s.others) expect(d.offscale).toBe(0);
      }
    }
  });

  it("(3) labels keep ≥ 4 px apart, inside title-safe, above the x labels", () => {
    for (const { n, lay } of out) {
      const ls = [...lay.labels].sort((a, b) => a.cy - b.cy);
      for (let k = 1; k < ls.length; k++) {
        const gap = ls[k]!.cy - lay.half - (ls[k - 1]!.cy + lay.half);
        if (gap < LABEL_CLEAR * u - 1e-6)
          throw new Error(`f${n}: labels ${gap.toFixed(2)} px apart`);
      }
      for (const l of ls) {
        expect(l.right).toBeLessThanOrEqual(W * 0.95 + 1e-6);
        expect(l.cy - lay.half).toBeGreaterThanOrEqual(H * 0.05);
        expect(l.cy + lay.half).toBeLessThan(lay.xLabelTop);
      }
    }
  });

  it("(4) no label y discontinuity > 2 px a frame; an exchange only trades two neighbours' places", () => {
    let worst = 0;
    let exchanges = 0;
    for (let k = 1; k < out.length - 1; k++) {
      const [a, b, c] = [out[k - 1]!, out[k]!, out[k + 1]!];
      const same = (x: number[], y: number[]) => x.every((v, i) => v === y[i]);
      if (!same(a.order, b.order) || !same(b.order, c.order)) {
        if (!same(b.order, c.order)) exchanges++;
        // exchange frames: the stack's slot positions stay continuous, whoever holds them
        const sa = a.lay.labels.map((l) => l.cy).sort((x, y) => x - y);
        const sb = b.lay.labels.map((l) => l.cy).sort((x, y) => x - y);
        const sc = c.lay.labels.map((l) => l.cy).sort((x, y) => x - y);
        for (let i = 0; i < sb.length; i++) {
          const dev = Math.abs(sc[i]! - 2 * sb[i]! + sa[i]!);
          if (dev > 2 * u)
            throw new Error(`f${b.n}: slot ${i} jumps ${dev.toFixed(2)} px in an exchange`);
        }
        continue;
      }
      for (const l of b.lay.labels) {
        const pa = a.lay.labels.find((x) => x.index === l.index)!;
        const pc = c.lay.labels.find((x) => x.index === l.index)!;
        const dev = Math.abs(pc.cy - 2 * l.cy + pa.cy);
        worst = Math.max(worst, dev);
        if (dev > 2 * u) {
          throw new Error(`f${b.n}: ${lr.series[l.index]!.name} label jumps ${dev.toFixed(2)} px`);
        }
      }
    }
    console.log(`LABEL_DISCONTINUITY ${_name} worst=${worst.toFixed(3)}px exchanges=${exchanges}`);
    // law 6: a fixture with kept crossings must drive the exchange branch
    if (lr.crossings.length) expect(exchanges).toBeGreaterThan(0);
  });

  it("(5) at most 6 lines — the 03 §5 number, not the engine's constant (seeded red M5 survived the constant)", () => {
    for (const { lay } of out) expect(lay.paths.length).toBeLessThanOrEqual(6);
    expect(MAX_LINES).toBe(6);
  });

  it("(6) label order is the rank order: text never contradicts the continuous rank", () => {
    for (const { lay, order } of out) {
      const byY = [...lay.labels].sort((a, b) => a.cy - b.cy).map((l) => l.index);
      expect(byY).toEqual(order);
    }
  });

  it("(10) text order never contradicts the printed values (outside the 1 % hysteresis band)", () => {
    const band = 0.01 * (lr.domain.hi - lr.domain.lo);
    for (const { n, lay } of out) {
      const ls = [...lay.labels].sort((a, b) => a.cy - b.cy);
      for (let k = 1; k < ls.length; k++) {
        const up = Number(ls[k - 1]!.valueText);
        const down = Number(ls[k]!.valueText);
        if (down - up > band) {
          throw new Error(
            `f${n}: ${lr.series[ls[k - 1]!.index]!.name} ${up} printed above ${lr.series[ls[k]!.index]!.name} ${down}`,
          );
        }
      }
    }
  });

  it("(7) a leader is drawn exactly when a label sits > 12 px from its dot", () => {
    for (const { lay } of out) {
      for (const l of lay.labels) {
        const d = lay.dots.find((x) => x.index === l.index)!;
        expect(l.leader).toBe(Math.abs(l.cy - d.y) > 12 * u);
      }
    }
  });

  it("(8) the value printed at each period's first frame is that period's data", () => {
    for (let k = 0; k < lr.periods.length; k++) {
      const { lay } = out[lr.periodFrame(k, FPS)]!;
      for (const l of lay.labels) {
        expect(l.valueText).toBe(lr.series[l.index]!.values[k]!.toFixed(lr.decimals));
      }
    }
  });

  it("(9) the label reaches the gutter as the line completes: no x travel after the reveal", () => {
    const end = out.filter(({ n }) => frameTime(n, FPS) >= lr.revealEnd);
    for (const { lay } of end) for (const l of lay.labels) expect(l.x).toBe(lay.gutterX);
  });
});

// Found on the first rendered frames (S11), fixed with these tests.
describe("line reveal layout — found on the first rendered frames", () => {
  const lr = buildLineReveal(
    LINE_BUNCHED_FIXTURE,
    LINE_CFG,
    buildTimeline(LINE_BUNCHED_FIXTURE, DEFAULT_CFG).slots,
  );
  it("decimals come from the source data, not the Others sum's float noise", () => {
    expect(lr.decimals).toBe(1);
  });
  it("values share one column", () => {
    const lay = lineLayout(lr, lr.seek(10), W, H, stubMeasure);
    expect(new Set(lay.labels.map((l) => l.valueX)).size).toBe(1);
  });
  it("x labels: the first, the last, at most 4 between, on one even step", () => {
    // 22 periods: step 5 lands on 2020, one period short of the last — that label is dropped, never crowded (M18)
    for (const periods of [4, 6, 13, 20, 22, 37]) {
      const data = {
        ...LINE_BUNCHED_FIXTURE,
        periods: Array.from({ length: periods }, (_, p) => String(2000 + p)),
        series: LINE_BUNCHED_FIXTURE.series.map((s) => ({
          ...s,
          values: Array.from({ length: periods }, (_, p) => s.values[p % 13]!),
        })),
      };
      const l = buildLineReveal(data, LINE_CFG, buildTimeline(data, DEFAULT_CFG).slots);
      const xs = lineLayout(l, l.seek(0), W, H, stubMeasure).xLabels.map((x) => x.text);
      expect(xs[0]).toBe("2000");
      expect(xs.at(-1)).toBe(String(2000 + periods - 1));
      expect(xs.length).toBeLessThanOrEqual(6);
      const steps = xs.slice(1, -1).map((x, i) => Number(x) - Number(xs[i]));
      expect(new Set(steps).size).toBeLessThanOrEqual(1);
      if (steps.length) {
        expect(Number(xs.at(-1)) - Number(xs.at(-2))).toBeGreaterThanOrEqual(steps[0]! / 2);
      }
    }
  });
});

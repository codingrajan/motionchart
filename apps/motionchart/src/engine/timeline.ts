// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// buildTimeline(data, cfg) → seek(t) → frame state (D-018, 04 §3). Pure: data and cfg are the only
// inputs; seek never depends on what was seeked before. Values are eased between periods with power
// ease functions, evaluated in closed form (no stateful tween), so the rank model can solve for the
// exact moment two values cross.
//
// Rank model (S3, MC-D-004): for every pair (i, j) an indicator "j is above i" eases 0↔1 over the
// swap duration d, centred on each crossing of their values; a crossing that reverses within d is
// dropped (hysteresis), and a swap that starts before the previous one settles retargets from where
// it is. A bar's rank is the sum of its indicators — continuous, identity-preserving, and equal to
// the integer rank whenever nothing is swapping.
import type { BarRaceData } from "../data/barRace";
import { parseEase } from "./ease";
import { type Slot, type Variant, assignSlots, colorFor } from "./palette";

export interface TimelineCfg {
  duration: number;
  holdStart: number;
  holdEnd: number;
  valueEase: string;
  swap: number;
  swapEase: string;
  rows: number;
}

export const DEFAULT_CFG: TimelineCfg = {
  duration: 60,
  holdStart: 1.5,
  holdEnd: 1.5,
  valueEase: "power1.inOut",
  swap: 0.75, // "Broadcast": 18 frames at 23.976
  swapEase: "power2.inOut",
  rows: 6,
};

const SWAP_FLOOR = 0.4;
// Value scale: the domain max looks ahead so the leader visibly grows toward it (MC-D-004 Q7).
const SCALE_STEP = 1 / 120;
const SCALE_LOOKAHEAD = 1.5;
const SCALE_SMOOTH = 0.5;
const EPS = 1e-6;

export interface BarState {
  index: number;
  name: string;
  color: string;
  value: number;
  rank: number;
  // Sign of the rank's motion: −1 rising, 0 settled, +1 falling (draw order for the knockout).
  motion: -1 | 0 | 1;
  // Rank velocity, rank units per second (rule 7, MC-E-004: riser over faller pair by pair in a run of three or more).
  vel: number;
}

export interface FrameState {
  t: number;
  period: number;
  periodLabel: string;
  scaleMax: number;
  bars: BarState[];
}

export interface Crossing {
  a: number;
  b: number;
  t: number;
}

export interface Timeline {
  duration: number;
  decimals: number;
  rows: number;
  maxValue: number;
  colors: string[];
  slots: Slot[];
  colorsFor(variant: Variant): string[];
  droppedCrossings: Crossing[];
  periods: readonly string[];
  periodTime(p: number): number;
  seek(t: number): FrameState;
}

export function swapDuration(cfg: TimelineCfg, interval: number): number {
  return Math.max(SWAP_FLOOR, Math.min(cfg.swap, interval / 2));
}

function decimalsOf(data: BarRaceData): number {
  let d = 0;
  for (const s of data.series) {
    for (const v of s.values) {
      const frac = String(v).split(".")[1];
      if (frac) d = Math.max(d, frac.length);
    }
  }
  return Math.min(d, 2);
}

// Solve ease(u) crossing: find u in [0,1] where above(u) flips, by bisection (monotone eases).
function bisect(above: (u: number) => boolean): number {
  let lo = 0;
  let hi = 1;
  const start = above(0);
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (above(mid) === start) lo = mid;
    else hi = mid;
  }
  return hi;
}

interface PairEvent {
  start: number;
  target: 0 | 1;
}

export function buildTimeline(data: BarRaceData, cfg: TimelineCfg): Timeline {
  const n = data.series.length;
  const nPeriods = data.periods.length;
  const transitions = nPeriods - 1;
  const step = (cfg.duration - cfg.holdStart - cfg.holdEnd) / transitions;
  const d = swapDuration(cfg, step);
  const valueEase = parseEase(cfg.valueEase);
  const swapEase = parseEase(cfg.swapEase);
  const vals = data.series.map((s) => s.values);

  const periodAt = (t: number) => {
    const u = (Math.min(Math.max(t, 0), cfg.duration) - cfg.holdStart) / step;
    return Math.min(Math.max(u, 0), transitions);
  };
  const valueAt = (i: number, p: number) => {
    const k = Math.min(Math.floor(p), transitions - 1);
    const u = p - k;
    const a = vals[i]![k]!;
    const b = vals[i]![k + 1]!;
    return a + (b - a) * valueEase(u);
  };
  // j above i: larger value, ties to the lower series index.
  const above = (i: number, j: number, vi: number, vj: number) => vj > vi || (vj === vi && j < i);

  // Crossings per pair (a < b), then hysteresis → events of the indicator "b is above a".
  const events: PairEvent[][] = [];
  const initial: number[] = [];
  const dropped: Crossing[] = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const key = a * n + b;
      const raw: Crossing[] = [];
      for (let k = 0; k < transitions; k++) {
        const at = (u: number) => above(a, b, valueAt(a, k + u), valueAt(b, k + u));
        if (at(0) !== at(1)) {
          const u = bisect(at);
          raw.push({ a, b, t: cfg.holdStart + (k + u) * step });
        }
      }
      const kept: Crossing[] = [];
      for (const c of raw) {
        const last = kept[kept.length - 1];
        if (last && c.t - last.t < d) {
          dropped.push(kept.pop()!, c);
        } else kept.push(c);
      }
      let state: 0 | 1 = above(a, b, vals[a]![0]!, vals[b]![0]!) ? 1 : 0;
      initial[key] = state;
      events[key] = kept.map((c) => {
        state = state === 1 ? 0 : 1;
        return { start: c.t - d / 2, target: state };
      });
    }
  }

  // Indicator value at t, chaining retargets from wherever the previous swap had reached.
  const indicator = (key: number, t: number) => {
    let s = initial[key]!;
    for (const e of events[key]!) {
      if (t <= e.start) break;
      const from = s;
      const u = Math.min((t - e.start) / d, 1);
      s = from + (e.target - from) * swapEase(u);
    }
    return s;
  };
  const ranksAt = (t: number) => {
    const r = new Array<number>(n).fill(0);
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const s = indicator(a * n + b, t);
        r[a] += s; // b above a
        r[b] += 1 - s;
      }
    }
    return r;
  };

  // Value scale table: future max over the lookahead, smoothed, never under the live leader.
  const steps = Math.ceil(cfg.duration / SCALE_STEP);
  const leader = Array.from({ length: steps + 1 }, (_, k) => {
    const p = periodAt(k * SCALE_STEP);
    let m = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < n; i++) m = Math.max(m, valueAt(i, p));
    return m;
  });
  const look = Math.round(SCALE_LOOKAHEAD / SCALE_STEP);
  const future = leader.map((_, k) => Math.max(...leader.slice(k, k + look + 1)));
  const half = Math.round(SCALE_SMOOTH / SCALE_STEP);
  const scale = future.map((_, k) => {
    const lo = Math.max(0, k - half);
    const hi = Math.min(steps, k + half);
    let sum = 0;
    for (let j = lo; j <= hi; j++) sum += future[j]!;
    return Math.max(sum / (hi - lo + 1), leader[k]!);
  });
  const scaleAt = (t: number) => {
    const x = Math.min(Math.max(t, 0), cfg.duration) / SCALE_STEP;
    const k = Math.min(Math.floor(x), steps - 1);
    return scale[k]! + (scale[k + 1]! - scale[k]!) * (x - k);
  };

  // Name-bound palette from how often series sit next to each other on screen (MC-D-004 Q2).
  const adjacency: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let t = 0; t <= cfg.duration; t += 0.1) {
    const r = ranksAt(t);
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        if (r[a]! < cfg.rows && r[b]! < cfg.rows && Math.abs(r[a]! - r[b]!) < 1.5) {
          adjacency[a]![b]! += 1;
          adjacency[b]![a]! += 1;
        }
      }
    }
  }
  const slots = assignSlots(
    data.series.map((s) => s.color),
    adjacency,
  );
  const colors = slots.map((sl) => colorFor(sl, "dark"));

  return {
    duration: cfg.duration,
    decimals: decimalsOf(data),
    rows: cfg.rows,
    maxValue: Math.max(...vals.flat()),
    colors,
    slots,
    colorsFor: (variant) => slots.map((sl) => colorFor(sl, variant)),
    droppedCrossings: dropped,
    periods: data.periods,
    periodTime: (p) => cfg.holdStart + p * step,
    seek(t) {
      const tc = Math.min(Math.max(t, 0), cfg.duration);
      const period = periodAt(tc);
      const ranks = ranksAt(tc);
      const later = ranksAt(tc + 1e-3);
      return {
        t,
        period,
        periodLabel: data.periods[Math.min(Math.floor(period + EPS), transitions)]!,
        scaleMax: scaleAt(tc),
        bars: data.series.map((s, i) => {
          const dr = later[i]! - ranks[i]!;
          return {
            index: i,
            name: s.name,
            color: colors[i]!,
            value: valueAt(i, period),
            rank: ranks[i]!,
            motion: Math.abs(dr) < 1e-9 ? 0 : dr < 0 ? -1 : 1,
            vel: dr / 1e-3,
          };
        }),
      };
    },
  };
}

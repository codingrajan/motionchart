// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import type { BarRaceData } from "../data/barRace";
// Line reveal (S11, specs/line-reveal.md, MC-D-019): buildLineReveal(data, cfg, slots) → seek(t) → frame state. Pure and
// closed-form in t, as the bar race timeline is (D-018): seek never depends on what was seeked before.
//
// - Progress: linear, with eased ramps at each end — a trapezoidal velocity profile whose ramps are power2-shaped, so
//   every period gets equal screen time between the ramps.
// - Lines: Fritsch–Carlson monotone cubic through the data, which never overshoots or reverses between two points.
// - The rolling value is linear between periods and dwells on each period's value for DWELL seconds, so the first frame
//   at or past a period prints that period's data exactly, at any frame rate ≥ 1/DWELL.
// - Label order uses the bar race's rank model on the printed (rolling) values — not the cubic — so the stacked labels
//   never contradict the numbers they print (the bar race's probe h, MC-D-018; S11 probe 10). Pair indicators ease 0↔1
//   over the swap duration, centred on each crossing. A pair of crossings is dropped (hysteresis) when they fall inside one swap duration, or
//   when the lines never part by more than 1 % of the y range between them.
import { parseEase } from "./ease";
import { OTHERS_SLOT, type Slot, type Variant, colorFor } from "./palette";

export { OTHERS_SLOT };

export interface LineCfg {
  duration: number;
  holdStart: number;
  holdEnd: number; // tail hold, motion-free (≥ 2.5 s, role 3)
  ramp: number; // eased ramp at each end of the reveal, by preset
  swap: number; // label-order swap (400 ms, both roles)
}

export const LINE_RAMPS = { broadcast: 0.6, snappy: 0.35, documentary: 1.0 } as const;

export const LINE_CFG: LineCfg = {
  duration: 20,
  holdStart: 1.0,
  holdEnd: 2.5,
  ramp: LINE_RAMPS.broadcast,
  swap: 0.4,
};

export const MAX_LINES = 6; // 03 §5: never more than 6 visible series without aggregation
const DWELL = 0.05; // s — longer than one frame at 23.976
const HYSTERESIS = 0.01; // of the y range
const EPS = 1e-9;

export interface LineSeries {
  name: string;
  values: number[];
  slot: Slot;
  others: number; // how many series an Others line holds; 0 for a real series
}

export interface NiceDomain {
  lo: number;
  hi: number;
  step: number;
  ticks: number[]; // hairlines, above the baseline
  zero: boolean; // the data crosses zero: a zero line is drawn
}

export interface LinePoint {
  index: number; // into LineReveal.series
  name: string;
  y: number; // on the cubic, data units
  value: number; // rolling value, data units
  rank: number; // continuous, 0 = top
}

export interface LineFrame {
  t: number;
  p: number;
  periodLabel: string;
  lines: LinePoint[];
}

export interface LineCrossing {
  a: number;
  b: number;
  t: number;
}

export interface LineReveal {
  duration: number;
  revealEnd: number;
  decimals: number;
  periods: readonly string[];
  series: LineSeries[]; // draw order: Others first, then ascending final value
  domain: NiceDomain;
  crossings: LineCrossing[];
  droppedCrossings: LineCrossing[];
  colorsFor(variant: Variant): string[];
  progress(t: number): number;
  periodTime(k: number): number;
  periodFrame(k: number, fps: number): number;
  seek(t: number): LineFrame;
}

// Fritsch–Carlson tangents for unit-spaced points.
export function monotoneSlopes(ys: readonly number[]): number[] {
  const n = ys.length;
  if (n < 2) return ys.map(() => 0);
  const d = ys.slice(1).map((y, k) => y - ys[k]!);
  const m = ys.map((_, k) => (k === 0 ? d[0]! : k === n - 1 ? d[n - 2]! : (d[k - 1]! + d[k]!) / 2));
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) {
      m[k] = 0;
      m[k + 1] = 0;
      continue;
    }
    const a = m[k]! / d[k]!;
    const b = m[k + 1]! / d[k]!;
    if (a < 0) m[k] = 0;
    if (b < 0) m[k + 1] = 0;
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      m[k] = tau * a * d[k]!;
      m[k + 1] = tau * b * d[k]!;
    }
  }
  // interior points where the data turns get a flat tangent (no reversal inside either neighbour)
  for (let k = 1; k < n - 1; k++) if (d[k - 1]! * d[k]! <= 0) m[k] = 0;
  return m;
}

export function cubicAt(ys: readonly number[], ms: readonly number[], x: number): number {
  const n = ys.length;
  if (n < 2) return ys[0] ?? 0;
  const k = Math.min(Math.max(Math.floor(x), 0), n - 2);
  const u = Math.min(Math.max(x - k, 0), 1);
  const y0 = ys[k]!;
  const y1 = ys[k + 1]!;
  const h00 = (1 + 2 * u) * (1 - u) * (1 - u);
  const h10 = u * (1 - u) * (1 - u);
  const h01 = u * u * (3 - 2 * u);
  const h11 = u * u * (u - 1);
  return h00 * y0 + h10 * ms[k]! + h01 * y1 + h11 * ms[k + 1]!;
}

function niceStep(x: number): number {
  if (!(x > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= x - EPS * e) return m * e;
  return 10 * e;
}

// Fixed y domain: a nice floor to a nice ceiling on a step of about a third of the range. Zero is included when
// min ≥ 0 and min ≤ 0.3 × max (MC-D-019, role 10's rule as a formula); a zero line is marked when the data crosses zero.
export function niceDomain(min: number, max: number): NiceDomain {
  let lo0 = min;
  if (min >= 0 && min <= 0.3 * max) lo0 = 0;
  const span = max - lo0 || Math.abs(max) || 1;
  const step = niceStep(span / 3);
  const lo = Math.floor(lo0 / step + EPS) * step;
  const hi = Math.ceil(max / step - EPS) * step || step;
  const ticks: number[] = [];
  for (let k = Math.round(lo / step) + 1; k * step <= hi + EPS * step; k++) ticks.push(k * step);
  return { lo, hi, step, ticks, zero: lo < 0 && hi > 0 };
}

function decimalsOf(values: readonly number[]): number {
  let d = 0;
  for (const v of values) {
    const frac = String(v).split(".")[1];
    if (frac) d = Math.max(d, frac.length);
  }
  return Math.min(d, 2);
}

export function buildLineReveal(
  data: BarRaceData,
  cfg: LineCfg,
  slots: readonly Slot[],
): LineReveal {
  const K = data.periods.length - 1;
  // series: the top 5 by final value + Others when there are more than 6
  const idx = data.series.map((_, i) => i);
  const final = (i: number) => data.series[i]!.values[K]!;
  const byFinal = [...idx].sort((a, b) => final(b) - final(a) || a - b);
  let series: LineSeries[];
  if (data.series.length <= MAX_LINES) {
    series = byFinal.map((i) => ({
      name: data.series[i]!.name,
      values: [...data.series[i]!.values],
      slot: slots[i]!,
      others: 0,
    }));
  } else {
    const keep = byFinal.slice(0, MAX_LINES - 1);
    const rest = byFinal.slice(MAX_LINES - 1).sort((a, b) => a - b);
    series = keep.map((i) => ({
      name: data.series[i]!.name,
      values: [...data.series[i]!.values],
      slot: slots[i]!,
      others: 0,
    }));
    series.push({
      name: `Others (${rest.length})`,
      values: data.periods.map((_, p) => rest.reduce((a, i) => a + data.series[i]!.values[p]!, 0)),
      slot: OTHERS_SLOT,
      others: rest.length,
    });
  }
  // draw order: Others first (underneath), then ascending final value — the top series is drawn last
  series.sort(
    (a, b) =>
      Number(b.others > 0) - Number(a.others > 0) ||
      a.values[K]! - b.values[K]! ||
      (a.name < b.name ? -1 : 1),
  );
  const n = series.length;
  const slopes = series.map((s) => monotoneSlopes(s.values));
  const all = series.flatMap((s) => s.values);
  // the scale is set by the named series, never by Others: a sum of the rest can dwarf them and flatten the shape the
  // chart exists to show (S11 taste consult, both roles; MC-D-021). An Others line outside it runs off-scale.
  const named = series.filter((s) => !s.others).flatMap((s) => s.values);
  const domain = niceDomain(Math.min(...named), Math.max(...named));

  // progress: trapezoidal velocity with power2 ramps; G is the ramp's normalised distance
  const t0 = cfg.holdStart;
  const revealEnd = cfg.duration - cfg.holdEnd;
  const T = revealEnd - t0;
  const r = Math.min(cfg.ramp, T / 2);
  const V = K / (T - (2 * r) / 3);
  const G = (u: number) => u + ((1 - u) ** 3 - 1) / 3;
  const progress = (t: number) => {
    const s = t - t0;
    if (s <= 0) return 0;
    if (s >= T) return K;
    if (s < r) return V * r * G(s / r);
    if (s <= T - r) return V * r * (2 / 3) + V * (s - r);
    return K - V * r * G((T - s) / r);
  };
  const periodTime = (k: number) => {
    if (k <= 0) return t0;
    if (k >= K) return revealEnd;
    let lo = t0;
    let hi = revealEnd;
    for (let j = 0; j < 80; j++) {
      const mid = (lo + hi) / 2;
      if (progress(mid) < k) lo = mid;
      else hi = mid;
    }
    return hi;
  };
  const periodFrame = (k: number, fps: number) => {
    let f = Math.max(0, Math.ceil(periodTime(k) * fps - 1e-6));
    while (f > 0 && progress((f - 1) / fps) >= k) f--;
    while (progress(f / fps) < k) f++;
    return f;
  };
  // the value dwell, in period units: DWELL seconds at the linear-section rate (ramps move slower, so dwell longer)
  const dwell = Math.min(0.5, V * DWELL);
  const valueAt = (j: number, p: number) => {
    const vs = series[j]!.values;
    const k = Math.min(Math.floor(p + EPS), K);
    if (k >= K) return vs[K]!;
    const u = p - k;
    if (u <= dwell) return vs[k]!;
    return vs[k]! + (vs[k + 1]! - vs[k]!) * ((u - dwell) / (1 - dwell));
  };
  const yAt = (j: number, p: number) => cubicAt(series[j]!.values, slopes[j]!, p);

  // crossings of the printed values, per pair (a < b), sampled and bisected in period units, then mapped to time
  const range = domain.hi - domain.lo;
  const swapEase = parseEase("power2.inOut");
  const above = (a: number, b: number, p: number) => {
    const ya = valueAt(a, p);
    const yb = valueAt(b, p);
    return yb > ya || (yb === ya && b < a);
  };
  const SAMPLES = 32;
  const crossings: LineCrossing[] = [];
  const dropped: LineCrossing[] = [];
  const events: { start: number; target: 0 | 1 }[][] = [];
  const initial: number[] = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const raw: { p: number; t: number }[] = [];
      for (let q = 0; q < K * SAMPLES; q++) {
        let lo = q / SAMPLES;
        let hi = (q + 1) / SAMPLES;
        const s0 = above(a, b, lo);
        if (s0 === above(a, b, hi)) continue;
        for (let j = 0; j < 60; j++) {
          const mid = (lo + hi) / 2;
          if (above(a, b, mid) === s0) lo = mid;
          else hi = mid;
        }
        raw.push({ p: hi, t: periodTime(hi) });
      }
      const gapBetween = (p0: number, p1: number) => {
        let g = 0;
        for (let p = p0; p <= p1; p += 1 / SAMPLES)
          g = Math.max(g, Math.abs(valueAt(a, p) - valueAt(b, p)));
        return g;
      };
      const kept: { p: number; t: number }[] = [];
      for (const c of raw) {
        const last = kept[kept.length - 1];
        if (last && (c.t - last.t < cfg.swap || gapBetween(last.p, c.p) < HYSTERESIS * range)) {
          kept.pop();
          dropped.push({ a, b, t: last.t }, { a, b, t: c.t });
        } else kept.push(c);
      }
      let state: 0 | 1 = above(a, b, 0) ? 1 : 0;
      initial[a * n + b] = state;
      events[a * n + b] = kept.map((c) => {
        crossings.push({ a, b, t: c.t });
        state = state === 1 ? 0 : 1;
        // a swap never runs into the holds: it finishes by the end of the reveal
        const start = Math.min(Math.max(c.t - cfg.swap / 2, t0), revealEnd - cfg.swap);
        return { start, target: state };
      });
    }
  }
  crossings.sort((x, y) => x.t - y.t || x.a - y.a || x.b - y.b);
  const indicator = (key: number, t: number) => {
    let s = initial[key]!;
    for (const e of events[key]!) {
      if (t <= e.start) break;
      const u = Math.min((t - e.start) / cfg.swap, 1);
      s = s + (e.target - s) * swapEase(u);
    }
    return s;
  };

  return {
    duration: cfg.duration,
    revealEnd,
    // from the source data: an Others sum carries float noise (104.00000000000001) that is not a decimal place
    decimals: decimalsOf(data.series.flatMap((s) => s.values)),
    periods: data.periods,
    series,
    domain,
    crossings,
    droppedCrossings: dropped,
    colorsFor: (variant) => series.map((s) => colorFor(s.slot, variant)),
    progress,
    periodTime,
    periodFrame,
    seek(t) {
      const tc = Math.min(Math.max(t, 0), cfg.duration);
      const p = progress(tc);
      const rank = new Array<number>(n).fill(0);
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          const s = indicator(a * n + b, tc);
          rank[a] += s; // b above a
          rank[b] += 1 - s;
        }
      }
      return {
        t,
        p,
        periodLabel: data.periods[Math.min(Math.floor(p + EPS), K)]!,
        lines: series.map((s, j) => ({
          index: j,
          name: s.name,
          y: yAt(j, p),
          value: valueAt(j, p),
          rank: rank[j]!,
        })),
      };
    },
  };
}

// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// One draw path for preview and export (D-018). Bar race to the 03 §5 taste contract and the
// 01-editor.html stage spec (px at the 1080 reference, scaled to the frame): 10% artwork inset,
// header at 12%, bars box 39%→91% with six slots at fill:gap 2.5:1, rank / label / track columns,
// values riding the tip in tabular cells, leading bar capped by the value gutter inside title-safe.
//
// Compositing (D-028 alpha integrity): content is drawn on a clear canvas — the year ticker first,
// then each row, which punches (destination-out) its bar + a 4 px channel and the shapes of its label
// and value out of everything drawn before it (crossing rows, the ticker), so a crossing is a knockout,
// never ground paint; the solid ground, if any, goes under everything last (destination-over).
// Transparent exports carry no ground pixels at all.
import type { Variant } from "./palette";
import { type TabularLayout, tabularLayout } from "./tabular";
import type { BarState, FrameState } from "./timeline";

export type Ground = "transparent" | string;

export interface StageText {
  title: string;
  subtitle?: string;
  source?: string;
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const SAFE = 0.05; // title-safe, SMPTE RP 218
const ROW_FILL = 0.119; // of the box: fill:gap = 2.5:1 at six slots
export const CHANNEL = 4 / 1080; // knockout channel: the stage spec's 2 px at a 900 px frame = 4.27 px at 1080

// px at the 1080 reference → fraction of the short side
const PX = (px: number) => px / 1080;
// 16:9 canvas type — the S3 stage spec (the approved default)
const T = {
  title: PX(58),
  subtitle: PX(26),
  source: PX(19),
  label: PX(30),
  value: PX(48),
  rank: PX(20),
  ticker: PX(270),
  watermark: PX(18),
};
type TypeScale = typeof T;

// Per-aspect layout contract (S9, MC-D-017; role 3 consult consults/s9-role-3.md). Columns are fractions of frame width,
// positions fractions of frame height; type and spacing scale with the short side (u = min(width, height)) at the 1080
// reference, so 16:9 is exactly the S3 stage spec. 9:16 "shows fewer, larger" (03 §5): type ×1.33, five rows, the label
// above its bar so the track gets 65 % of the width; 1:1 type ×1.15 with the ticker in the header band, off the data.
export type Aspect = "16:9" | "9:16" | "1:1";
export interface Layout {
  type: TypeScale;
  maxRows: number; // slots drawn (the timeline may rank more)
  labelAbove: boolean; // label on its own line above the bar (9:16) instead of a right-aligned column
  inset: number; // artwork inset, of width — clear of both guides
  rankW: number;
  labelW: number;
  colGap: number;
  gutter: number;
  trackInset: number; // labelAbove: track start past the inset, of width (rank numeral sits in it)
  headerTop: number; // of height
  boxTop: number;
  boxH: number;
  tickerBase: number;
  tickerRight: "artwork" | "safe"; // right edge at the 10 % artwork inset, or at title-safe (the value tips' edge)
  tickerFirst: boolean; // drawn before the header (it sits in the header band)
  // header text measure, of width, when the ticker shares the header band (1:1): the title wraps to two lines, subtitle and
  // source ellipsize, and the ticker shrinks to fit what is left — header text never prints over the year (S9 role 3 r2)
  headerMeasure: number | null;
  watermarkY: number;
}
const NARROW_COLS = {
  rankW: 55.68 / 1080,
  labelW: 230.4 / 1080,
  colGap: 26.88 / 1080,
  gutter: 24.96 / 1080,
};
export const LAYOUTS: Record<Aspect, Layout> = {
  "16:9": {
    type: T,
    maxRows: Number.POSITIVE_INFINITY,
    labelAbove: false,
    inset: 0.1,
    rankW: 0.029,
    labelW: 0.12,
    colGap: 0.014,
    gutter: 0.013,
    trackInset: 0,
    headerTop: 0.12,
    boxTop: 0.39,
    boxH: 0.52,
    tickerBase: 0.92,
    tickerRight: "artwork",
    tickerFirst: false,
    headerMeasure: null,
    watermarkY: 0.94,
  },
  "9:16": {
    type: {
      title: PX(76),
      subtitle: PX(34),
      source: PX(25),
      label: PX(40),
      value: PX(64),
      rank: PX(26),
      ticker: PX(300),
      watermark: PX(24),
    },
    maxRows: 5,
    labelAbove: true,
    inset: 0.1,
    ...NARROW_COLS,
    trackInset: 48 / 1080,
    headerTop: 0.08,
    boxTop: 0.21,
    boxH: 0.5,
    // role 3 asked for 80 %; a 300 px ticker's cap top then sits in row 5 (box ends at 71 % = 1363 px) — 84.5 % clears it
    tickerBase: 0.845,
    tickerRight: "safe",
    tickerFirst: false,
    headerMeasure: null,
    watermarkY: 0.88,
  },
  "1:1": {
    type: {
      title: PX(67),
      subtitle: PX(30),
      source: PX(22),
      label: PX(34),
      value: PX(54),
      rank: PX(23),
      ticker: PX(190),
      watermark: PX(21),
    },
    maxRows: 6,
    labelAbove: false,
    inset: 0.1,
    ...NARROW_COLS,
    trackInset: 0,
    headerTop: 0.12,
    boxTop: 0.33,
    boxH: 0.56,
    tickerBase: 0.27,
    tickerRight: "safe",
    tickerFirst: true,
    headerMeasure: 550 / 1080, // header x 108 → 658; ticker zone from 685 (27 px clear) to title-safe 1026
    watermarkY: 0.94,
  },
};

export function aspectOf(width: number, height: number): Aspect {
  const r = width / height;
  return r > 1.2 ? "16:9" : r < 0.8 ? "9:16" : "1:1";
}

// Canvas type per ground (S5b). Light-ground type is one weight lighter for labels: dark-on-light
// reads heavier than light-on-dark at the same weight. Neutrals are canvas chrome, never series tokens.
export const TYPE = {
  dark: { text: "#F2F2F0", dim: "#9AA0A8", neutral: "#B8BCC4", label: 500 },
  light: { text: "#17181C", dim: "#5A5F68", neutral: "#6B707A", label: 400 },
} as const;
export const NARROW = '"Archivo Narrow", sans-serif';
export const SANS = '"Archivo", sans-serif';
export const MONO = '"IBM Plex Mono", monospace';
const PRODUCT = '"Instrument Sans", sans-serif';

// The watermark's text is the product URL (03 §5, role 8). This constant is the one place
// to change it.
export const WATERMARK_TEXT = "MOTIONCHART";

export interface Geometry {
  rows: number; // slots drawn
  labelAbove: boolean;
  barOffset: number; // bar top below its slot top (the label band, when labelAbove)
  boxTop: number;
  pitch: number;
  fill: number;
  maskBottom: number;
  rankRight: number;
  labelRight: number;
  trackX: number;
  trackW: number;
  gutter: number;
  cap: number;
}

export interface BarRect extends BarState {
  x: number;
  y: number;
  w: number;
  h: number;
  valueText: string;
}

export function formatValue(v: number, decimals: number): string {
  return v.toFixed(decimals);
}

// Pure geometry. measureValue measures a string in the value face at the frame's value size.
export function geometry(
  width: number,
  height: number,
  rowsIn: number,
  widestValue: number,
): Geometry {
  const L = LAYOUTS[aspectOf(width, height)];
  const rows = Math.min(rowsIn, L.maxRows);
  const boxTop = height * L.boxTop;
  const pitch = (height * L.boxH) / rows;
  const left = width * L.inset;
  const rankRight = left + width * L.rankW;
  const labelRight = rankRight + width * (L.colGap + L.labelW);
  const trackX = L.labelAbove ? left + width * L.trackInset : labelRight + width * L.colGap;
  const trackW = width * (1 - L.inset) - trackX;
  const gutter = width * L.gutter;
  const safeRight = width * (1 - SAFE);
  return {
    rows,
    labelAbove: L.labelAbove,
    // labelAbove slot (role 3): label band 44 + bar 106 + gap 42 of a 192 px pitch — bar:gap stays 2.5:1
    barOffset: L.labelAbove ? pitch * (44 / 192) : 0,
    boxTop,
    pitch,
    fill: L.labelAbove ? pitch * (106 / 192) : height * L.boxH * ROW_FILL * (6 / rows),
    // a whole-pixel mask edge: a fractional clip leaves an antialiased sliver of the next slot's bar, and element and
    // offscreen canvases antialias a clip differently (S9: 9:16 preview ≠ export by one row until this was snapped)
    maskBottom: Math.round(boxTop + rows * pitch),
    rankRight,
    labelRight,
    trackX,
    trackW,
    gutter,
    // bars start on the whole pixel layoutBars snaps them to, so the cap is taken from there — from the unrounded
    // track start the leading value overshot title-safe by 0.16 px at 1080p (S9 property test, MC-D-017)
    cap: Math.min(1, (safeRight - Math.round(trackX) - gutter - widestValue) / trackW),
  };
}

export function layoutBars(state: FrameState, g: Geometry, decimals: number): BarRect[] {
  // vertical edges on whole pixels (no soft bar edges at rest); growth stays sub-pixel
  return state.bars.map((b) => ({
    ...b,
    x: Math.round(g.trackX),
    y: Math.round(g.boxTop + b.rank * g.pitch + g.barOffset),
    w: (g.trackW * g.cap * b.value) / state.scaleMax,
    h: Math.round(g.fill),
    valueText: formatValue(b.value, decimals),
  }));
}

export function measureWith(ctx: Ctx2D): (s: string) => number {
  return (s) => ctx.measureText(s).width;
}

export function drawTabular(ctx: Ctx2D, lay: TabularLayout, x: number, y: number): void {
  for (const g of lay.glyphs) ctx.fillText(g.ch, x + g.x, y);
}

// Header copy (1:1 band, S9 role 3 r3): cut at a word boundary, never mid-word — a one-letter stub before "…" reads as a
// bug. A single word too long for the line falls back to a character cut that keeps at least three letters.
function ellipsizeWords(ctx: Ctx2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  const words = text.split(" ");
  for (let n = words.length - 1; n >= 1; n--) {
    const head = words
      .slice(0, n)
      .join(" ")
      .replace(/[\s·,;:–—-]+$/u, "");
    if (head && ctx.measureText(`${head}…`).width <= max) return `${head}…`;
  }
  const cut = ellipsize(ctx, text, max);
  return cut.length >= 4 ? cut : "…";
}

// Greedy word wrap into at most `lines` lines; the last line ellipsizes at a word boundary.
function wrap(ctx: Ctx2D, text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest && out.length < lines - 1) {
    if (ctx.measureText(rest).width <= max) break;
    const words = rest.split(" ");
    let n = words.length - 1;
    while (n > 1 && ctx.measureText(words.slice(0, n).join(" ")).width > max) n--;
    out.push(ellipsizeWords(ctx, words.slice(0, n).join(" "), max));
    rest = words.slice(n).join(" ");
  }
  if (rest) out.push(ellipsizeWords(ctx, rest, max));
  return out;
}

export function ellipsize(ctx: Ctx2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

// ---- crossing grammar helpers (MC-E-002 ruling) ----

const MIN_BAND = 8 / 1080; // every series shows ≥ 8 px @1080 of its own colour, clear of the channel
const TEXT_CLEAR = 4 / 1080; // text blocks of different rows keep ≥ 4 px @1080 apart

// A row's text block relative to its text line (the bar centre when undisplaced), in the em-box model the probes use:
// a "middle"-baseline run occupies ±½ em; an alphabetic run occupies 0.8 em above and 0.25 em below its baseline.
export function textBlock(
  g: Pick<Geometry, "labelAbove" | "fill">,
  valuePx: number,
  labelPx: number,
  u: number,
): { top: number; bottom: number; sep: number } {
  const h = Math.round(g.fill);
  const top = g.labelAbove ? -(h / 2 + u * PX(10) + 0.8 * labelPx) : -valuePx / 2;
  const bottom = valuePx / 2;
  return { top, bottom, sep: bottom - top + u * TEXT_CLEAR };
}

// Row order at a crossing: by the rows' true (unrounded) centres — the continuous rank, so the exchange lands on the
// first frame the rows have actually passed, not a frame later where pixel rounding still ties them (S3 r2 review,
// f0625); exact equality keeps the previous frame's order, in which the riser (smaller motion) was still below.
function rowOrder(a: BarRect, b: BarRect): number {
  return a.rank - b.rank || b.motion - a.motion || a.index - b.index;
}

// Rule 7 (MC-E-004): in a run of three or more rows whose extents overlap (units in a label-above layout), rule 1 holds
// pair by pair — each riser over its faller — so the run is drawn in order of rank velocity, the fastest faller first. A row
// that is riser to one neighbour and faller to the other lands between them. Runs of two keep the draw order they had
// (rule 1 by motion sign), so every two-row crossing is unchanged. Sorts `rects` in place.
export function orderRuns(rects: BarRect[], channel: number, bandAbove: number): void {
  const ext = (r: BarRect) => [r.y - bandAbove - channel, r.y + r.h + channel] as const;
  const byTop = rects.map((_, i) => i).sort((i, j) => ext(rects[i]!)[0] - ext(rects[j]!)[0]);
  const runs: number[][] = [];
  let end = Number.NEGATIVE_INFINITY;
  for (const i of byTop) {
    const [a, b] = ext(rects[i]!);
    if (a < end && runs.length) runs.at(-1)!.push(i);
    else runs.push([i]);
    end = runs.at(-1)!.length === 1 ? b : Math.max(end, b);
  }
  for (const run of runs) {
    if (run.length < 3) continue;
    const slots = [...run].sort((i, j) => i - j); // the positions the run held in draw order
    const members = run.map((i) => rects[i]!).sort((p, q) => q.vel - p.vel || p.index - q.index);
    for (const [k, pos] of slots.entries()) rects[pos] = members[k]!;
  }
}

// Rule 2: a row covered by rows drawn after it keeps a band of its own colour. Solved from the top-drawn row down, against
// what the rows above it actually display. While the coverers leave less than minBand of it visible (clear of their
// channels), it is drawn as one band held at a coverer's edge, clear of every coverer — the nearest coverer's side its
// centre is on (above before the tie, below after), else the nearest clear slot. The held band replaces the row's
// leftover sliver, so a series never shows in two places (S3 r2 review: a three-way crossing).
export function holdBands(
  rects: readonly BarRect[],
  channel: number,
  minBand: number,
): { top: number; bottom: number }[] {
  const disp = rects.map((k) => ({ top: k.y, bottom: k.y + k.h }));
  for (let i = rects.length - 1; i >= 0; i--) {
    const k = rects[i]!;
    const over = rects
      .map((c, j) => ({ c, d: disp[j]!, j }))
      .filter(({ d, j }) => j > i && d.top - channel < k.y + k.h && d.bottom + channel > k.y);
    if (!over.length) continue;
    const cuts = over
      .map(({ d }) => [d.top - channel, d.bottom + channel] as const)
      .sort((p, q) => p[0] - q[0]);
    let visible = 0;
    let at = k.y;
    for (const [c0, c1] of cuts) {
      if (c0 > at) visible += Math.min(c0, k.y + k.h) - at;
      at = Math.max(at, c1);
    }
    visible += Math.max(0, k.y + k.h - at);
    if (visible >= minBand) continue;
    const clear = (y0: number) =>
      over.every(
        ({ d }) => y0 + minBand <= d.top - channel + 1e-9 || y0 >= d.bottom + channel - 1e-9,
      );
    // rule 7 (MC-E-004): a held band sits in text order — below every coverer above the row in text order, above every
    // coverer below it
    const inOrder = (y0: number) =>
      over.every(({ c, d }) =>
        rowOrder(c, k) < 0
          ? d.bottom + channel <= y0 + 1e-9
          : d.top - channel >= y0 + minBand - 1e-9,
      );
    const slots = over
      .flatMap(({ c, d }) => [
        { y0: d.top - channel - minBand, c, above: true },
        { y0: d.bottom + channel, c, above: false },
      ])
      .filter((sl) => clear(sl.y0) && inOrder(sl.y0));
    const cy = k.y + k.h / 2;
    const nearest = over.reduce((p, q) =>
      Math.abs(q.c.y + q.c.h / 2 - cy) < Math.abs(p.c.y + p.c.h / 2 - cy) ? q : p,
    ).c;
    const ruled = slots.find((sl) => sl.c === nearest && sl.above === rowOrder(k, nearest) < 0);
    const pick =
      ruled ??
      slots.reduce<(typeof slots)[number] | undefined>(
        (p, q) =>
          !p || Math.abs(q.y0 + minBand / 2 - cy) < Math.abs(p.y0 + minBand / 2 - cy) ? q : p,
        undefined,
      );
    if (!pick) {
      // rule 7: no clear in-order slot — the row is covered from both sides in text order. A coverer that is itself
      // covered by a row drawn after it (riser to this row, faller to that one) yields: its displayed extent gives up
      // the room the band needs, on the side facing this row. The least such change wins; ties go to the upper slot.
      const coveredBelow = (j: number) =>
        rects.some(
          (c2, j2) =>
            j2 > j &&
            disp[j2]!.top - channel < disp[j]!.bottom &&
            disp[j2]!.bottom + channel > disp[j]!.top,
        );
      let best: { y0: number; shrink: number; edits: [number, number, number][] } | null = null;
      for (const { c: x, d: dx, j: jx } of over) {
        const aboveRow = rowOrder(x, k) < 0;
        // the band just past this coverer, on this row's side of it
        const y0 = aboveRow ? dx.bottom + channel : dx.top - channel - minBand;
        const edits: [number, number, number][] = [];
        let shrink = 0;
        let ok = true;
        for (const { c, d, j } of over) {
          if (j === jx) continue;
          const cAbove = rowOrder(c, k) < 0;
          // the yielding row keeps what it can of its extent and, where that is under minBand, is held past the band
          // (outside its true extent, as any held band may be) — rules 2 and 3 do not yield
          if (cAbove && d.bottom + channel > y0 + 1e-9) {
            if (!coveredBelow(j)) ok = false;
            else {
              const bottom = y0 - channel;
              const top = Math.min(d.top, bottom - minBand);
              edits.push([j, top, bottom]);
              shrink += d.bottom - bottom + (d.top - top);
            }
          } else if (!cAbove && d.top - channel < y0 + minBand - 1e-9) {
            if (!coveredBelow(j)) ok = false;
            else {
              const top = y0 + minBand + channel;
              const bottom = Math.max(d.bottom, top + minBand);
              edits.push([j, top, bottom]);
              shrink += top - d.top + (bottom - d.bottom);
            }
          }
        }
        // a moved row must stay clear of every row outside this crossing
        for (const [j, top, bottom] of edits)
          for (let q = 0; q < rects.length; q++)
            if (q !== i && !over.some((o) => o.j === q) && q !== j) {
              const e = disp[q]!;
              if (e.top - channel < bottom && e.bottom + channel > top) ok = false;
            }
        if (!ok || (aboveRow ? false : !clear(y0) && edits.length === 0)) continue;
        if (!best || shrink < best.shrink - 1e-9) best = { y0, shrink, edits };
      }
      if (!best) continue; // no rule-7 solution: probe (f) reports it
      for (const [j, top, bottom] of best.edits) disp[j] = { top, bottom };
      // the band alone: its neighbours in text order sit a channel away on both sides
      disp[i] = { top: best.y0, bottom: best.y0 + minBand };
      continue;
    }
    // the band, extended over whatever of the row's own bar is contiguous with it on that side
    disp[i] = pick.above
      ? { top: Math.min(k.y, pick.y0), bottom: pick.y0 + minBand }
      : { top: pick.y0, bottom: Math.max(k.y + k.h, pick.y0 + minBand) };
  }
  return disp;
}

// Rule 8 (MC-E-004), label-above layouts: the row unit — label band + bar — is what crosses. Units go through the same band
// solve as bars (rules 1, 2 and 7). A unit a later-drawn unit overlaps shows the one piece that unit leaves visible; below
// the held minimum it is held at the riser's unit edge on its centre's side, as its label band plus colour. The colour is
// ≥ 8 px and tall enough that the row's text block (label and value) fits its unit, so blocks stay ≥ 4 px apart (rule 3).
// Labels and values are placed from the displayed unit exactly as at rest: no outline, no plate.
export interface UnitLayout {
  top: number; // displayed unit
  bottom: number;
  barTop: number; // top of the colour: the label band is above it
  bandKnock: boolean; // the row is drawn over an overlapping row: its label band knocks out the full track width
  labelY: number; // alphabetic baseline
  valueY: number; // middle baseline
  alpha: number;
}

export function layoutUnits(
  rects: readonly BarRect[],
  g: Pick<Geometry, "barOffset" | "maskBottom" | "pitch">,
  channel: number,
  minBand: number,
  valuePx: number,
  labelPx: number,
  u: number,
): UnitLayout[] {
  const band = g.barOffset;
  const units = rects.map((r) => ({ ...r, y: r.y - band, h: r.h + band }));
  const held = band + Math.max(minBand, valuePx - band);
  const disp = holdBands(units, channel, held);
  const overlaps = (a: { top: number; bottom: number }, b: { top: number; bottom: number }) =>
    a.top - channel < b.bottom && a.bottom + channel > b.top;
  const trueU = units.map((q) => ({ top: q.y, bottom: q.y + q.h }));
  // a unit shown whole but overlapped by a later-drawn unit shows only the piece left visible (the largest, if two)
  for (let i = 0; i < units.length; i++) {
    const d = disp[i]!;
    if (d.top !== trueU[i]!.top || d.bottom !== trueU[i]!.bottom) continue; // held
    let pieces: [number, number][] = [[d.top, d.bottom]];
    for (let j = i + 1; j < units.length; j++) {
      const c = disp[j]!;
      if (!overlaps(d, c)) continue;
      pieces = pieces.flatMap(([a, b]) => {
        const out: [number, number][] = [];
        if (c.top - channel > a) out.push([a, Math.min(b, c.top - channel)]);
        if (c.bottom + channel < b) out.push([Math.max(a, c.bottom + channel), b]);
        return out.filter(([p, q]) => q > p);
      });
    }
    if (!pieces.length) continue;
    const [a, b] = pieces.reduce((p, q) => (q[1] - q[0] > p[1] - p[0] ? q : p));
    disp[i] = { top: a, bottom: b };
  }
  // the label's glyph box top sits this far below its unit's top (baseline 10 px @1080 above the colour, 0.8 em ascent)
  const labelTop = band - u * PX(10) - 0.8 * labelPx;
  return rects.map((r, i) => {
    const d = disp[i]!;
    const barTop = d.top + band;
    // the value rides the middle of its colour, held inside its unit so the text block ends where the unit does
    const lo = d.top + labelTop + valuePx / 2;
    const hi = d.bottom + labelTop - valuePx / 2;
    const valueY = Math.max(lo, Math.min((barTop + d.bottom) / 2, hi));
    const inside = r.y + r.h <= g.maskBottom;
    const matte = (g.maskBottom - (valueY + valuePx / 2)) / (0.25 * g.pitch);
    return {
      top: d.top,
      bottom: d.bottom,
      barTop,
      bandKnock: trueU.some((t, j) => j < i && overlaps(trueU[i]!, t)),
      labelY: barTop - u * PX(10),
      valueY,
      alpha: inside ? 1 : Math.min(Math.max(matte, 0), 1),
    };
  });
}

// Rule 3: text lines by an order-preserving minimum-separation solve. With targets t (row centres, in row order) and
// separation s, the least-squares placement y with y[i+1] − y[i] ≥ s is the isotonic regression of t[i] − i·s
// (pool-adjacent-violators), shifted back — deterministic, and continuous in t. Rows fully inside the mask are then
// held so their text ends above the mask edge (a bottom-up pass that keeps order and separation). A row only partly
// inside fades as the matte reaches its glyphs.
export function placeText(
  rects: readonly BarRect[],
  block: { top: number; bottom: number; sep: number },
  g: Pick<Geometry, "maskBottom" | "pitch">,
  _u: number,
): { cy: number; alpha: number }[] {
  // only rows with some bar inside the mask take part: an unseen row below it must not push a visible row's text
  const order = rects
    .map((_, i) => i)
    .filter((i) => rects[i]!.y < g.maskBottom)
    .sort((i, j) => rowOrder(rects[i]!, rects[j]!));
  const t = order.map((i, n) => rects[i]!.y + rects[i]!.h / 2 - n * block.sep);
  // pool adjacent violators (non-decreasing)
  const blocks: { sum: number; n: number }[] = [];
  for (const v of t) {
    blocks.push({ sum: v, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1]!;
      const a = blocks[blocks.length - 2]!;
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  }
  const y: number[] = [];
  for (const b of blocks) for (let m = 0; m < b.n; m++) y.push(b.sum / b.n + y.length * block.sep);
  const inside = order.map((i) => rects[i]!.y + rects[i]!.h <= g.maskBottom);
  for (let n = y.length - 1; n >= 0; n--) {
    if (inside[n]) y[n] = Math.min(y[n]!, g.maskBottom - block.bottom);
    if (n < y.length - 1) y[n] = Math.min(y[n]!, y[n + 1]! - block.sep);
  }
  const out: { cy: number; alpha: number }[] = rects.map(() => ({ cy: 0, alpha: 0 }));
  for (const [n, i] of order.entries()) {
    const matte = (g.maskBottom - (y[n]! + block.bottom)) / (0.25 * g.pitch);
    out[i] = { cy: y[n]!, alpha: inside[n] ? 1 : Math.min(Math.max(matte, 0), 1) };
  }
  return out;
}

// The canvas chrome every archetype shares: header, year ticker, watermark, ground (S11: line reveal draws the same).
export interface ChromeOpts {
  variant: Variant;
  ground: Ground;
  text: StageText;
  // every period label the ticker can show — sizes a header-band ticker once, so it never changes size mid-race
  periodLabels?: readonly string[];
  ticker: boolean;
  watermark: boolean;
}

export interface DrawOpts extends ChromeOpts {
  // series colours for this ground, indexed by series (the timeline's slots resolved per variant)
  colors: readonly string[];
  decimals: number;
  rows: number;
  widestValueText: string;
}

export function drawTickerChrome(
  ctx: Ctx2D,
  width: number,
  height: number,
  o: ChromeOpts,
  periodLabel: string,
): void {
  const L = LAYOUTS[aspectOf(width, height)];
  const u = Math.min(width, height);
  if (!o.ticker) return;
  let px = Math.round(u * L.type.ticker);
  ctx.globalCompositeOperation = "source-over";
  ctx.textAlign = "left";
  ctx.font = `700 ${px}px ${NARROW}`;
  if (L.headerMeasure !== null) {
    const zone = width * (1 - SAFE) - (width * (L.inset + L.headerMeasure) + u * PX(27));
    const labels = o.periodLabels?.length ? o.periodLabels : [periodLabel];
    const widest = Math.max(...labels.map((l) => tabularLayout(l, measureWith(ctx)).width));
    if (widest > zone) {
      px = Math.floor((px * zone) / widest);
      ctx.font = `700 ${px}px ${NARROW}`;
    }
  }
  ctx.textBaseline = "alphabetic";
  const lay = tabularLayout(periodLabel, measureWith(ctx));
  const right = L.tickerRight === "safe" ? width * (1 - SAFE) : width * (1 - L.inset);
  const x = right - lay.width;
  const base = height * L.tickerBase;
  if (o.ground !== "transparent" && o.variant === "light") {
    ctx.fillStyle = "rgba(23,24,28,0.10)";
    drawTabular(ctx, lay, x, base);
  } else {
    ctx.strokeStyle = "rgba(11,11,14,0.30)";
    ctx.lineWidth = u * PX(4.27);
    ctx.lineJoin = "round";
    for (const gl of lay.glyphs) ctx.strokeText(gl.ch, x + gl.x, base);
    ctx.fillStyle = "rgba(242,242,240,0.10)";
    drawTabular(ctx, lay, x, base);
  }
}

export function drawHeaderChrome(ctx: Ctx2D, width: number, height: number, o: ChromeOpts): void {
  const ty = TYPE[o.variant];
  const L = LAYOUTS[aspectOf(width, height)];
  const u = Math.min(width, height);
  const left = width * L.inset;
  let y = height * L.headerTop;
  ctx.textBaseline = "top";
  ctx.fillStyle = ty.text;
  ctx.font = `700 ${Math.round(u * L.type.title)}px ${NARROW}`;
  if (L.headerMeasure === null) {
    ctx.fillText(o.text.title, left, y);
    y += u * L.type.title * 1.02 + u * 0.014;
    if (o.text.subtitle) {
      ctx.fillStyle = ty.dim;
      ctx.font = `400 ${Math.round(u * L.type.subtitle)}px ${SANS}`;
      ctx.fillText(o.text.subtitle, left, y);
      y += u * L.type.subtitle * 1.2 + u * 0.018;
    }
    if (o.text.source) {
      const px = Math.round(u * L.type.source);
      ctx.fillStyle = ty.neutral;
      ctx.fillRect(left, y + px * 0.5 - u * PX(1), u * 0.022, u * PX(2));
      ctx.fillStyle = ty.dim;
      ctx.font = `400 ${px}px ${MONO}`;
      ctx.letterSpacing = `${(px * 0.06).toFixed(2)}px`;
      ctx.fillText(o.text.source, left + u * 0.022 + u * 0.012, y);
      ctx.letterSpacing = "0px";
    }
  } else {
    // header band shared with the ticker (1:1): lines beside the ticker keep to the measure; the source line, once it
    // sits below the ticker's baseline, takes the full artwork width and wraps to two lines rather than cutting a credit
    const headerW = width * L.headerMeasure;
    const titleLines = wrap(ctx, o.text.title, headerW, 2);
    ctx.font = `400 ${Math.round(u * L.type.subtitle)}px ${SANS}`;
    const sub = o.text.subtitle ? ellipsizeWords(ctx, o.text.subtitle, headerW) : "";
    const srcPx = Math.round(u * L.type.source);
    const sx = left + u * 0.022 + u * 0.012;
    ctx.font = `400 ${srcPx}px ${MONO}`;
    ctx.letterSpacing = `${(srcPx * 0.06).toFixed(2)}px`;
    const titleH = u * L.type.title * 1.02 * titleLines.length + u * 0.014;
    const subH = sub ? u * L.type.subtitle * 1.2 + u * 0.018 : 0;
    const srcLead = srcPx * 1.35;
    // the block ends 40 px @1080 above the bars box: a taller block lifts, never into title-safe
    const place = (srcLines: number) =>
      Math.max(
        height * SAFE,
        Math.min(y, height * L.boxTop - u * PX(40) - (titleH + subH + srcLines * srcLead)),
      );
    let src = o.text.source ? wrap(ctx, o.text.source, width * (1 - SAFE) - sx, 2) : [];
    let y0 = place(src.length);
    if (src.length && y0 + titleH + subH < height * L.tickerBase) {
      src = wrap(ctx, o.text.source!, headerW - (sx - left), 2);
      y0 = place(src.length);
    }
    ctx.letterSpacing = "0px";
    y = y0;
    ctx.fillStyle = ty.text;
    ctx.font = `700 ${Math.round(u * L.type.title)}px ${NARROW}`;
    for (const [i, line] of titleLines.entries()) {
      ctx.fillText(line, left, y + i * u * L.type.title * 1.02);
    }
    y += titleH;
    if (sub) {
      ctx.fillStyle = ty.dim;
      ctx.font = `400 ${Math.round(u * L.type.subtitle)}px ${SANS}`;
      ctx.fillText(sub, left, y);
      y += subH;
    }
    if (src.length) {
      ctx.fillStyle = ty.neutral;
      ctx.fillRect(left, y + srcPx * 0.5 - u * PX(1), u * 0.022, u * PX(2));
      ctx.fillStyle = ty.dim;
      ctx.font = `400 ${srcPx}px ${MONO}`;
      ctx.letterSpacing = `${(srcPx * 0.06).toFixed(2)}px`;
      for (const [i, line] of src.entries()) ctx.fillText(line, sx, y + i * srcLead);
      ctx.letterSpacing = "0px";
    }
  }
}

export function drawWatermarkChrome(
  ctx: Ctx2D,
  width: number,
  height: number,
  o: ChromeOpts,
): void {
  const L = LAYOUTS[aspectOf(width, height)];
  const u = Math.min(width, height);
  const left = width * L.inset;
  if (o.watermark) {
    const px = Math.round(u * L.type.watermark);
    const y = Math.round(height * L.watermarkY);
    ctx.globalCompositeOperation = "source-over";
    ctx.font = `700 ${px}px ${PRODUCT}`;
    ctx.letterSpacing = `${(px * 0.14).toFixed(2)}px`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    if (o.ground === "transparent") {
      ctx.lineJoin = "round";
      ctx.lineWidth = u * PX(2.13);
      ctx.strokeStyle = "rgba(11,11,14,0.55)";
      ctx.strokeText(WATERMARK_TEXT, left, y);
      ctx.fillStyle = "rgba(242,242,240,0.4)";
    } else {
      ctx.fillStyle = o.variant === "light" ? "rgba(23,24,28,0.4)" : "rgba(242,242,240,0.4)";
    }
    ctx.fillText(WATERMARK_TEXT, left, y);
    ctx.letterSpacing = "0px";
  }
}

export function drawGroundChrome(ctx: Ctx2D, width: number, height: number, o: ChromeOpts): void {
  if (o.ground !== "transparent") {
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = o.ground;
    ctx.fillRect(0, 0, width, height);
  }
}

export function drawFrame(
  ctx: Ctx2D,
  state: FrameState,
  width: number,
  height: number,
  o: DrawOpts,
): void {
  const ty = TYPE[o.variant];
  const L = LAYOUTS[aspectOf(width, height)];
  const u = Math.min(width, height); // type + spacing unit (the short side)
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";
  ctx.textAlign = "left";

  // header — broadcast lower-third spacing, per the stage spec
  // year ticker — ground-aware: a known light ground gets single-tone ink at 10%; otherwise dual-tone, 10% light fill
  // over a 30% dark stroke. Where it sits under the bars (16:9) it is drawn before them, so every row's glyph knockout
  // clears it behind that row's label and value (S5b role-3 finding); in 1:1 it sits in the header band, drawn before the
  // header so the title prints over it; in 9:16 it has its own band under the bars (S9 role 3).
  const drawTicker = () => drawTickerChrome(ctx, width, height, o, state.periodLabel);
  if (L.tickerFirst) drawTicker();

  const left = width * L.inset;
  drawHeaderChrome(ctx, width, height, o);

  if (!L.tickerFirst) drawTicker();

  // bars — hard mask at the bottom slot edge (MC-D-004 Q4)
  const valuePx = Math.round(u * L.type.value);
  ctx.font = `700 ${valuePx}px ${NARROW}`;
  const measure = measureWith(ctx);
  const widest = tabularLayout(o.widestValueText, measure).width;
  const g = geometry(width, height, o.rows, widest);
  // a row is in play once its slot (label band included) reaches the mask; the clip hides the rest
  const rects = layoutBars(state, g, o.decimals).filter((r) => r.y - g.barOffset < g.maskBottom);
  // falling rows first, rising rows last (on top); ties by series order
  rects.sort((a, b) => b.motion - a.motion || a.index - b.index);
  orderRuns(rects, Math.max(1, Math.round(u * CHANNEL)), g.barOffset);
  const channel = Math.max(1, Math.round(u * CHANNEL));

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, g.maskBottom);
  ctx.clip();
  ctx.textBaseline = "middle";

  // Crossing grammar — MC-E-002 ruling (2026-09-27), all aspects. Bars keep their true positions, riser over faller,
  // with the knockout channel between; every series keeps ≥ 8 px @1080 of its own colour; text is never faded, hidden,
  // clipped or double-printed — label/value blocks are placed by an order-preserving minimum-separation solve and
  // exchange owners on the one frame the row centres change order; rank numerals stay slot-fixed.
  const minBand = Math.max(1, Math.round(u * MIN_BAND));
  const labelPx = Math.round(u * L.type.label);
  const block = textBlock(g, valuePx, labelPx, u);
  if (g.labelAbove) {
    const units = layoutUnits(rects, g, channel, minBand, valuePx, labelPx, u);
    const trackX = Math.round(g.trackX);
    // pass 1 — units: a riser's label band knocks out the full track width (channel on its far side, above); every bar
    // knocks out itself + the channel, then fills its colour
    for (const [k, r] of rects.entries()) {
      const d = units[k]!;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      if (d.bandKnock) ctx.fillRect(trackX, d.top - channel, g.trackW, d.barTop - d.top + channel);
      ctx.fillRect(r.x, d.barTop - channel, r.w + channel, d.bottom - d.barTop + 2 * channel);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = o.colors[r.index] ?? r.color;
      ctx.fillRect(r.x, d.barTop, r.w, d.bottom - d.barTop);
    }
    // pass 2 — text as at rest: the label left on its band, the value at the tip; each knocks out its glyphs (+ channel)
    for (const [k, r] of rects.entries()) {
      const d = units[k]!;
      if (d.alpha <= 0) continue;
      ctx.globalAlpha = d.alpha;
      ctx.font = `700 ${valuePx}px ${NARROW}`;
      const val = tabularLayout(r.valueText, measure);
      const valueX = r.x + r.w + g.gutter;
      ctx.font = `${ty.label} ${labelPx}px ${SANS}`;
      const label = ellipsize(ctx, r.name, width * (1 - SAFE) - r.x);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 2 * channel;
      ctx.lineJoin = "round";
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(label, r.x, d.labelY);
      ctx.strokeText(label, r.x, d.labelY);
      ctx.textBaseline = "middle";
      ctx.font = `700 ${valuePx}px ${NARROW}`;
      drawTabular(ctx, val, valueX, d.valueY);
      for (const gl of val.glyphs) ctx.strokeText(gl.ch, valueX + gl.x, d.valueY);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = ty.text;
      ctx.font = `${ty.label} ${labelPx}px ${SANS}`;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(label, r.x, d.labelY);
      ctx.textBaseline = "middle";
      ctx.font = `700 ${valuePx}px ${NARROW}`;
      drawTabular(ctx, val, valueX, d.valueY);
      ctx.globalAlpha = 1;
    }
  } else {
    const disp = holdBands(rects, channel, minBand);
    const textY = placeText(rects, block, g, u);
    // pass 1 — bars: each knocks out itself + the channel from everything drawn before it, then fills
    for (const [k, r] of rects.entries()) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      ctx.fillRect(
        r.x,
        disp[k]!.top - channel,
        r.w + channel,
        disp[k]!.bottom - disp[k]!.top + 2 * channel,
      );
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = o.colors[r.index] ?? r.color;
      ctx.fillRect(r.x, disp[k]!.top, r.w, disp[k]!.bottom - disp[k]!.top);
    }

    // pass 2 — text, above every bar: each block knocks out its glyphs (+ channel) from bars and the ticker behind it,
    // then draws at full alpha. A row only partly inside the mask (entering or leaving) fades as the matte reaches its
    // glyphs — it is never sliced (S9).
    for (const [k, r] of rects.entries()) {
      const ty0 = textY[k]!;
      const cy = ty0.cy;
      const alpha = ty0.alpha;
      if (alpha <= 0) continue;
      ctx.font = `700 ${valuePx}px ${NARROW}`;
      const val = tabularLayout(r.valueText, measure);
      const valueX = r.x + r.w + g.gutter;
      // label: right-aligned in its column on the text line (label-above layouts take the rule-8 branch)
      const labelX = g.labelRight;
      const labelY = cy;
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 2 * channel;
      ctx.lineJoin = "round";
      ctx.font = `${ty.label} ${labelPx}px ${SANS}`;
      const label = ellipsize(ctx, r.name, width * L.labelW);
      ctx.textAlign = "right";
      // glyph-shaped knockout (+ channel), as the values have — never a ground-colour plate cut into a data mark
      ctx.fillText(label, labelX, labelY);
      ctx.strokeText(label, labelX, labelY);
      ctx.textAlign = "left";
      ctx.font = `700 ${valuePx}px ${NARROW}`;
      drawTabular(ctx, val, valueX, cy);
      for (const gl of val.glyphs) ctx.strokeText(gl.ch, valueX + gl.x, cy);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = ty.text;
      ctx.textAlign = "right";
      ctx.font = `${ty.label} ${labelPx}px ${SANS}`;
      ctx.fillText(label, labelX, labelY);
      ctx.textAlign = "left";
      ctx.font = `700 ${valuePx}px ${NARROW}`;
      drawTabular(ctx, val, valueX, cy);
      ctx.globalAlpha = 1;
    }
  }
  // rank numerals belong to the slots, not the bars: the column never has a gap mid-crossing
  ctx.fillStyle = ty.dim;
  ctx.textAlign = g.labelAbove ? "left" : "right";
  ctx.font = `400 ${Math.round(u * L.type.rank)}px ${MONO}`;
  for (let slot = 0; slot < g.rows; slot++) {
    const cy = Math.round(g.boxTop + slot * g.pitch + g.barOffset) + Math.round(g.fill) / 2;
    ctx.fillText(
      String(slot + 1).padStart(2, "0"),
      g.labelAbove ? width * L.inset : g.rankRight,
      cy,
    );
  }
  ctx.restore();

  // watermark — on by default, the only Motionchart element on the canvas, same path in preview and
  // export. Ground-aware (Round-2: "ground-aware or dual-tone"): on a known ground a single tone at 40%;
  // on a transparent export, where the plate is unknown, dual-tone — 55% dark stroke under a 40% light
  // fill (stage spec: floor 2.49:1 on any tested plate).
  drawWatermarkChrome(ctx, width, height, o);

  drawGroundChrome(ctx, width, height, o);
  ctx.restore();
}

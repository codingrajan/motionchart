// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Line reveal draw (S11, specs/line-reveal.md, MC-D-019): one draw path for preview and export, as the bar race (D-018).
// lineLayout is pure — every probe reads it — and drawLineFrame paints exactly what it returns.
//
// Compositing follows the bar race's alpha-integrity rule (D-028). Content goes onto a clear canvas in this order: header,
// ghost ticker, axes, then the lines. Each later line knocks a channel out of everything before it (MC-D-019 D8: always).
// The dots follow, each knocking out a 3 px ring, and then the labels, which knock out their own glyphs and add the
// channel. The solid ground goes under everything last, so a transparent export has no ground pixels.
import type { LineFrame, LineReveal } from "./lineReveal";
import { cubicAt, monotoneSlopes } from "./lineReveal";
import {
  CHANNEL,
  type ChromeOpts,
  MONO,
  NARROW,
  SAFE,
  SANS,
  TYPE,
  drawGroundChrome,
  drawHeaderChrome,
  drawTabular,
  drawTickerChrome,
  drawWatermarkChrome,
  formatValue,
} from "./render";
import { tabularLayout } from "./tabular";

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Measure = (font: string, text: string) => number;

const PX = (px: number) => px / 1080;
export const LABEL_CLEAR = 4; // px @1080 between label blocks (the MC-E-002 text rule)
const L16 = {
  inset: 0.1,
  plotTop: 0.36,
  plotBottom: 0.86,
  line: PX(6),
  othersLine: PX(4),
  dot: PX(9),
  ring: PX(3),
  axisType: PX(20),
  name: PX(28),
  value: PX(42), // 1.5 × the name (03 §5, MC-D-019 D1)
  swatchW: PX(16),
  swatchH: PX(6),
  labelGap: PX(16), // dot → label, and plot end → gutter
  leaderAt: 12, // px @1080: a leader when a label sits further than this from its dot
  nameMax: 0.14, // of width: longer names ellipsize (the gutter cap)
};

// Deterministic metrics for the probes: the recording context's 0.55 em per character.
export const stubMeasure: Measure = (font, text) => {
  const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
  return [...text].length * px * 0.55;
};

export function ctxMeasure(ctx: Ctx2D): Measure {
  return (font, text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
}

export interface LinePath {
  index: number;
  // cubic Bézier segments in px, each [c1x, c1y, c2x, c2y, x, y], from `start`
  start: [number, number];
  segs: [number, number, number, number, number, number][];
  end: [number, number];
  width: number;
}

export interface LineLabel {
  index: number;
  x: number; // swatch left
  cy: number;
  name: string;
  valueText: string;
  nameX: number;
  valueX: number;
  right: number;
  leader: boolean;
}

export interface AxisLabel {
  text: string;
  x: number;
  y: number;
}

export interface LineLayout {
  p: number;
  u: number;
  plotX0: number;
  plotX1: number;
  plotY0: number;
  plotY1: number;
  gutterX: number;
  tipX: number;
  xLabelTop: number;
  half: number; // half a label block
  X: (p: number) => number;
  Y: (v: number) => number;
  hairlines: number[]; // px y
  zeroY: number | null;
  yLabels: AxisLabel[]; // right-aligned at x
  xLabels: AxisLabel[]; // centred at x, top at y
  paths: LinePath[];
  // y is clamped to the plot; offscale says which edge an Others line left through (−1 top, 1 bottom)
  dots: { index: number; x: number; y: number; r: number; offscale: -1 | 0 | 1 }[];
  labels: LineLabel[];
  fonts: { axis: string; name: string; value: string };
}

function ellipsizeM(measure: Measure, font: string, text: string, max: number): string {
  if (measure(font, text) <= max) return text;
  let s = text;
  while (s.length > 1 && measure(font, `${s}…`) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

function tickText(v: number, step: number): string {
  const d = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step) - 1e-9));
  return (Math.abs(v) < 1e-12 ? 0 : v).toFixed(d);
}

// Order-preserving minimum-separation stack (the MC-E-002 solve): the isotonic regression of t[i] − i·sep, then held
// inside [lo, hi]. targets are in stack order (top first); returns centres.
export function stack(targets: readonly number[], sep: number, lo: number, hi: number): number[] {
  const m = targets.length;
  const blocks: { sum: number; n: number }[] = [];
  for (const [i, t] of targets.entries()) {
    blocks.push({ sum: t - i * sep, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1]!;
      const a = blocks[blocks.length - 2]!;
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.pop();
      a.sum += b.sum;
      a.n += b.n;
    }
  }
  const zmax = hi - (m - 1) * sep;
  const out: number[] = [];
  for (const b of blocks) {
    const z = Math.min(Math.max(b.sum / b.n, lo), zmax);
    for (let k = 0; k < b.n; k++) out.push(z + out.length * sep);
  }
  return out;
}

export function lineLayout(
  lr: LineReveal,
  f: LineFrame,
  width: number,
  height: number,
  measure: Measure,
  labelWeight = 500,
): LineLayout {
  const u = Math.min(width, height);
  const K = lr.periods.length - 1;
  const fonts = {
    axis: `400 ${Math.round(u * L16.axisType)}px ${MONO}`,
    name: `${labelWeight} ${Math.round(u * L16.name)}px ${SANS}`,
    value: `700 ${Math.round(u * L16.value)}px ${NARROW}`,
  };
  const valueW = (s: string) => tabularLayout(s, (c) => measure(fonts.value, c)).width;
  const { lo, hi, step, ticks } = lr.domain;

  // y-label column, right-aligned; the plot starts 12 px after it
  const left = width * L16.inset;
  const tickTexts = [lo, ...ticks].map((v) => tickText(v, step));
  const colW = Math.max(...tickTexts.map((s) => measure(fonts.axis, s)));
  const plotX0 = left + colW + u * PX(12);
  // gutter: sized to the widest label, its right edge at title-safe
  const nameMax = width * L16.nameMax;
  const names = lr.series.map((s) => ellipsizeM(measure, fonts.name, s.name, nameMax));
  const nameW = Math.max(...names.map((s) => measure(fonts.name, s)));
  const all = lr.series.flatMap((s) => s.values);
  const valW = Math.max(
    valueW(formatValue(Math.min(...all), lr.decimals)),
    valueW(formatValue(Math.max(...all), lr.decimals)),
  );
  const pad = u * PX(8);
  const gap = u * PX(12);
  const labelW = u * L16.swatchW + pad + nameW + gap + valW;
  const plotX1 = width * (1 - SAFE) - labelW - u * L16.labelGap;
  const gutterX = plotX1 + u * L16.labelGap;
  const plotY0 = height * L16.plotTop;
  const plotY1 = height * L16.plotBottom;
  const X = (p: number) => (p >= K ? plotX1 : plotX0 + (p / K) * (plotX1 - plotX0));
  const Y = (v: number) => plotY1 - ((v - lo) / (hi - lo)) * (plotY1 - plotY0);

  const xLabelTop = plotY1 + u * PX(30);
  const hairlines = ticks.map(Y);
  const zeroY = lr.domain.zero ? Y(0) : null;
  const yLabels = [lo, ...ticks].map((v, i) => ({
    text: tickTexts[i]!,
    x: left + colW,
    y: Y(v),
  }));
  // x labels: the first, the last and at most 4 between, on one even step of periods
  const xStep = Math.max(1, Math.ceil(K / 5));
  const xIdx: number[] = [];
  for (let k = 0; k < K; k += xStep) xIdx.push(k);
  if (xIdx.length > 1 && K - xIdx[xIdx.length - 1]! < xStep / 2) xIdx.pop();
  xIdx.push(K);
  const xLabels = xIdx.map((k) => ({ text: lr.periods[k]!, x: X(k), y: xLabelTop }));

  // lines: Hermite → Bézier per period, the last one split at the tip (de Casteljau)
  const p = f.p;
  const tipX = X(p);
  const paths: LinePath[] = lr.series.map((s, j) => {
    const ys = s.values;
    const ms = monotoneSlopes(ys);
    const segs: LinePath["segs"] = [];
    const full = Math.min(Math.floor(p + 1e-12), K);
    const pt = (k: number, v: number): [number, number] => [X(k), Y(v)];
    for (let k = 0; k < full; k++) {
      const c1 = pt(k + 1 / 3, ys[k]! + ms[k]! / 3);
      const c2 = pt(k + 2 / 3, ys[k + 1]! - ms[k + 1]! / 3);
      const e = pt(k + 1, ys[k + 1]!);
      segs.push([c1[0], c1[1], c2[0], c2[1], e[0], e[1]]);
    }
    let end = pt(full, ys[full]!);
    const w = p - full;
    if (full < K && w > 1e-12) {
      const P0 = pt(full, ys[full]!);
      const P1 = pt(full + 1 / 3, ys[full]! + ms[full]! / 3);
      const P2 = pt(full + 2 / 3, ys[full + 1]! - ms[full + 1]! / 3);
      const lerp = (a: [number, number], b: [number, number]): [number, number] => [
        a[0] + (b[0] - a[0]) * w,
        a[1] + (b[1] - a[1]) * w,
      ];
      const q1 = lerp(P0, P1);
      const r1 = lerp(P1, P2);
      const q2 = lerp(q1, r1);
      end = [tipX, Y(cubicAt(ys, ms, p))];
      segs.push([q1[0], q1[1], q2[0], q2[1], end[0], end[1]]);
    }
    return {
      index: j,
      start: pt(0, ys[0]!),
      segs,
      end,
      width: u * (s.others ? L16.othersLine : L16.line),
    };
  });
  const dots = paths.map((ph) => {
    const y = ph.end[1];
    const offscale: -1 | 0 | 1 = y < plotY0 ? -1 : y > plotY1 ? 1 : 0;
    return {
      index: ph.index,
      x: ph.end[0],
      y: Math.min(Math.max(y, plotY0), plotY1),
      r: u * L16.dot,
      offscale,
    };
  });

  // labels: stacked by continuous rank, each as near its dot as the stack allows
  const half = Math.round(u * L16.value) / 2;
  const sep = 2 * half + u * PX(LABEL_CLEAR);
  const byRank = [...f.lines].sort((a, b) => a.rank - b.rank || a.index - b.index);
  const cys = stack(
    byRank.map((l) => dots[l.index]!.y),
    sep,
    Math.max(height * SAFE + half, plotY0 - half),
    xLabelTop - half - u * PX(4),
  );
  const labelX = tipX + u * L16.labelGap;
  const labels: LineLabel[] = byRank.map((l, k) => {
    const name = names[l.index]!;
    const valueText = formatValue(l.value, lr.decimals);
    const nameX = labelX + u * L16.swatchW + pad;
    // values share one column (the gutter was sized for it), so the numbers read as a list
    const valueX = nameX + nameW + gap;
    const cy = cys[k]!;
    return {
      index: l.index,
      x: labelX,
      cy,
      name,
      valueText,
      nameX,
      valueX,
      right: valueX + valueW(valueText),
      leader: Math.abs(cy - dots[l.index]!.y) > L16.leaderAt * (u / 1080),
    };
  });

  return {
    p,
    u,
    plotX0,
    plotX1,
    plotY0,
    plotY1,
    gutterX,
    tipX,
    xLabelTop,
    half,
    X,
    Y,
    hairlines,
    zeroY,
    yLabels,
    xLabels,
    paths,
    dots,
    labels,
    fonts,
  };
}

export interface LineDrawOpts extends ChromeOpts {
  colors: readonly string[]; // per LineReveal.series
}

export function drawLineFrame(
  ctx: Ctx2D,
  lr: LineReveal,
  f: LineFrame,
  width: number,
  height: number,
  o: LineDrawOpts,
): void {
  const ty = TYPE[o.variant];
  const u = Math.min(width, height);
  const channel = Math.max(1, Math.round(u * CHANNEL));
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";
  ctx.textAlign = "left";
  drawHeaderChrome(ctx, width, height, o);
  drawTickerChrome(ctx, width, height, o, f.periodLabel);

  const lay = lineLayout(lr, f, width, height, ctxMeasure(ctx), ty.label);
  const hair = Math.max(1, Math.round(u / 1080));
  const rule = (y: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.fillRect(lay.plotX0, Math.round(y - hair / 2), lay.plotX1 - lay.plotX0, hair);
  };
  // axes — hairlines at 30 %, the baseline at 50 %, a zero line at 60 % when the data crosses zero
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = ty.neutral;
  for (const y of lay.hairlines) rule(y, 0.3);
  rule(lay.plotY1, 0.5);
  if (lay.zeroY !== null) rule(lay.zeroY, 0.6);
  ctx.globalAlpha = 1;
  const knockText = (text: string, x: number, y: number) => {
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2 * channel;
    ctx.lineJoin = "round";
    ctx.fillText(text, x, y);
    ctx.strokeText(text, x, y);
    ctx.globalCompositeOperation = "source-over";
  };
  ctx.font = lay.fonts.axis;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (const l of lay.yLabels) {
    knockText(l.text, l.x, l.y);
    ctx.fillStyle = ty.dim;
    ctx.fillText(l.text, l.x, l.y);
  }
  ctx.textBaseline = "top";
  ctx.textAlign = "center";
  for (const l of lay.xLabels) {
    knockText(l.text, l.x, l.y);
    ctx.fillStyle = ty.dim;
    ctx.fillText(l.text, l.x, l.y);
  }

  // lines — each knocks its path + the channel out of everything before it, then strokes
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const trace = (ph: (typeof lay.paths)[number]) => {
    ctx.beginPath();
    ctx.moveTo(ph.start[0], ph.start[1]);
    for (const s of ph.segs) ctx.bezierCurveTo(s[0], s[1], s[2], s[3], s[4], s[5]);
    if (!ph.segs.length) ctx.lineTo(ph.start[0], ph.start[1]);
  };
  const others = new Set(lr.series.flatMap((s, j) => (s.others ? [j] : [])));
  for (const ph of lay.paths) {
    // Others may run off-scale (MC-D-021): its line is held to the plot band
    const clip = others.has(ph.index);
    if (clip) {
      ctx.save();
      ctx.beginPath();
      // whole-pixel edges: element and offscreen canvases antialias a fractional clip differently (S9, and here: preview ≠
      // export at plotY0 = 388.8 until snapped)
      const top = Math.floor(lay.plotY0);
      ctx.rect(0, top, width, Math.ceil(lay.plotY1) - top);
      ctx.clip();
    }
    trace(ph);
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = ph.width + 2 * channel;
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = o.colors[ph.index]!;
    ctx.lineWidth = ph.width;
    ctx.stroke();
    if (clip) ctx.restore();
  }
  // dots — a 3 px knockout ring, then the fill
  const ring = u * L16.ring;
  // an off-scale Others gets a triangle on the edge it left through, pointing off the plot, in place of its dot
  const mark = (d: (typeof lay.dots)[number], grow: number) => {
    ctx.beginPath();
    if (d.offscale === 0) ctx.arc(d.x, d.y, d.r + grow, 0, 2 * Math.PI);
    else {
      const s = d.offscale;
      const r = d.r + grow;
      ctx.moveTo(d.x, d.y + s * r);
      ctx.lineTo(d.x - r, d.y - s * r * 0.6);
      ctx.lineTo(d.x + r, d.y - s * r * 0.6);
      ctx.closePath();
    }
    ctx.fill();
  };
  for (const d of lay.dots) {
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    mark(d, ring);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = o.colors[d.index]!;
    mark(d, 0);
  }

  // labels — leader, then swatch · name · value, each knocking out what it covers
  const valueMeasure = (c: string) => ctx.measureText(c).width;
  for (const l of lay.labels) {
    const d = lay.dots.find((x) => x.index === l.index)!;
    if (l.leader) {
      const a = Math.atan2(l.cy - d.y, l.x - d.x);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = ty.neutral;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = hair;
      ctx.beginPath();
      ctx.moveTo(d.x + (d.r + ring) * Math.cos(a), d.y + (d.r + ring) * Math.sin(a));
      ctx.lineTo(l.x - u * PX(2), l.cy);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const sw = u * L16.swatchW;
    const sh = u * L16.swatchH;
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    ctx.fillRect(l.x - channel, l.cy - sh / 2 - channel, sw + 2 * channel, sh + 2 * channel);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = lay.fonts.name;
    knockText(l.name, l.nameX, l.cy);
    ctx.font = lay.fonts.value;
    const val = tabularLayout(l.valueText, valueMeasure);
    ctx.globalCompositeOperation = "destination-out";
    drawTabular(ctx, val, l.valueX, l.cy);
    for (const g of val.glyphs) ctx.strokeText(g.ch, l.valueX + g.x, l.cy);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = o.colors[l.index]!;
    ctx.fillRect(l.x, l.cy - sh / 2, sw, sh);
    ctx.fillStyle = ty.text;
    ctx.font = lay.fonts.name;
    ctx.fillText(l.name, l.nameX, l.cy);
    ctx.font = lay.fonts.value;
    drawTabular(ctx, val, l.valueX, l.cy);
  }

  drawWatermarkChrome(ctx, width, height, o);
  drawGroundChrome(ctx, width, height, o);
  ctx.restore();
}

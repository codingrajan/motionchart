// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// MC-E-002 ruling (2026-09-27): the crossing grammar, probed on every frame from the renderer's own draw calls, in every
// aspect. Each probe also asserts it saw the thing it guards (law 6): displaced text, held bands, exchanges.
//  (a) every series whose bar is fully inside the mask draws its label and its value at alpha 1;
//  (b) no two rows' text blocks intersect, and they keep ≥ 4 px @1080 clear (em-box model, as the renderer places them);
//  (c) every such series shows ≥ 8 px @1080 of its own colour, clear of every knockout, in some column of its bar;
//  (d) text lines move by a bounded amount per frame; a series' line jumps only on the frame its row exchanges order;
//  (e) the displacement is the least that satisfies (b): in every run of blocks held at exactly the minimum separation
//      (rows fully inside, clear of the mask), the displacements from the bar centres sum to zero — the least-squares
//      optimality condition; an "only push up" placement satisfies (b) and fails this;
//  (f) rule 7: the colours read in text order, one span per series; (g) no glyph (label or value) of any series lies on
//      another series' bar — both every-frame zeros (MC-E-004 ruling: the pinned exceptions are removed, not re-pinned);
//  (h) text order never contradicts the printed values;
//  (i) rule 8, label-above layouts: a row no later-drawn row overlaps (the riser) keeps its label at its at-rest offset
//      from its own bar; (j) rule 8: every row in a label-above layout that is fully inside shows its label at alpha 1
//      and ≥ 8 px of its colour (the faller's held minimum).
import { appendFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE, type BarRaceData, DOUBLE_CROSS_FIXTURE } from "../data/barRace";
import { drawAt } from "./frameLoop";
import { recordingCtx } from "./recordingCtx";
import { LAYOUTS, aspectOf, formatValue, geometry, layoutBars } from "./render";
import { tabularLayout } from "./tabular";
import { DEFAULT_CFG, type Timeline, buildTimeline } from "./timeline";

const tl = buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG);

interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
interface Row {
  name: string;
  alpha: number;
  label?: { y: number; px: number; base: string; x0: number; x1: number };
  values: { y: number; px: number; base: string; x0: number; x1: number }[];
  text: string; // the value's digits as drawn
}
interface Frame {
  rows: Row[];
  // in draw order: fills (with colour) and knockouts; text marks a glyph-shaped knockout (text pass), not a bar's
  ops: { kind: "fill" | "knock"; color?: string; r: Rect; text?: boolean }[];
}

const box = (y: number, px: number, base: string) =>
  base === "alphabetic" ? [y - 0.8 * px, y + 0.25 * px] : [y - px / 2, y + px / 2];

function parse(log: string[]): Frame {
  let op = "source-over";
  let alpha = 1;
  let px = 10;
  let family = "";
  let base = "alphabetic";
  let align = "left";
  let fill = "";
  let lineWidth = 0;
  let clipped = false; // only the rows' clip region (the bars box) is parsed
  const rows: Row[] = [];
  const ops: Frame["ops"] = [];
  for (const line of log) {
    const set = /^(\w+)=(.*)$/.exec(line);
    if (set) {
      const [, k, v] = set as unknown as [string, string, string];
      if (k === "globalCompositeOperation") op = v;
      else if (k === "globalAlpha") alpha = Number(v);
      else if (k === "font") {
        px = Number(/(\d+)px/.exec(v)![1]);
        family = /"([^"]+)"/.exec(v)![1]!;
      } else if (k === "textBaseline") base = v;
      else if (k === "textAlign") align = v;
      else if (k === "fillStyle") fill = v;
      else if (k === "lineWidth") lineWidth = Number(v);
      continue;
    }
    if (line === "clip()") clipped = true;
    if (line === "restore()" && clipped) break;
    if (!clipped) continue;
    const fr = /^fillRect\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)$/.exec(line);
    if (fr) {
      const [x, y, w, h] = fr.slice(1).map(Number) as [number, number, number, number];
      const r = { x0: x, x1: x + w, y0: y, y1: y + h };
      if (op === "destination-out") ops.push({ kind: "knock", r });
      else if (op === "source-over" && /^#[0-9A-F]{6}$/i.test(fill))
        ops.push({ kind: "fill", color: fill, r });
      continue;
    }
    const ft = /^(fill|stroke)Text\((.*),([-\d.]+),([-\d.]+)\)$/.exec(line);
    if (!ft) continue;
    const [, how, text, xs, ys] = ft as unknown as [string, string, string, string, string];
    const x = Number(xs);
    const y = Number(ys);
    const w = [...text].length * px * 0.55;
    const [b0, b1] = box(y, px, base);
    const pad = how === "stroke" ? lineWidth / 2 : 0;
    const x0 = align === "right" ? x - w : x;
    if (op === "destination-out") {
      ops.push({
        kind: "knock",
        r: { x0: x0 - pad, x1: x0 + w + pad, y0: b0! - pad, y1: b1! + pad },
        text: true,
      });
      continue;
    }
    if (op !== "source-over" || how !== "fill") continue;
    if (family === "Archivo" && /^Series /.test(text)) {
      rows.push({
        name: text,
        alpha,
        label: { y, px, base, x0, x1: x0 + w },
        values: [],
        text: "",
      });
    } else if (family === "Archivo Narrow" && rows.length && /^[\d.,-]$/.test(text)) {
      rows.at(-1)!.values.push({ y, px, base, x0, x1: x0 + w });
      rows.at(-1)!.text += text;
    }
  }
  return { rows, ops };
}

// the renderer's own geometry for this frame (same measure model as the recording context)
function fullyInside(
  t: Timeline,
  names: readonly string[],
  n: number,
  fps: number,
  w: number,
  h: number,
): Set<string> {
  const L = LAYOUTS[aspectOf(w, h)];
  const vpx = Math.round(Math.min(w, h) * L.type.value);
  const widest = tabularLayout(
    formatValue(t.maxValue, t.decimals),
    (s) => [...s].length * vpx * 0.55,
  ).width;
  const g = geometry(w, h, t.rows, widest);
  return new Set(
    layoutBars(t.seek(n / fps), g, t.decimals)
      .filter((r) => r.y >= g.boxTop - 1e-6 && r.y + r.h <= g.maskBottom)
      .map((r) => names[r.index]!),
  );
}

// the visible spans of a colour at one column, painting fills and knockouts in draw order
function spansAt(ops: Frame["ops"], color: string, x: number): [number, number][] {
  let spans: [number, number][] = [];
  for (const o of ops) {
    if (!(o.r.x0 <= x && o.r.x1 >= x + 1)) continue;
    if (o.kind === "fill" && o.color === color) spans.push([o.r.y0, o.r.y1]);
    else if (o.kind === "knock")
      spans = spans.flatMap(([a, b]) => {
        const out: [number, number][] = [];
        if (o.r.y0 > a) out.push([a, Math.min(b, o.r.y0)]);
        if (o.r.y1 < b) out.push([Math.max(a, o.r.y1), b]);
        return out.filter(([p, q]) => q - p > 0.5);
      });
  }
  // merge touching spans (two fills of one colour meeting edge to edge are one band)
  spans.sort((p, q) => p[0] - q[0]);
  const merged: [number, number][] = [];
  for (const sp of spans) {
    const last = merged.at(-1);
    if (last && sp[0] <= last[1] + 0.5) last[1] = Math.max(last[1], sp[1]);
    else merged.push([sp[0], sp[1]]);
  }
  return merged;
}

function colourRun(ops: Frame["ops"], color: string): number {
  const fills = ops.filter((o) => o.kind === "fill" && o.color === color).map((o) => o.r);
  let best = 0;
  for (const f of fills) {
    for (let x = Math.floor(f.x0) + 1; x < f.x1 - 1; x += 8) {
      // 1D over y at column x: paint in draw order
      let spans: [number, number][] = [];
      for (const o of ops) {
        if (!(o.r.x0 <= x && o.r.x1 >= x + 1)) continue;
        if (o.kind === "fill" && o.color === color) spans.push([o.r.y0, o.r.y1]);
        else
          spans = spans.flatMap(([a, b]) => {
            const out: [number, number][] = [];
            if (o.r.y0 > a) out.push([a, Math.min(b, o.r.y0)]);
            if (o.r.y1 < b) out.push([Math.max(a, o.r.y1), b]);
            return out.filter(([p, q]) => q > p);
          });
      }
      for (const [a, b] of spans) best = Math.max(best, b - a);
    }
  }
  return best;
}

function run(data: BarRaceData, fps: number, w: number, h: number) {
  const t = buildTimeline(data, DEFAULT_CFG);
  const total = Math.round(t.duration * fps);
  const u = Math.min(w, h);
  const minBand = Math.max(1, Math.round((u * 8) / 1080));
  const clear = (u * 4) / 1080;
  const colors = t.colorsFor("dark");
  const failures: string[] = [];
  let displaced = 0;
  const labelOnForeign: number[] = [];
  const orderConflicts: number[] = [];
  let held = 0;
  let exchanges = 0;
  let risers = 0;
  let fallers = 0;
  // the largest one-frame move of a label and of a held unit (colour span centre) on exchange frames, px @1080
  let exLabel = 0;
  let exUnit = 0;
  let prevLabel: Map<string, number> | null = null;
  let prevUnit: Map<string, number> | null = null;
  let prev: Map<string, number> | null = null;
  let prevOrder: string[] | null = null;
  let maxRowStep = 0;
  let prevCentres: number[] | null = null;
  const steps: number[] = [];
  for (let n = 0; n < total; n++) {
    const rec = recordingCtx();
    drawAt(
      rec.ctx,
      { timeline: t, fps, width: w, height: h, ground: "#0B0B0E", text: data, ticker: true },
      n,
    );
    const f = parse(rec.log);
    const inside = fullyInside(
      t,
      data.series.map((x) => x.name),
      n,
      fps,
      w,
      h,
    );
    const byName = new Map(f.rows.map((r) => [r.name, r]));
    // (a)
    for (const name of inside) {
      const r = byName.get(name);
      if (!r || r.alpha !== 1 || r.values.length === 0)
        failures.push(`(a) frame ${n}: ${name} text not at alpha 1`);
    }
    // (b)
    const blocks = f.rows
      .filter((r) => r.alpha > 0)
      .map((r) => {
        const ys = [r.label!, ...r.values].flatMap((t2) => box(t2.y, t2.px, t2.base));
        return {
          name: r.name,
          y0: Math.min(...ys),
          y1: Math.max(...ys),
          line: r.values[0]?.y ?? r.label!.y,
        };
      })
      .sort((p, q) => p.line - q.line);
    // (e) — where rule 3's solve places text. In a label-above layout rule 8 places it instead: the riser's text never
    //     moves off its bar and the faller's rides its held unit, so where two blocks touch the displacements are
    //     one-sided by construction and a least-squares balance cannot hold. (i) and (j) pin that placement (MC-D-023).
    if (!LAYOUTS[aspectOf(w, h)].labelAbove) {
      const g0 = geometry(w, h, t.rows, 0);
      const centre = new Map(
        layoutBars(t.seek(n / fps), g0, t.decimals).map((b) => [
          data.series[b.index]!.name,
          b.y + b.h / 2,
        ]),
      );
      let run2: typeof blocks = [];
      const flush = () => {
        if (
          run2.length >= 2 &&
          run2.every((b) => inside.has(b.name)) &&
          run2.at(-1)!.y1 < g0.maskBottom - 1
        ) {
          const sum = run2.reduce((acc, b) => acc + (b.line - centre.get(b.name)!), 0);
          if (Math.abs(sum) > 0.01 * run2.length)
            failures.push(
              `(e) frame ${n}: ${run2.map((b) => b.name).join("/")} displaced by ${sum.toFixed(2)} in total`,
            );
        }
        run2 = [];
      };
      for (const [i, b] of blocks.entries()) {
        if (i > 0 && Math.abs(b.y0 - blocks[i - 1]!.y1 - clear) > 1e-6) flush();
        run2.push(b);
      }
      flush();
    }
    for (let i = 1; i < blocks.length; i++)
      if (blocks[i]!.y0 - blocks[i - 1]!.y1 < clear - 1e-6)
        failures.push(
          `(b) frame ${n}: ${blocks[i - 1]!.name} / ${blocks[i]!.name} ${(blocks[i]!.y0 - blocks[i - 1]!.y1).toFixed(2)} px apart`,
        );
    // (c)
    const names = data.series.map((s) => s.name);
    for (const name of inside) {
      const run2 = colourRun(f.ops, colors[names.indexOf(name)]!);
      if (run2 < minBand - 1e-6)
        failures.push(`(c) frame ${n}: ${name} shows ${run2.toFixed(2)} px of its colour`);
    }
    const fills = f.ops.filter((o) => o.kind === "fill");
    const bars = layoutBars(t.seek(n / fps), geometry(w, h, t.rows, 0), t.decimals);
    // (f) band order = text order, one span per series, read at a column inside every drawn bar and right of the labels
    {
      const own = new Set([...inside].map((nm) => colors[names.indexOf(nm)]));
      const col = Math.min(...fills.filter((o) => own.has(o.color ?? "")).map((o) => o.r.x1)) - 2;
      const colourAt = [...inside].map((nm) => ({
        nm,
        sp: spansAt(f.ops, colors[names.indexOf(nm)]!, col),
      }));
      for (const c of colourAt)
        if (c.sp.length !== 1)
          failures.push(`(f) frame ${n}: ${c.nm} shows ${c.sp.length} spans of its colour`);
      const byColour = colourAt
        .filter((c) => c.sp.length === 1)
        .sort((p, q) => p.sp[0]![0] + p.sp[0]![1] - (q.sp[0]![0] + q.sp[0]![1]))
        .map((c) => c.nm);
      const byText = blocks.map((b) => b.name).filter((nm) => byColour.includes(nm));
      if (byColour.join() !== byText.join()) orderConflicts.push(n);
    }
    // (h) on a paused frame the text order never contradicts the values it prints: a row printing a larger value is
    //     never below one printing a smaller value (S3 r2 review, f0625)
    {
      const shown = f.rows
        .filter((q) => q.alpha > 0 && inside.has(q.name) && q.values.length)
        .map((q) => ({ name: q.name, line: q.values[0]!.y, v: Number(q.text) }))
        .sort((p, q) => p.line - q.line);
      for (let i = 1; i < shown.length; i++)
        if (shown[i]!.v > shown[i - 1]!.v)
          failures.push(
            `(h) frame ${n}: ${shown[i - 1]!.name} ${shown[i - 1]!.v} printed above ${shown[i]!.name} ${shown[i]!.v}`,
          );
    }
    // (g) no glyph box — label or value — lies on another series' displayed bar: the bar as the bar pass leaves it. A
    //     glyph punched into a foreign bar is still a glyph on that bar (the MC-E-004 ruling's f1141), so the text pass's
    //     own glyph knockouts are not subtracted
    const barOps = f.ops.filter((o) => !o.text);
    for (const r of f.rows.filter((q) => q.alpha > 0 && inside.has(q.name))) {
      const mine = colors[names.indexOf(r.name)];
      for (const gl of [r.label!, ...r.values]) {
        const [b0, b1] = box(gl.y, gl.px, gl.base);
        for (const c of new Set(fills.map((o) => o.color))) {
          if (c === mine) continue;
          for (let x = Math.ceil(gl.x0); x < gl.x1; x += 2) {
            if (spansAt(barOps, c!, x).some(([a, b]) => a < b1! - 0.5 && b > b0! + 0.5)) {
              labelOnForeign.push(n);
              break;
            }
          }
        }
      }
    }
    if (
      fills.some((o) =>
        bars.every((b) => Math.abs(b.y - o.r.y0) > 0.5 || Math.abs(b.y + b.h - o.r.y1) > 0.5),
      )
    )
      held++;
    // (i) rule 8: an uncovered row's label keeps its at-rest offset (baseline 10 px @1080 above its own bar's top)
    if (LAYOUTS[aspectOf(w, h)].labelAbove) {
      const g = geometry(w, h, t.rows, 0);
      const drawOrder = [...bars].sort((a, b) => b.motion - a.motion || a.index - b.index);
      for (const [k, b] of drawOrder.entries()) {
        const unit = (q: typeof b) => [q.y - g.barOffset, q.y + q.h] as const;
        const [u0, u1] = unit(b);
        const covered = drawOrder
          .slice(k + 1)
          .some((c) => unit(c)[0] - clear < u1 && unit(c)[1] + clear > u0);
        const overlapsAny = bars.some(
          (c) => c !== b && unit(c)[0] - clear < u1 && unit(c)[1] + clear > u0,
        );
        const r = byName.get(names[b.index]!);
        if (!covered && overlapsAny && r?.label && inside.has(r.name)) {
          risers++;
          const off = r.label.y - b.y;
          if (Math.abs(off + (u * 10) / 1080) > 0.5)
            failures.push(`(i) frame ${n}: riser ${r.name} label offset ${off.toFixed(2)}`);
        }
      }
      // (j) the faller's held minimum: label at alpha 1 and ≥ 8 px of colour (a) and (c) cover rows fully inside; here the
      //     rows that are covered by a later-drawn unit are counted, so the probe shows it saw fallers
      for (const [k, b] of drawOrder.entries()) {
        const u0 = b.y - g.barOffset;
        const u1 = b.y + b.h;
        if (
          inside.has(names[b.index]!) &&
          drawOrder
            .slice(k + 1)
            .some((c) => c.y - g.barOffset - clear < u1 && c.y + c.h + clear > u0)
        ) {
          fallers++;
          const r = byName.get(names[b.index]!);
          if (!r || r.alpha !== 1)
            failures.push(`(j) frame ${n}: faller ${names[b.index]} label not at alpha 1`);
          if (colourRun(f.ops, colors[b.index]!) < minBand - 1e-6)
            failures.push(`(j) frame ${n}: faller ${names[b.index]} under ${minBand} px of colour`);
        }
      }
    }
    // colour span centres at the probe column, for the exchange table
    const unitNow = new Map<string, number>();
    {
      const own = [...inside].map((nm) => colors[names.indexOf(nm)]!);
      const xs = fills.filter((o) => own.includes(o.color ?? "")).map((o) => o.r.x1);
      if (xs.length) {
        const col = Math.min(...xs) - 2;
        for (const nm of inside) {
          const sp = spansAt(f.ops, colors[names.indexOf(nm)]!, col);
          if (sp.length === 1) unitNow.set(nm, (sp[0]![0] + sp[0]![1]) / 2);
        }
      }
    }
    // (d)
    const lines = new Map(blocks.map((b) => [b.name, b.line]));
    const order = blocks.map((b) => b.name);
    const centres = bars.map((b) => b.y + b.h / 2);
    if (prevCentres)
      for (const [i, c] of centres.entries())
        maxRowStep = Math.max(maxRowStep, Math.abs(c - prevCentres[i]!));
    prevCentres = centres;
    if (prev && prevOrder) {
      const swapped = new Set<string>();
      const common = order.filter((o) => prevOrder!.includes(o));
      const pc = prevOrder.filter((o) => common.includes(o));
      common.forEach((o, i) => {
        if (pc[i] !== o) swapped.add(o);
      });
      if (swapped.size) exchanges++;
      for (const name of swapped) {
        const lb = f.rows.find((r) => r.name === name)?.label?.y;
        const pl = prevLabel?.get(name);
        if (lb !== undefined && pl !== undefined) exLabel = Math.max(exLabel, Math.abs(lb - pl));
        const uc = unitNow.get(name);
        const pu = prevUnit?.get(name);
        if (uc !== undefined && pu !== undefined) exUnit = Math.max(exUnit, Math.abs(uc - pu));
      }
      for (const [name, y] of lines) {
        const p = prev.get(name);
        if (p !== undefined && !swapped.has(name)) steps.push(Math.abs(y - p));
      }
    }
    for (const b of f.rows.filter((r) => r.alpha > 0)) {
      const bar = bars[names.indexOf(b.name)];
      if (bar && Math.abs((b.values[0]?.y ?? 0) - (bar.y + bar.h / 2)) > 0.5) {
        displaced++;
        break;
      }
    }
    prev = lines;
    prevOrder = order;
    prevLabel = new Map(f.rows.filter((r) => r.label).map((r) => [r.name, r.label!.y]));
    prevUnit = unitNow;
  }
  return {
    labelOnForeign: [...new Set(labelOnForeign)],
    orderConflicts,
    failures,
    displaced,
    held,
    exchanges,
    maxStep: Math.max(0, ...steps),
    maxRowStep,
    total,
    risers,
    fallers,
    exLabel: (exLabel * 1080) / u,
    exUnit: (exUnit * 1080) / u,
  };
}

const CASES: [string, BarRaceData, number, number, number][] = [
  ["16:9 @30", BAR_RACE_FIXTURE, 30, 1920, 1080],
  ["16:9 @23.976", BAR_RACE_FIXTURE, 24000 / 1001, 1920, 1080],
  ["9:16 @30", BAR_RACE_FIXTURE, 30, 1080, 1920],
  ["1:1 @30", BAR_RACE_FIXTURE, 30, 1080, 1080],
  // law 6: a row that is faller to one neighbour and riser to another inside one window (frames 894–908 @30) — in every
  // aspect (MC-E-004 ruling: "the same three-way window at 9:16 and 1:1")
  ["16:9 @30 double-cross fixture", DOUBLE_CROSS_FIXTURE, 30, 1920, 1080],
  ["9:16 @30 double-cross fixture", DOUBLE_CROSS_FIXTURE, 30, 1080, 1920],
  ["1:1 @30 double-cross fixture", DOUBLE_CROSS_FIXTURE, 30, 1080, 1080],
];

describe("crossing grammar — every frame (MC-E-002 ruling, rules 7 and 8 of MC-E-004)", () => {
  for (const [label, data, fps, w, h] of CASES) {
    it(`${label}: text at alpha 1, blocks ≥ 4 px apart, ≥ 8 px of colour, bounded text motion`, () => {
      const r = run(data, fps, w, h);
      console.log(
        `CROSSING ${label} frames=${r.total} displaced=${r.displaced} held=${r.held} exchanges=${r.exchanges} maxTextStep=${r.maxStep.toFixed(2)} maxRowStep=${r.maxRowStep.toFixed(2)} failures=${r.failures.length}`,
      );
      console.log(
        `GLYPH-ON-FOREIGN-BAR ${label}: ${r.labelOnForeign.length} frames ${r.labelOnForeign.slice(0, 30).join(",")} | ORDER-CONFLICT ${r.orderConflicts.length} frames ${r.orderConflicts.slice(0, 30).join(",")}`,
      );
      console.log(
        `EXCHANGE-MOVES ${label}: label=${r.exLabel.toFixed(2)}px unit=${r.exUnit.toFixed(2)}px @1080 risers=${r.risers} fallers=${r.fallers}`,
      );
      // evidence: the full frame lists, one JSON line per case (CROSSING_OUT=<file>)
      if (process.env.CROSSING_OUT)
        appendFileSync(
          process.env.CROSSING_OUT,
          `${JSON.stringify({ case: label, orderConflicts: r.orderConflicts, glyphOnForeignBar: r.labelOnForeign, failures: r.failures.length, exchangeMoves: { label: r.exLabel, unit: r.exUnit } })}\n`,
        );
      const kinds = new Map<string, number>();
      for (const f of r.failures) kinds.set(f.slice(0, 3), (kinds.get(f.slice(0, 3)) ?? 0) + 1);
      console.log(`FAILURE-KINDS ${label}: ${[...kinds].map(([k, v]) => `${k}×${v}`).join(" ")}`);
      expect(r.failures.slice(0, 10)).toEqual([]);
      // (f) and (g): every-frame zeros, no pinned exceptions
      expect(r.orderConflicts).toEqual([]);
      expect(r.labelOnForeign).toEqual([]);
      if (LAYOUTS[aspectOf(w, h)].labelAbove) {
        expect(r.risers).toBeGreaterThan(0);
        expect(r.fallers).toBeGreaterThan(0);
      }
      // (d): a text line never moves more than twice the fastest row does in one frame
      expect(r.maxStep).toBeLessThanOrEqual(2 * r.maxRowStep + 1e-6);
      // law 6: the probes saw the events they guard
      expect(r.displaced).toBeGreaterThan(0);
      expect(r.held).toBeGreaterThan(0);
      expect(r.exchanges).toBeGreaterThan(0);
    }, 120_000); // every frame × 5 cases: seconds alone, longer under the ring's load
  }
  it("the double-cross fixture has a row that is riser to one neighbour and faller to another at once", () => {
    const t = buildTimeline(DOUBLE_CROSS_FIXTURE, DEFAULT_CFG);
    const both: number[] = [];
    for (let n = 0; n < 1799; n++) {
      const a = t.seek(n / 30).bars;
      const b = t.seek((n + 1) / 30).bars;
      for (const i of a) {
        const rel = a
          .filter((j) => j.index !== i.index && Math.abs(i.rank - j.rank) < 1)
          .map((j) => b[i.index]!.rank - b[j.index]!.rank - (i.rank - j.rank));
        if (rel.some((d) => d < -1e-9) && rel.some((d) => d > 1e-9)) both.push(n);
      }
    }
    expect(both[0]).toBe(894);
    expect(both.at(-1)).toBe(908);
  });
});

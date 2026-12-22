// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE } from "../data/barRace";
import { drawAt } from "./frameLoop";
import { recordingCtx } from "./recordingCtx";
import { LAYOUTS, aspectOf, formatValue, geometry, layoutBars } from "./render";
import { tabularLayout } from "./tabular";
import { DEFAULT_CFG, buildTimeline } from "./timeline";

const W = 1920;
const H = 1080;
const tl = buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG);
const WIDEST = 120; // px, a stand-in for the measured widest value
const g = geometry(W, H, 6, WIDEST);

describe("bar-race geometry (stage spec, px at 1080)", () => {
  it("six slots in a box from 39% to 91% of the frame; fill:gap = 2.5:1", () => {
    expect(g.boxTop).toBeCloseTo(0.39 * H, 6);
    expect(g.maskBottom).toBe(Math.round(0.91 * H)); // whole-pixel mask edge (S9)
    expect(g.fill / (g.pitch - g.fill)).toBeCloseTo(2.5, 1);
  });
  it("columns: artwork inset 10%; track from x≈531.8 to 90% of the width", () => {
    expect(g.trackX).toBeCloseTo(531.84, 1);
    expect(g.trackX + g.trackW).toBeCloseTo(0.9 * W, 6);
  });
  it("the leading bar's cap keeps the widest value inside title-safe", () => {
    expect(Math.round(g.trackX) + g.trackW * g.cap + g.gutter + WIDEST).toBeCloseTo(0.95 * W, 6);
  });
});

describe("layoutBars", () => {
  const state = tl.seek(tl.periodTime(5));
  const rects = layoutBars(state, g, tl.decimals);

  it("gives one rect per series", () => {
    expect(rects).toHaveLength(10);
  });
  it("bars are proportional to value against the frame's scale, never past the cap", () => {
    const leader = rects.reduce((a, b) => (b.value > a.value ? b : a));
    for (const r of rects) {
      expect(r.w / leader.w).toBeCloseTo(r.value / leader.value, 6);
      expect(r.w).toBeLessThanOrEqual(g.trackW * g.cap + 1e-9);
    }
  });
  it("rank 0 is at the top and y increases with rank", () => {
    const byRank = [...rects].sort((a, b) => a.rank - b.rank);
    for (let i = 1; i < byRank.length; i++) expect(byRank[i]!.y).toBeGreaterThan(byRank[i - 1]!.y);
  });
  it("the six visible rows sit inside title-safe; the rest are below the mask edge", () => {
    for (const r of rects) {
      if (r.rank < 6) {
        expect(r.y).toBeGreaterThanOrEqual(H * 0.05);
        expect(r.y + r.h).toBeLessThanOrEqual(g.maskBottom);
      } else expect(r.y).toBeGreaterThanOrEqual(g.maskBottom);
    }
  });
  it("values print at the data's precision", () => {
    expect(rects.every((r) => /^\d+\.\d$/.test(r.valueText))).toBe(true);
  });
  it("is pure: same state gives the same rects", () => {
    expect(layoutBars(state, g, tl.decimals)).toEqual(rects);
  });
});

describe("drawFrame compositing (MC-D-004 Q4; crossing grammar in crossing.test.ts)", () => {
  const spec = {
    timeline: tl,
    fps: 30,
    width: W,
    height: H,
    ground: "transparent" as const,
    text: BAR_RACE_FIXTURE,
  };
  it("the ticker is drawn before any row, so rows' glyph knockouts clear it behind their text", () => {
    const rec = recordingCtx();
    drawAt(rec.ctx, { ...spec, ground: "#0B0B0E" }, 900);
    const ticker = rec.log.findIndex((l) => /^font=700 270px/.test(l));
    const firstBar = rec.log.findIndex((l) => /^fillRect\(532,/.test(l));
    expect(ticker).toBeGreaterThan(-1);
    expect(ticker).toBeLessThan(firstBar);
    const punches = rec.log.slice(firstBar - 12, firstBar + 12).join("|");
    expect(punches).toMatch(/globalCompositeOperation=destination-out/);
  });
  it("rank numerals are fixed per slot: the same six, at the same places, on every frame", () => {
    const ranks = (n: number) => {
      const rec = recordingCtx();
      drawAt(rec.ctx, spec, n);
      return rec.log.filter((l) => /^fillText\(0[1-6],/.test(l));
    };
    const at604 = ranks(604);
    expect(at604).toHaveLength(6);
    expect(ranks(1141)).toEqual(at604);
    expect(ranks(0)).toEqual(at604);
  });
  it("knockouts are destination-out and the ground never paints on a transparent frame", () => {
    const rec = recordingCtx();
    drawAt(rec.ctx, spec, 1141);
    expect(rec.log).toContain("globalCompositeOperation=destination-out");
    expect(rec.log.some((l) => l.startsWith("fillStyle=#0B0B0E"))).toBe(false);
  });
  it("the ticker is off by default on transparent and on for a solid ground", () => {
    const t = recordingCtx();
    drawAt(t.ctx, spec, 900);
    const s = recordingCtx();
    drawAt(s.ctx, { ...spec, ground: "#0B0B0E" }, 900);
    const ticker = (log: string[]) => log.some((l) => /^font=700 270px/.test(l));
    expect([ticker(t.log), ticker(s.log)]).toEqual([false, true]);
  });
});

describe("watermark (03 §5: the only Motionchart element on the canvas)", () => {
  const spec = {
    timeline: tl,
    fps: 30,
    width: W,
    height: H,
    ground: "transparent" as const,
    text: BAR_RACE_FIXTURE,
  };
  const log = (extra: object) => {
    const rec = recordingCtx();
    drawAt(rec.ctx, { ...spec, ...extra }, 900);
    return rec.log;
  };
  it("is drawn by default, dual-tone: a 55% dark stroke under a 40% light fill, in Instrument Sans 700", () => {
    const l = log({});
    const stroke = l.indexOf("strokeText(MOTIONCHART,192,1015)");
    const fill = l.indexOf("fillText(MOTIONCHART,192,1015)");
    expect(stroke).toBeGreaterThan(-1);
    expect(fill).toBeGreaterThan(stroke);
    expect(l).toContain("strokeStyle=rgba(11,11,14,0.55)");
    expect(l).toContain("fillStyle=rgba(242,242,240,0.4)");
    expect(l.some((x) => /^font=700 18px "Instrument Sans"/.test(x))).toBe(true);
  });
  it("on a known ground it is single-tone at 40% — no stroke (Round-2: ground-aware or dual-tone)", () => {
    const dark = log({ ground: "#0B0B0E" });
    const light = log({ ground: "#F5F4F0" });
    expect(dark.some((x) => /^strokeText\(MOTIONCHART,/.test(x))).toBe(false);
    expect(dark).toContain("fillStyle=rgba(242,242,240,0.4)");
    expect(light).toContain("fillStyle=rgba(23,24,28,0.4)");
  });
  it("is off when the frame spec says so (licensed, S15)", () => {
    expect(log({ watermark: false }).some((x) => /^(fill|stroke)Text\(MOTIONCHART,/.test(x))).toBe(
      false,
    );
  });
});

describe("type variant follows the ground (S5b)", () => {
  const base = {
    timeline: tl,
    fps: 30,
    width: W,
    height: H,
    text: BAR_RACE_FIXTURE,
  };
  const log = (extra: object) => {
    const rec = recordingCtx();
    drawAt(rec.ctx, { ...base, ...extra } as never, 900);
    return rec.log;
  };
  it("a light solid ground draws dark type, 400-weight labels and the light palette", () => {
    const l = log({ ground: "#F5F4F0" });
    expect(l).toContain("fillStyle=#17181C");
    expect(l.some((x) => /^font=400 30px "Archivo"/.test(x))).toBe(true);
    expect(
      l.some((x) =>
        /^fillStyle=#(ED4E34|918824|239680|228ADD|C15CD7|4C2D04|103D04|053942|380C98|67073A)$/.test(
          x,
        ),
      ),
    ).toBe(true);
    expect(l).not.toContain("fillStyle=#F2F2F0");
  });
  it("on a light solid ground the ticker is single-tone ink at 10%; on dark it stays dual-tone", () => {
    const light = log({ ground: "#F5F4F0" });
    const dark = log({ ground: "#0B0B0E" });
    expect(light).toContain("fillStyle=rgba(23,24,28,0.10)");
    expect(light).not.toContain("strokeStyle=rgba(11,11,14,0.30)");
    expect(dark).toContain("strokeStyle=rgba(11,11,14,0.30)");
  });
  it("the dark ground keeps light type and 500-weight labels", () => {
    const l = log({ ground: "#0B0B0E" });
    expect(l).toContain("fillStyle=#F2F2F0");
    expect(l.some((x) => /^font=500 30px "Archivo"/.test(x))).toBe(true);
  });
  it("a transparent export uses the variant it is given (for bright plates: light)", () => {
    expect(log({ ground: "transparent", variant: "light" })).toContain("fillStyle=#17181C");
    expect(log({ ground: "transparent" })).toContain("fillStyle=#F2F2F0");
  });
});

// Value-gutter rule (01-prd Round-2, S9): in every aspect and on every frame, each bar's value — drawn in tabular cells
// after the gutter — ends inside title-safe (5 % of width). Measured with a fixed-advance face (digits equal, as tabular
// cells make them); the renderer's cap is computed from the same measure, so the property is exactly the rule.
describe("value gutter — every frame, every aspect", () => {
  const measure = (s: string) => [...s].length * 0.55 * 48;
  for (const [w, h] of [
    [1920, 1080],
    [1080, 1920],
    [1080, 1080],
  ] as const) {
    it(`${w}×${h}: no value passes title-safe on any of the 1,800 frames`, () => {
      const valuePx = Math.round(Math.min(w, h) * LAYOUTS[aspectOf(w, h)].type.value);
      const m = (s: string) => tabularLayout(s, (c) => measure(c) * (valuePx / 48)).width;
      const gg = geometry(w, h, tl.rows, m(formatValue(tl.maxValue, tl.decimals)));
      const safeRight = w * 0.95;
      let worst = Number.NEGATIVE_INFINITY;
      for (let n = 0; n < 1800; n++) {
        for (const r of layoutBars(tl.seek(n / 30), gg, tl.decimals)) {
          worst = Math.max(worst, r.x + r.w + gg.gutter + m(r.valueText) - safeRight);
        }
      }
      expect(worst).toBeLessThanOrEqual(1e-6);
      expect(gg.cap).toBeGreaterThan(0.5); // the rule caps the leader; it does not starve the track
    }, 60_000);
  }
});

// Per-aspect contract (S9, role 3): 9:16 shows fewer, larger — five rows, type ×1.33, label above the bar, track ≥ 60 % of
// the width; 1:1 type ×1.15, six rows; 16:9 is the S3 stage spec unchanged.
describe("layout contract per aspect", () => {
  it("9:16: 5 rows at a 192 px pitch, bar 106 : gap 42, track from x 156 over ≥ 60 % of the width", () => {
    const v = geometry(1080, 1920, 6, 160);
    expect(v.rows).toBe(5);
    expect(v.labelAbove).toBe(true);
    expect(v.pitch).toBeCloseTo(192, 6);
    expect(v.fill).toBeCloseTo(106, 6);
    expect(v.pitch - v.barOffset - v.fill).toBeCloseTo(42, 6);
    expect(v.trackX).toBeCloseTo(156, 6);
    expect(v.trackW / 1080).toBeGreaterThan(0.6);
    expect(Math.round(LAYOUTS["9:16"].type.label * 1080)).toBe(40);
    expect(Math.round(LAYOUTS["9:16"].type.value * 1080)).toBe(64);
  });
  it("1:1: 6 rows, type ×1.15, ticker in the header band at title-safe", () => {
    expect(geometry(1080, 1080, 6, 160).rows).toBe(6);
    expect(Math.round(LAYOUTS["1:1"].type.label * 1080)).toBe(34);
    expect(LAYOUTS["1:1"]).toMatchObject({
      tickerFirst: true,
      tickerRight: "safe",
      tickerBase: 0.27,
    });
  });
  it("16:9 keeps the S3 stage spec: every aspect's value is ≥ 1.5× its label", () => {
    expect(geometry(1920, 1080, 6, 120)).toMatchObject({
      rows: 6,
      labelAbove: false,
      barOffset: 0,
    });
    for (const L of Object.values(LAYOUTS))
      expect(L.type.value / L.type.label).toBeGreaterThanOrEqual(1.5);
  });
});

// 1:1 header band (S9 role 3 rounds 2–3): with real-length copy no header line reaches the ticker (27 px clear), cuts
// fall on word boundaries, the source line is never cut (full width once below the ticker's baseline, two lines at
// most), and the block ends 40 px above the bars box without entering title-safe.
describe("1:1 header band", () => {
  const long = {
    ...BAR_RACE_FIXTURE,
    title: "Share of electricity from renewables in the largest economies",
    subtitle: "Population, millions · 1960–2023 · World Bank development indicators",
    source: "SOURCE: WORLD BANK WDI · RETRIEVED SEPTEMBER 2026 · CC BY 4.0",
  };
  const rec = recordingCtx();
  drawAt(
    rec.ctx,
    {
      timeline: buildTimeline(long, DEFAULT_CFG),
      fps: 30,
      width: 1080,
      height: 1080,
      ground: "#0B0B0E",
      text: long,
      ticker: true,
    },
    900,
  );
  let px = 10;
  let spacing = 0;
  const ticker: number[] = [];
  const lines: { text: string; x: number; y: number; right: number; px: number }[] = [];
  for (const line of rec.log) {
    if (line.startsWith("font=")) px = Number(/(\d+)px/.exec(line)![1]);
    if (line.startsWith("letterSpacing=")) spacing = Number.parseFloat(line.slice(14));
    const m = /^fillText\((.*),([\d.]+),([\d.]+)\)$/.exec(line);
    if (!m) continue;
    const [text, x, y] = [m[1]!, Number(m[2]), Number(m[3])];
    if (lines.length === 0 && /^\d$/.test(text)) ticker.push(x);
    else if (y < 0.33 * 1080)
      lines.push({ text, x, y, px, right: x + [...text].length * (px * 0.55 + spacing) });
  }
  const tickerLeft = Math.min(...ticker);
  const source = lines.filter((l) => l.text.startsWith("SOURCE") || l.px === 22);

  it("title and subtitle keep 27 px clear of the ticker", () => {
    for (const l of lines.filter((k) => !source.includes(k)))
      expect(l.right, l.text).toBeLessThanOrEqual(tickerLeft - 27 + 1e-6);
  });
  it("every cut falls on a word boundary", () => {
    for (const l of lines.filter((k) => k.text.endsWith("…"))) {
      const word = l.text.slice(0, -1).split(" ").at(-1)!;
      expect(long.title + long.subtitle, l.text).toMatch(
        new RegExp(`(^|\\s)${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`),
      );
    }
  });
  it("the source line is never cut; below the ticker's baseline it takes the full width", () => {
    expect(source.map((l) => l.text).join(" ")).toBe(long.source);
    expect(source.length).toBeLessThanOrEqual(2);
    for (const l of source) expect(l.right).toBeLessThanOrEqual(1080 * 0.95 + 1e-6);
  });
  it("the block ends 40 px above the bars box and starts inside title-safe", () => {
    const last = lines.at(-1)!;
    expect(last.y + last.px).toBeLessThanOrEqual(0.33 * 1080 - 40 + 1e-6);
    expect(lines[0]!.y).toBeGreaterThanOrEqual(54 - 1e-6);
  });
});

// The matte never slices a value (S9, frame 1140 at 9:16 showed "131.8" cut in half before the fix): over every frame, a
// value drawn with any opacity has its glyph box above the mask edge.
describe("mask edge — no sliced values", () => {
  for (const [w, h] of [
    [1080, 1920],
    [1080, 1080],
  ] as const) {
    it(`${w}×${h}: every visible value clears the mask on all 1,800 frames`, () => {
      const L = LAYOUTS[aspectOf(w, h)];
      const vpx = Math.round(Math.min(w, h) * L.type.value);
      const g2 = geometry(w, h, tl.rows, 100);
      let near = 0;
      for (let n = 0; n < 1800; n++) {
        const rec = recordingCtx();
        drawAt(
          rec.ctx,
          { timeline: tl, fps: 30, width: w, height: h, ground: "#0B0B0E", text: BAR_RACE_FIXTURE },
          n,
        );
        let alpha = 1;
        let op = "";
        for (const line of rec.log) {
          if (line.startsWith("globalAlpha=")) alpha = Number(line.slice(12));
          if (line.startsWith("globalCompositeOperation=")) op = line.slice(25);
          const m = /^fillText\(([\d.]),([\d.]+),([\d.]+)\)$/.exec(line);
          if (!m || op !== "source-over" || alpha === 0) continue;
          const y = Number(m[3]);
          if (y > g2.boxTop && y < g2.maskBottom + vpx) {
            if (y + vpx / 2 > g2.maskBottom - 2 * vpx) near++;
            expect(y + vpx / 2, `frame ${n}`).toBeLessThanOrEqual(g2.maskBottom + 1e-6);
          }
        }
      }
      expect(near).toBeGreaterThan(0); // values do come close to the edge — the probe can see a slice
    }, 60_000);
  }
});

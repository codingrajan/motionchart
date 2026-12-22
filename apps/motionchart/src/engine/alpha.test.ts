// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Alpha integrity, platform-independent layer (04 §3, D-028; S5). On a transparent frame nothing
// is painted in an opaque editor or --cv colour, in a checkerboard colour, or in signal yellow, and
// the ground never paints. The Chromium layer (e2e/alpha.spec.ts) audits the pixels themselves.
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE } from "../data/barRace";
import { LINE_BUNCHED_FIXTURE } from "../data/lineFixtures";
import { drawAt } from "./frameLoop";
import { LINE_CFG, buildLineReveal } from "./lineReveal";
import { recordingCtx } from "./recordingCtx";
import { DEFAULT_CFG, buildTimeline } from "./timeline";

// 03 §2/§3 editor tokens, the stage's --cv-ground, the AE checker squares, signal yellow.
const BANNED = [
  "#131316",
  "#1A1A1E",
  "#212127",
  "#2E2E36",
  "#45454F",
  "#0E0E11",
  "#0B0B0E",
  "#787878",
  "#9E9E9E",
  "#F2B705",
  "#D9A404",
  "#2E2607",
];

function rgba(style: string): [number, number, number, number] | null {
  let m = /^#([0-9a-f]{6})$/i.exec(style);
  if (m) {
    const n = Number.parseInt(m[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  m = /^#([0-9a-f]{3})$/i.exec(style);
  if (m) {
    const [r, g, b] = [...m[1]!].map((c) => Number.parseInt(c + c, 16)) as [number, number, number];
    return [r, g, b, 1];
  }
  m = /^rgba?\(([^)]+)\)$/.exec(style);
  if (m) {
    const [r, g, b, a = 1] = m[1]!.split(",").map(Number) as [number, number, number, number?];
    return [r, g, b, a];
  }
  return null;
}

const banned = new Set(BANNED.map((h) => rgba(h)!.slice(0, 3).join(",")));

// Every paint call with the fill/stroke style and composite mode in force at that moment.
function paints(log: string[]) {
  let fill = "";
  let stroke = "";
  let op = "source-over";
  const out: { call: string; style: string; op: string }[] = [];
  for (const l of log) {
    if (l.startsWith("fillStyle=")) fill = l.slice(10);
    else if (l.startsWith("strokeStyle=")) stroke = l.slice(12);
    else if (l.startsWith("globalCompositeOperation=")) op = l.slice(25);
    else if (/^(fillRect|fillText)\(/.test(l)) out.push({ call: l, style: fill, op });
    else if (/^strokeText\(/.test(l)) out.push({ call: l, style: stroke, op });
    // S11: line reveal strokes paths and fills its dots
    else if (/^stroke\(/.test(l)) out.push({ call: l, style: stroke, op });
    else if (/^fill\(/.test(l)) out.push({ call: l, style: fill, op });
  }
  return out;
}

const tl = buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG);
const FRAMES = [0, 604, 625, 900, 1141, 1799];

describe("alpha integrity — draw stream of transparent frames", () => {
  for (const n of FRAMES) {
    it(`frame ${n}@30: no opaque editor, checker or signal colour is painted`, () => {
      const rec = recordingCtx();
      drawAt(
        rec.ctx,
        {
          timeline: tl,
          fps: 30,
          width: 1920,
          height: 1080,
          ground: "transparent",
          text: BAR_RACE_FIXTURE,
        },
        n,
      );
      const bad = paints(rec.log).filter((p) => {
        if (p.op === "destination-out") return false; // a knockout removes pixels; its colour is never seen
        const c = rgba(p.style);
        return c !== null && c[3] === 1 && banned.has(c.slice(0, 3).join(","));
      });
      expect(bad).toEqual([]);
    });
  }
  it("the same frame on the solid ground does paint the ground (the probe can see it)", () => {
    const rec = recordingCtx();
    drawAt(
      rec.ctx,
      {
        timeline: tl,
        fps: 30,
        width: 1920,
        height: 1080,
        ground: "#0B0B0E",
        text: BAR_RACE_FIXTURE,
      },
      900,
    );
    expect(
      paints(rec.log).some(
        (p) => p.style === "#0B0B0E" && p.call.startsWith("fillRect(0,0,1920,1080"),
      ),
    ).toBe(true);
  });
});

// S11 line reveal: the same audit over lines (stroke), dots (fill), labels and axes.
describe("alpha integrity — line reveal, transparent frames", () => {
  const ltl = buildTimeline(LINE_BUNCHED_FIXTURE, DEFAULT_CFG);
  const line = buildLineReveal(LINE_BUNCHED_FIXTURE, LINE_CFG, ltl.slots);
  for (const n of [0, 120, 300, 450, 599]) {
    it(`frame ${n}@30: no opaque editor, checker or signal colour is painted`, () => {
      const rec = recordingCtx();
      const spec = {
        timeline: ltl,
        line,
        fps: 30,
        width: 1920,
        height: 1080,
        text: LINE_BUNCHED_FIXTURE,
      };
      drawAt(rec.ctx, { ...spec, ground: "transparent" }, n);
      const ps = paints(rec.log);
      expect(ps.some((p) => p.call.startsWith("stroke("))).toBe(true);
      const bad = ps.filter((p) => {
        if (p.op === "destination-out") return false;
        const c = rgba(p.style);
        return c !== null && c[3] === 1 && banned.has(c.slice(0, 3).join(","));
      });
      expect(bad).toEqual([]);
    });
  }
});

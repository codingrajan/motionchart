// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Project → engine inputs (S8). Every Design-panel control lands in the cfg or frame spec the export also uses.
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE, barRaceToCsv } from "../data/barRace";
import { DARK_GROUND, LIGHT_GROUND, colorFor } from "../engine/palette";
import { DEFAULT_CFG, buildTimeline } from "../engine/timeline";
import { MOTION, archetypeNeeds, chartData, frameInputs, lineCfg, timelineCfg } from "./derive";
import { type Project, defaultProject } from "./schema";

const base = defaultProject(barRaceToCsv(BAR_RACE_FIXTURE));
const with_ = (f: (p: Project) => void) => {
  const p = structuredClone(base);
  f(p);
  return p;
};

describe("project → engine", () => {
  it("Broadcast is MC-D-004's default; Snappy and Documentary differ only in swap duration and ease", () => {
    expect(timelineCfg(base)).toEqual(DEFAULT_CFG);
    expect(MOTION.snappy).toMatchObject({ swap: 0.54, swapEase: "power3.inOut" });
    expect(MOTION.documentary).toMatchObject({ swap: 1, swapEase: "power1.inOut" });
    const c = timelineCfg(
      with_((p) => {
        p.motion.preset = "snappy";
        p.motion.duration = 30;
      }),
    );
    expect(c).toEqual({ ...DEFAULT_CFG, duration: 30, swap: 0.54, swapEase: "power3.inOut" });
  });

  it("holds come from the timeline section, in seconds", () => {
    const c = timelineCfg(
      with_((p) => {
        p.timeline.holdIn = 0.5;
        p.timeline.holdOut = 2;
      }),
    );
    expect([c.holdStart, c.holdEnd]).toEqual([0.5, 2]);
  });

  it("canvas: solid dark/light pick the validated grounds; transparent and none export transparent", () => {
    expect(frameInputs(base)).toMatchObject({ ground: DARK_GROUND, variant: "dark", ticker: true });
    expect(
      frameInputs(
        with_((p) => {
          p.canvas.variant = "light";
        }),
      ),
    ).toMatchObject({
      ground: LIGHT_GROUND,
      variant: "light",
    });
    const tr = with_((p) => {
      p.canvas.mode = "transparent";
      p.canvas.ticker = false;
    });
    expect(frameInputs(tr)).toMatchObject({
      ground: "transparent",
      variant: "dark",
      ticker: false,
    });
    expect(
      frameInputs(
        with_((p) => {
          p.canvas.mode = "none";
        }),
      ),
    ).toMatchObject({
      ground: "transparent",
    });
  });

  it("text slots override the data's own title; the free-tier watermark is on", () => {
    const f = frameInputs(
      with_((p) => {
        p.text = { title: "T", subtitle: "", source: "S" };
      }),
    );
    expect(f.text).toEqual({ title: "T", subtitle: undefined, source: "S" });
    expect(f.watermark).toBe(true);
  });

  it("removing a series leaves every other series its colour (slots solved on the full set)", () => {
    const full = buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG);
    for (const variant of ["dark", "light"] as const) {
      const d = chartData(
        BAR_RACE_FIXTURE,
        with_((p) => {
          p.removed = ["Series C", "Series H"];
        }),
        variant,
      );
      expect(d.series.map((s) => s.name)).not.toContain("Series C");
      expect(d.series).toHaveLength(8);
      for (const s of d.series) {
        const i = BAR_RACE_FIXTURE.series.findIndex((x) => x.name === s.name);
        expect(s.color, s.name).toBe(colorFor(full.slots[i]!, variant));
      }
    }
  });

  it("no removals: the data passes through unpinned (the engine's own solve, goldens unchanged)", () => {
    expect(chartData(BAR_RACE_FIXTURE, base, "dark")).toBe(BAR_RACE_FIXTURE);
  });
});

// S11 line reveal (MC-D-019): the project → LineCfg, and the archetype mismatch state (02-ux Z1).
describe("line reveal inputs", () => {
  const base = defaultProject("period,A\n2006,1\n2007,2\n");
  it("ramps by preset (0.6 / 0.35 / 1.0 s), 400 ms swaps, the project's duration and head hold", () => {
    for (const [preset, ramp] of [
      ["broadcast", 0.6],
      ["snappy", 0.35],
      ["documentary", 1.0],
    ] as const) {
      const p = { ...base, motion: { preset, duration: 24 }, archetype: "line-reveal" as const };
      expect(lineCfg(p)).toEqual({
        duration: 24,
        holdStart: p.timeline.holdIn,
        holdEnd: 2.5,
        ramp,
        swap: 0.4,
      });
    }
  });
  it("the tail hold is never under 2.5 s; a longer one is kept", () => {
    const p = { ...base, timeline: { ...base.timeline, holdOut: 4 } };
    expect(lineCfg(p).holdEnd).toBe(4);
    expect(lineCfg({ ...base, timeline: { ...base.timeline, holdOut: 0 } }).holdEnd).toBe(2.5);
  });
  it("mismatch: a line reveal needs two or more periods; a bar race takes what parses", () => {
    const one = { title: "x", periods: ["2024"], series: [{ name: "A", values: [1] }] };
    const two = { ...one, periods: ["2024", "2025"], series: [{ name: "A", values: [1, 2] }] };
    expect(archetypeNeeds(one)).toEqual({
      "bar-race": null,
      "line-reveal": "needs two or more periods",
    });
    expect(archetypeNeeds(two)).toEqual({ "bar-race": null, "line-reveal": null });
  });
});

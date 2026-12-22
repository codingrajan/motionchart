// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Project → the engine's inputs (S8). The stage preview and every export read the same cfg and frame fields from here,
// so what the Design panel shows is what the file gets.
import type { BarRaceData } from "../data/barRace";
import type { FrameSpec } from "../engine/frameLoop";
import { LINE_RAMPS, type LineCfg } from "../engine/lineReveal";
import { DARK_GROUND, LIGHT_GROUND, type Variant, colorFor } from "../engine/palette";
import { DEFAULT_CFG, type TimelineCfg, buildTimeline } from "../engine/timeline";
import type { Archetype, MotionPreset, Project } from "./schema";

// 02-ux Z3 preset names. Broadcast is MC-D-004's default (0.75 s = 18 frames at 23.976); Snappy is the 540 ms the S3
// design review named as "reads Snappy"; Documentary is a slow 1 s. The engine floors a swap at 0.4 s and caps it at half a
// period interval (swapDuration).
export const MOTION: Record<
  MotionPreset,
  { label: string; desc: string; swap: number; swapEase: string }
> = {
  broadcast: {
    label: "Broadcast",
    desc: "smooth power2 inOut",
    swap: 0.75,
    swapEase: "power2.inOut",
  },
  snappy: { label: "Snappy", desc: "tight power3", swap: 0.54, swapEase: "power3.inOut" },
  documentary: { label: "Documentary", desc: "slow power1", swap: 1, swapEase: "power1.inOut" },
};

export function timelineCfg(p: Project): TimelineCfg {
  const m = MOTION[p.motion.preset];
  return {
    ...DEFAULT_CFG,
    duration: p.motion.duration,
    holdStart: p.timeline.holdIn,
    holdEnd: p.timeline.holdOut,
    swap: m.swap,
    swapEase: m.swapEase,
  };
}

// Line reveal (S11, MC-D-019): the preset sets the eased ramps at each end of a linear reveal; swaps are 400 ms; the tail
// hold is never under 2.5 s (role 3), so a freeze in the NLE matches the last frame.
export const LINE_TAIL_MIN = 2.5;
export function lineCfg(p: Project): LineCfg {
  return {
    duration: p.motion.duration,
    holdStart: p.timeline.holdIn,
    holdEnd: Math.max(p.timeline.holdOut, LINE_TAIL_MIN),
    ramp: LINE_RAMPS[p.motion.preset],
    swap: 0.4,
  };
}

// Archetype mismatch (02-ux Z1): what each archetype still needs from this data, or null when it can draw it.
export function archetypeNeeds(data: BarRaceData): Record<Archetype, string | null> {
  return {
    "bar-race": null,
    "line-reveal": data.periods.length < 2 ? "needs two or more periods" : null,
  };
}

// Solid draws on the validated ground for the variant; Transparent exports alpha drawn for dark or bright plates;
// None previews the transparent frame on the plain desk (MC-D-008) and exports like Transparent.
export function frameInputs(
  p: Project,
): Pick<FrameSpec, "ground" | "variant" | "ticker" | "watermark" | "text"> {
  const v = p.canvas.variant;
  return {
    ground: p.canvas.mode === "solid" ? (v === "dark" ? DARK_GROUND : LIGHT_GROUND) : "transparent",
    variant: v,
    ticker: p.canvas.ticker,
    watermark: true, // the small MOTIONCHART mark; set to false to export without it
    text: {
      title: p.text.title,
      subtitle: p.text.subtitle || undefined,
      source: p.text.source || undefined,
    },
  };
}

// Removing a series must not recolour the rest: slots are solved on the full set and pinned to the survivors.
export function chartData(data: BarRaceData, p: Project, variant: Variant): BarRaceData {
  if (!p.removed.length) return data;
  const slots = buildTimeline(data, timelineCfg(p)).slots;
  return {
    ...data,
    series: data.series.flatMap((s, i) =>
      p.removed.includes(s.name) ? [] : [{ ...s, color: s.color ?? colorFor(slots[i]!, variant) }],
    ),
  };
}

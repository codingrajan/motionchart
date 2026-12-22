// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { luminance } from "./contrast";
// Frame n → pixels, the only way a frame is drawn (D-018). Preview, PNG frames and the export loop
// all come through drawAt; renderFrames IS the export frame loop, so the golden suites that iterate
// it check the loop the encoder consumes, not a copy of it.
import { frameCount, frameTime } from "./frames";
import type { LineReveal } from "./lineReveal";
import type { Variant } from "./palette";
import { type Ground, type StageText, drawFrame, formatValue } from "./render";
import { drawLineFrame } from "./renderLine";
import type { Timeline } from "./timeline";

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface FrameSpec {
  timeline: Timeline;
  // S11: a line reveal of the same data. When set, it is the archetype drawn; the timeline still supplies the
  // name-bound palette slots it was built from.
  line?: LineReveal;
  fps: number;
  width: number;
  height: number;
  ground: Ground;
  text: StageText;
  // Year ticker: on for solid grounds, off for transparent exports unless asked (MC-D-004 Q3).
  ticker?: boolean;
  // The small MOTIONCHART corner mark: on unless set to false.
  watermark?: boolean;
  // Type + palette variant. A solid ground picks by its luminance; a transparent export is drawn for
  // dark plates unless told it will sit on bright ones (S5b).
  variant?: Variant;
}

export function variantFor(spec: Pick<FrameSpec, "ground" | "variant">): Variant {
  if (spec.variant) return spec.variant;
  if (spec.ground === "transparent") return "dark";
  return luminance(spec.ground) > 0.5 ? "light" : "dark";
}

export function specDuration(spec: Pick<FrameSpec, "timeline" | "line">): number {
  return spec.line ? spec.line.duration : spec.timeline.duration;
}

export function drawAt(ctx: Ctx2D, spec: FrameSpec, n: number): void {
  if (spec.line) {
    const lr = spec.line;
    const variant = variantFor(spec);
    drawLineFrame(ctx, lr, lr.seek(frameTime(n, spec.fps)), spec.width, spec.height, {
      variant,
      colors: lr.colorsFor(variant),
      ground: spec.ground,
      text: spec.text,
      periodLabels: lr.periods,
      ticker: spec.ticker ?? spec.ground !== "transparent",
      watermark: spec.watermark ?? true,
    });
    return;
  }
  const state = spec.timeline.seek(frameTime(n, spec.fps));
  const tl = spec.timeline;
  const variant = variantFor(spec);
  drawFrame(ctx, state, spec.width, spec.height, {
    variant,
    colors: tl.colorsFor(variant),
    ground: spec.ground,
    text: spec.text,
    decimals: tl.decimals,
    rows: tl.rows,
    widestValueText: formatValue(tl.maxValue, tl.decimals),
    periodLabels: tl.periods,
    ticker: spec.ticker ?? spec.ground !== "transparent",
    watermark: spec.watermark ?? true,
  });
}

export function* renderFrames(ctx: Ctx2D, spec: FrameSpec): Generator<number> {
  const total = frameCount(specDuration(spec), spec.fps);
  for (let n = 0; n < total; n++) {
    drawAt(ctx, spec, n);
    yield n;
  }
}

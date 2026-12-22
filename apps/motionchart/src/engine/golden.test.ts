// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Golden-frame suite, platform-independent layer (04 §3, S2). Every (fps, point) frame is rendered
// through the export frame loop into a recording context; the sha256 of its draw-call stream must
// match the checked-in golden. UPDATE_GOLDEN=1 rewrites the file — a session reviews that diff.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE } from "../data/barRace";
import { type FrameSpec, drawAt, renderFrames } from "./frameLoop";
import { GOLDEN_FPS, type GoldenPoint, goldenPoints } from "./goldenPoints";
import { recordingCtx } from "./recordingCtx";
import { DEFAULT_CFG, buildTimeline } from "./timeline";

const FILE = resolve(__dirname, "__golden__/bar-race.draw.json");
const sha = (lines: string[]) => createHash("sha256").update(lines.join("\n")).digest("hex");
const fpsKey = (fps: number) => (Number.isInteger(fps) ? String(fps) : fps.toFixed(3));

// 16:9 keys carry no size (they predate S9); the S9 aspects are keyed "@9x16" / "@1x1".
const SIZES = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] } as const;
type Aspect = keyof typeof SIZES;
const aspectKey = (a: Aspect) => (a === "16:9" ? "" : `@${a.replace(":", "x")}`);

function spec(fps: number, ctxGround: string, aspect: Aspect = "16:9"): FrameSpec {
  return {
    timeline: buildTimeline(BAR_RACE_FIXTURE, DEFAULT_CFG),
    fps,
    width: SIZES[aspect][0],
    height: SIZES[aspect][1],
    ground: ctxGround,
    text: BAR_RACE_FIXTURE,
  };
}

// One pass of the real export loop per (fps, ground), hashing the frames at the golden points.
function loopHashes(
  fps: number,
  ground: string,
  aspect: Aspect = "16:9",
): Record<GoldenPoint, string> {
  const pts = goldenPoints(DEFAULT_CFG.duration, fps);
  const want = new Map(Object.entries(pts).map(([k, n]) => [n, k as GoldenPoint]));
  const out = {} as Record<GoldenPoint, string>;
  const rec = recordingCtx();
  for (const n of renderFrames(rec.ctx, spec(fps, ground, aspect))) {
    const k = want.get(n);
    if (k) out[k] = sha(rec.log);
    rec.log.length = 0;
  }
  return out;
}

const GROUNDS = ["transparent", "#0B0B0E", "#F5F4F0"];
const actual: Record<string, string> = {};
for (const fps of GOLDEN_FPS) {
  for (const ground of GROUNDS) {
    for (const [k, h] of Object.entries(loopHashes(fps, ground))) {
      actual[`bar-race@${fpsKey(fps)}fps/${k}/${ground}`] = h;
    }
  }
  // S9 aspects: the dark ground (the stage default) and transparent (the alpha deliverable)
  for (const aspect of ["9:16", "1:1"] as const) {
    for (const ground of ["transparent", "#0B0B0E"]) {
      for (const [k, h] of Object.entries(loopHashes(fps, ground, aspect))) {
        actual[`bar-race${aspectKey(aspect)}@${fpsKey(fps)}fps/${k}/${ground}`] = h;
      }
    }
  }
}

if (process.env.UPDATE_GOLDEN === "1") writeFileSync(FILE, `${JSON.stringify(actual, null, 2)}\n`);

describe("golden frames — draw-call streams (bar race)", () => {
  const golden: Record<string, string> = existsSync(FILE)
    ? JSON.parse(readFileSync(FILE, "utf8"))
    : {};

  it("covers 2 fps × 3 points × (16:9 × 3 grounds + 9:16 and 1:1 × 2 grounds)", () => {
    expect(Object.keys(actual)).toHaveLength(42);
    expect(Object.keys(golden).sort()).toEqual(Object.keys(actual).sort());
  });

  for (const key of Object.keys(actual)) {
    it(`${key} matches its golden`, () => {
      expect(actual[key]).toBe(golden[key]);
    });
  }

  it("a frame drawn out of order (after seeking elsewhere) equals the loop's frame", () => {
    for (const fps of GOLDEN_FPS) {
      const s = spec(fps, "transparent");
      const { mid, end } = goldenPoints(DEFAULT_CFG.duration, fps);
      const rec = recordingCtx();
      drawAt(rec.ctx, s, end);
      rec.log.length = 0;
      drawAt(rec.ctx, s, mid);
      expect(sha(rec.log)).toBe(actual[`bar-race@${fpsKey(fps)}fps/mid/transparent`]);
    }
  });

  it("the loop yields every frame exactly once, in order", () => {
    const fps = 30;
    const seen: number[] = [];
    for (const n of renderFrames(recordingCtx().ctx, spec(fps, "transparent"))) seen.push(n);
    expect(seen).toHaveLength(1800);
    expect(seen.every((n, i) => n === i)).toBe(true);
  });
});

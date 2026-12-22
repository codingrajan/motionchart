// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Golden frames for the S11 line reveal, draw-call layer (04 §3), keyed as the bar race's are. Each frame is rendered through
// the export loop into a recording context and its stream is hashed. UPDATE_GOLDEN=1 rewrites the file; a session reviews
// that diff. The bar-race goldens (golden.test.ts) are the isolation guard, and this suite never touches them.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BAR_RACE_FIXTURE, type BarRaceData } from "../data/barRace";
import { LINE_BUNCHED_FIXTURE } from "../data/lineFixtures";
import { type FrameSpec, drawAt, renderFrames, specDuration } from "./frameLoop";
import { frameTime } from "./frames";
import { GOLDEN_FPS, type GoldenPoint, goldenPoints } from "./goldenPoints";
import { LINE_CFG, buildLineReveal } from "./lineReveal";
import { recordingCtx } from "./recordingCtx";
import { DEFAULT_CFG, buildTimeline } from "./timeline";

const FILE = resolve(__dirname, "__golden__/line-reveal.draw.json");
const sha = (lines: string[]) => createHash("sha256").update(lines.join("\n")).digest("hex");
const fpsKey = (fps: number) => (Number.isInteger(fps) ? String(fps) : fps.toFixed(3));

const FIXTURES: [string, BarRaceData][] = [
  ["bunched", LINE_BUNCHED_FIXTURE],
  ["s1", BAR_RACE_FIXTURE],
];
const GROUNDS = ["transparent", "#0B0B0E", "#F5F4F0"];

function lineSpec(data: BarRaceData, fps: number, ground: string): FrameSpec {
  const timeline = buildTimeline(data, DEFAULT_CFG);
  return {
    timeline,
    line: buildLineReveal(data, LINE_CFG, timeline.slots),
    fps,
    width: 1920,
    height: 1080,
    ground,
    text: data,
  };
}

function loopHashes(data: BarRaceData, fps: number, ground: string) {
  const s = lineSpec(data, fps, ground);
  const pts = goldenPoints(specDuration(s), fps);
  const want = new Map(Object.entries(pts).map(([k, n]) => [n, k as GoldenPoint]));
  const out = {} as Record<GoldenPoint, string>;
  const tail: string[] = [];
  const rec = recordingCtx();
  for (const n of renderFrames(rec.ctx, s)) {
    const k = want.get(n);
    if (k) out[k] = sha(rec.log);
    if (frameTime(n, fps) >= s.line!.revealEnd) tail.push(sha(rec.log));
    rec.log.length = 0;
  }
  return { out, tail };
}

const actual: Record<string, string> = {};
const tails: Record<string, string[]> = {};
for (const [name, data] of FIXTURES) {
  for (const fps of GOLDEN_FPS) {
    for (const ground of GROUNDS) {
      const { out, tail } = loopHashes(data, fps, ground);
      for (const [k, h] of Object.entries(out)) {
        actual[`line-reveal/${name}@${fpsKey(fps)}fps/${k}/${ground}`] = h;
      }
      tails[`${name}@${fpsKey(fps)}/${ground}`] = tail;
    }
  }
}

if (process.env.UPDATE_GOLDEN === "1") writeFileSync(FILE, `${JSON.stringify(actual, null, 2)}\n`);

describe("golden frames — draw-call streams (line reveal)", () => {
  const golden: Record<string, string> = existsSync(FILE)
    ? JSON.parse(readFileSync(FILE, "utf8"))
    : {};

  it("covers 2 fixtures × 2 fps × 3 points × 3 grounds", () => {
    expect(Object.keys(actual)).toHaveLength(36);
    expect(Object.keys(golden).sort()).toEqual(Object.keys(actual).sort());
  });

  for (const key of Object.keys(actual)) {
    it(`${key} matches its golden`, () => {
      expect(actual[key]).toBe(golden[key]);
    });
  }

  it("the tail hold is motion-free: every frame after the reveal draws the same stream", () => {
    for (const [key, tail] of Object.entries(tails)) {
      expect(tail.length, key).toBeGreaterThanOrEqual(Math.floor(2.5 * 23.976));
      expect(new Set(tail).size, key).toBe(1);
    }
  });

  it("a frame drawn out of order (after seeking elsewhere) equals the loop's frame", () => {
    for (const fps of GOLDEN_FPS) {
      const s = lineSpec(LINE_BUNCHED_FIXTURE, fps, "transparent");
      const { mid, end } = goldenPoints(specDuration(s), fps);
      const rec = recordingCtx();
      drawAt(rec.ctx, s, end);
      rec.log.length = 0;
      drawAt(rec.ctx, s, mid);
      expect(sha(rec.log)).toBe(actual[`line-reveal/bunched@${fpsKey(fps)}fps/mid/transparent`]);
    }
  });

  it("a transparent frame paints no ground: the only full-frame fill is under a solid ground", () => {
    for (const ground of GROUNDS) {
      const s = lineSpec(LINE_BUNCHED_FIXTURE, 30, ground);
      const rec = recordingCtx();
      drawAt(rec.ctx, s, 300);
      const full = rec.log.filter((l) => l === "fillRect(0,0,1920,1080)");
      expect(full).toHaveLength(ground === "transparent" ? 0 : 1);
    }
  });
});
